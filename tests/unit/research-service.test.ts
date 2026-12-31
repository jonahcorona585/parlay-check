import { describe, expect, it, vi } from 'vitest';
import { clearNflverseResponseCache } from '../../src/adapters/nflverse';
import { resolveAllowlistedSource } from '../../src/adapters/source-proxy';
import { loadQuickDrawHistory, loadResearchSnapshot } from '../../src/services/research';

const now = new Date('2026-12-30T18:00:00.000Z');
const latestDraw = [{ draw_date: '2026-12-30T00:00:00.000', draw_time: '13:00', draw_number: '1000',
  winning_numbers: Array.from({ length: 20 }, (_, index) => index + 1).join(',') }];
const headers = ['season', 'game_id', 'game_type', 'week', 'gameday', 'gametime', 'home_team', 'away_team', 'home_score', 'away_score'];

function csv(rows: Record<string, string>[], columns: string[]): string {
  return [columns.join(','), ...rows.map(row => columns.map(column => row[column] ?? '').join(','))].join('\n');
}

describe('research snapshot integration', () => {
  it('withholds Quick Draw results when the provider update is stale', async () => {
    clearNflverseResponseCache();
    const checkedAt = new Date('2026-12-30T23:00:00.000Z');
    vi.spyOn(Date, 'now').mockReturnValue(checkedAt.getTime());
    const fetcher = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/resource/7sqk-ycpk.json')) return new Response(JSON.stringify(latestDraw));
      if (url.includes('/api/views/7sqk-ycpk.json')) {
        return new Response(JSON.stringify({ rowsUpdatedAt: Date.parse('2026-12-30T03:00:00.000Z') / 1000 }));
      }
      return new Response('', { status: 404 });
    };

    const result = await loadQuickDrawHistory(checkedAt, fetcher);
    expect(result.status).toBe('unavailable');
    if (result.status === 'unavailable') expect(result.reason).toContain('stale');
  });

  it('keeps a failed NFL schedule retryable instead of reporting the source as unavailable', async () => {
    clearNflverseResponseCache();
    const fetcher = async () => new Response('upstream temporarily unavailable', { status: 503 });

    const snapshot = await loadResearchSnapshot({ now, fetcher });

    expect(snapshot.appData.sports.NFL.events).toMatchObject({
      status: 'error',
      retryable: true,
      message: expect.stringContaining('503'),
    });
  });

  it('loads five seasons of supported NFL player history and keeps current-event and Quick Draw data separate', async () => {
    clearNflverseResponseCache();
    vi.spyOn(Date, 'now').mockImplementation(() => now.getTime());
    const seasons = [2022, 2023, 2024, 2025, 2026];
    const games = seasons.flatMap(year => [
      { season: String(year), game_id: `${year}_01_MIA_BUF`, game_type: 'REG', week: '1', gameday: `${year}-10-02`, gametime: '13:00', home_team: 'BUF', away_team: 'MIA', home_score: '24', away_score: '17' },
      ...(year === 2026 ? [{ season: '2026', game_id: '2026_17_MIA_BUF', game_type: 'REG', week: '17', gameday: '2026-12-31', gametime: '20:15', home_team: 'BUF', away_team: 'MIA', home_score: 'NA', away_score: 'NA' }] : []),
    ]);
    const scheduleCsv = csv(games, headers);
    const statColumns = ['season', 'game_id', 'player_id', 'recent_team', 'opponent_team', 'passing_yards', 'rushing_yards', 'receiving_yards', 'receptions', 'passing_interceptions', 'carries'];
    const rosterCsv = csv([{ season: '2026', week: '17', game_type: 'REG', team: 'BUF', gsis_id: 'p1', full_name: 'Test Player', position: 'WR', status: 'ACT' }],
      ['season', 'week', 'game_type', 'team', 'gsis_id', 'full_name', 'position', 'status']);
    const injuriesCsv = csv([{ season: '2026', week: '17', team: 'BUF', gsis_id: 'p1', report_status: 'Questionable', practice_status: 'Limited', date_modified: '2026-12-30T15:00:00.000Z' }],
      ['season', 'week', 'team', 'gsis_id', 'report_status', 'practice_status', 'date_modified']);
    const fetcher = async (input: RequestInfo | URL) => {
      let url = String(input);
      if (url.startsWith('/api/source-proxy?')) {
        const sourceId = new URL(url, 'http://local').searchParams.get('source') ?? '';
        url = resolveAllowlistedSource(sourceId, 2026) ?? '';
      }
      if (url.endsWith('/schedules/games.csv.gz')) return new Response(scheduleCsv);
      const statsMatch = /stats_player_week_(\d{4})\.csv\.gz$/.exec(url);
      if (statsMatch) {
        const year = Number(statsMatch[1]);
        return new Response(csv([{ season: String(year), game_id: `${year}_01_MIA_BUF`, player_id: 'p1', recent_team: 'BUF', opponent_team: 'MIA',
          passing_yards: 'NA', rushing_yards: '0', receiving_yards: String(40 + (year - 2022) * 10), receptions: '4', passing_interceptions: 'NA', carries: '0' }], statColumns));
      }
      if (url.endsWith('/roster_weekly_2026.csv.gz')) return new Response(rosterCsv);
      if (url.endsWith('/injuries_2026.csv.gz')) return new Response(injuriesCsv);
      if (url.includes('/timestamp.json')) return new Response(JSON.stringify({ updated_at: '2026-12-30T17:45:00.000Z' }));
      if (url.includes('/timestamp.txt')) return new Response('', { status: 404 });
      if (url.includes('/resource/7sqk-ycpk.json')) return new Response(JSON.stringify(latestDraw));
      if (url.includes('/api/views/7sqk-ycpk.json')) return new Response(JSON.stringify({ rowsUpdatedAt: Math.floor(now.getTime() / 1000) }));
      return new Response('', { status: 404 });
    };

    const snapshot = await loadResearchSnapshot({ now, fetcher });
    expect(snapshot.nflResearch.status).toBe('ready');
    if (snapshot.nflResearch.status === 'ready') {
      expect(snapshot.nflResearch.data.playerGameStats).toHaveLength(5);
      expect(new Set(snapshot.nflResearch.data.playerGameStats.map(row => row.source.dataset))).toEqual(new Set(seasons.map(year => `stats_player_week_${year}`)));
      expect(snapshot.nflResearch.data.events).toHaveLength(6);
      expect(snapshot.nflResearch.data.athletes[0].participation).toBe('unknown');
    }
    expect(snapshot.sources.nflverse.playerStats.status).toBe('ready');
    if (snapshot.sources.nflverse.playerStats.status === 'ready') expect(snapshot.sources.nflverse.playerStats.coverageYears).toEqual(seasons);
    expect(snapshot.appData.sports.NFL.events.status).toBe('ready');
    if (snapshot.appData.sports.NFL.events.status === 'ready') expect(snapshot.appData.sports.NFL.events.data).toHaveLength(1);
    expect(snapshot.appData.sports.NFL.forecasts.status).toBe('unavailable');
    expect(snapshot.appData.sports.NBA.events.status).toBe('unavailable');
    expect(snapshot.quickDrawHistory.status).toBe('ready');
  });
});
