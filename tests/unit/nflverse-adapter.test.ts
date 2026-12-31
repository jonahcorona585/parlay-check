import { describe, expect, it, vi } from 'vitest';
import { clearNflverseResponseCache, loadCsvDataset, nflverseResponseCacheStats, normalizePlayerStatsRows, normalizeScheduleRows, normalizeWeeklyRosterRows, parseCsv, parseTimestampManifest, type CsvRow } from '../../src/adapters/nflverse';
import type { Event, SourceStamp } from '../../src/domain/contracts';

const checkedAt = '2026-12-30T18:00:00.000Z';
const stamp: SourceStamp = { provider: 'nflverse', dataset: 'test', sourceUrl: 'https://example.test/data.csv',
  license: 'CC BY 4.0', providerUpdatedAt: checkedAt, checkedAt, freshness: 'fresh' };

describe('nflverse CSV normalization', () => {
  it('distinguishes a missing artifact from a retryable remote transport error', async () => {
    const missingFetcher = async (input: RequestInfo | URL) => String(input).endsWith('/missing.csv')
      ? new Response('', { status: 404 }) : new Response('', { status: 404 });
    const missing = await loadCsvDataset('missing', 'https://github.com/nflverse/nflverse-data/releases/download/missing/missing.csv', checkedAt, 3600, missingFetcher);
    expect(missing.status).toBe('unavailable');

    const failingFetcher = async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/data.csv')) throw new TypeError('Network request failed');
      return new Response('', { status: 404 });
    };
    const failed = await loadCsvDataset('test', 'https://github.com/nflverse/nflverse-data/releases/download/test/data.csv', checkedAt, 3600, failingFetcher);
    expect(failed.status).toBe('error');
    if (failed.status === 'error') expect(failed.retryable).toBe(true);
  });

  it('uses provider timestamp manifests for freshness instead of treating fetch time as update time', async () => {
    const fetcher = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/data.csv')) return new Response('id,value\n1,ok\n');
      if (url.endsWith('/timestamp.json')) return new Response('{"updated_at":"2026-12-30T17:00:00.000Z"}');
      return new Response('', { status: 404 });
    };
    vi.spyOn(Date, 'now').mockImplementation(() => Date.parse(checkedAt));
    const result = await loadCsvDataset('test', 'https://github.com/nflverse/nflverse-data/releases/download/test/data.csv', checkedAt, 3600, fetcher);
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.source.providerUpdatedAt).toBe('2026-12-30T17:00:00.000Z');
      expect(result.source.freshness).toBe('fresh');
      expect(result.data.rows).toEqual([{ id: '1', value: 'ok' }]);
    }
  });

  it('parses nflverse Eastern timezone suffixes into the correct UTC instant', () => {
    expect(parseTimestampManifest('{"last_updated":"2026-12-30 21:46:04 EST"}')).toBe('2026-12-31T02:46:04.000Z');
    expect(parseTimestampManifest('{"last_updated":"2026-07-30 21:46:04 EDT"}')).toBe('2026-07-31T01:46:04.000Z');
  });

  it('retries one transient failure, then reuses a bounded response cache until its explicit expiry', async () => {
    clearNflverseResponseCache();
    let clock = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    let dataRequests = 0;
    const fetcher = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/data.csv')) {
        dataRequests += 1;
        if (dataRequests === 1) return new Response('', { status: 503 });
        return new Response('id,value\n1,ok\n');
      }
      return new Response('', { status: 404 });
    };
    const url = 'https://github.com/nflverse/nflverse-data/releases/download/test/data.csv';
    const first = await loadCsvDataset('test', url, checkedAt, 3600, fetcher);
    expect(first.status).toBe('ready');
    expect(dataRequests).toBe(2);
    const firstCheckedAt = first.status === 'ready' ? first.source.checkedAt : '';
    const stats = nflverseResponseCacheStats();
    expect(stats.entries).toBeLessThanOrEqual(24);
    expect(stats.bytes).toBeLessThanOrEqual(stats.maxBytes);
    expect(stats.ttlMs).toBe(5 * 60 * 1000);

    const cached = await loadCsvDataset('test', url, checkedAt, 3600, fetcher);
    expect(dataRequests).toBe(2);
    if (cached.status === 'ready') expect(cached.source.checkedAt).toBe(firstCheckedAt);
    clock += stats.ttlMs + 1;
    const expired = await loadCsvDataset('test', url, checkedAt, 3600, fetcher);
    expect(dataRequests).toBe(3);
    if (expired.status === 'ready') expect(expired.source.checkedAt).not.toBe(firstCheckedAt);
  });

  it('evicts oldest entries when the configured cache entry bound is exceeded', async () => {
    clearNflverseResponseCache();
    let clock = 2_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock++);
    const fetcher = async (input: RequestInfo | URL) => String(input).endsWith('.csv')
      ? new Response('id,value\n1,ok\n') : new Response('', { status: 404 });
    for (let index = 0; index < 30; index += 1) {
      await loadCsvDataset(`test-${index}`, `https://github.com/nflverse/nflverse-data/releases/download/test-${index}/data.csv`, checkedAt, 3600, fetcher);
    }
    expect(nflverseResponseCacheStats().entries).toBeLessThanOrEqual(24);
  });

  it('parses escaped quotes, quoted commas, and embedded newlines', () => {
    expect(parseCsv('id,name,note\n1,"Doe, Jane","said ""yes"""\n2,"Second\nName",ok\n')).toEqual([
      { id: '1', name: 'Doe, Jane', note: 'said "yes"' },
      { id: '2', name: 'Second\nName', note: 'ok' },
    ]);
  });

  it('normalizes schedule kickoff from Eastern time and suppresses malformed or duplicate IDs', () => {
    const rows: CsvRow[] = [
      { season: '2026', game_id: '2026_17_BUF_MIA', gameday: '2026-12-31', gametime: '20:15', home_team: 'MIA', away_team: 'BUF', home_score: 'NA', away_score: 'NA' },
      { season: '2026', game_id: '2026_17_BUF_MIA', gameday: '2026-12-31', gametime: '20:15', home_team: 'MIA', away_team: 'BUF', home_score: 'NA', away_score: 'NA' },
      { season: '2026', game_id: 'bad', gameday: '2026-11-01', gametime: '01:30', home_team: 'BUF', away_team: 'MIA', home_score: 'NA', away_score: 'NA' },
      { season: '2026', game_id: 'same-team', gameday: '2026-12-31', gametime: '20:15', home_team: 'BUF', away_team: 'BUF', home_score: 'NA', away_score: 'NA' },
    ];
    const result = normalizeScheduleRows(rows, 2026, stamp, checkedAt);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].startsAtUtc).toBe('2027-01-01T01:15:00.000Z');
    expect(result.events[0].status).toBe('scheduled');
    expect(result.excluded).toContainEqual({ reason: 'invalid_or_duplicate_schedule_row', count: 2 });
    expect(result.excluded).toContainEqual({ reason: 'invalid_or_ambiguous_kickoff_time', count: 1 });
  });

  it('keeps only supported nonnegative stats that join to the same source event and team', () => {
    const event: Event = { id: '2026_17_BUF_MIA', sport: 'NFL', homeTeamId: 'MIA', awayTeamId: 'BUF',
      startsAtUtc: '2026-12-30T01:15:00.000Z', status: 'final', source: stamp };
    const rows: CsvRow[] = [
      { season: '2026', game_id: event.id, player_id: 'p1', recent_team: 'BUF', opponent_team: 'MIA', passing_yards: '240', passing_interceptions: '1', rushing_yards: '0', receiving_yards: 'NA', receptions: 'NA', carries: '2' },
      { season: '2026', game_id: event.id, player_id: 'p2', recent_team: 'NYJ', opponent_team: 'MIA', passing_yards: '100' },
      { season: '2026', game_id: 'missing', player_id: 'p3', recent_team: 'BUF', passing_yards: '1' },
      { season: '2026', game_id: event.id, player_id: 'p4', recent_team: 'BUF', opponent_team: 'NYJ', receiving_yards: '42' },
    ];
    const result = normalizePlayerStatsRows(rows, 2026, [event], stamp);
    expect(result.playerGameStats).toHaveLength(1);
    expect(result.playerGameStats[0].stats).toMatchObject({ passing_yards: 240, interceptions: 1, rushing_yards: 0, rush_attempts: 2 });
    expect(result.excluded).toContainEqual({ reason: 'team_mismatch', count: 1 });
    expect(result.excluded).toContainEqual({ reason: 'unmatched_event_or_player_id', count: 1 });
    expect(result.excluded).toContainEqual({ reason: 'opponent_mismatch', count: 1 });
    const nonfinal = normalizePlayerStatsRows(rows, 2026, [{ ...event, status: 'unknown' }], stamp);
    expect(nonfinal.playerGameStats).toHaveLength(0);
    expect(nonfinal.excluded.some(item => item.reason === 'nonfinal_event')).toBe(true);
  });

  it('links player-history admission to a schedule-normalized final event', () => {
    const schedule = normalizeScheduleRows([
      { season: '2026', game_id: 'final-game', gameday: '2026-12-29', gametime: '13:00', home_team: 'BUF', away_team: 'MIA', home_score: '21', away_score: '17' },
      { season: '2026', game_id: 'upcoming-game', gameday: '2026-12-31', gametime: '13:00', home_team: 'BUF', away_team: 'NYJ', home_score: 'NA', away_score: 'NA' },
    ], 2026, stamp, checkedAt);
    expect(schedule.events.find(item => item.id === 'final-game')?.status).toBe('final');
    expect(schedule.events.find(item => item.id === 'upcoming-game')?.status).toBe('scheduled');
    const stats = normalizePlayerStatsRows([
      { season: '2026', game_id: 'final-game', player_id: 'p1', recent_team: 'BUF', opponent_team: 'MIA', receiving_yards: '41' },
      { season: '2026', game_id: 'upcoming-game', player_id: 'p1', recent_team: 'BUF', opponent_team: 'NYJ', receiving_yards: '80' },
    ], 2026, schedule.events, stamp);
    expect(stats.playerGameStats.map(item => item.eventId)).toEqual(['final-game']);
    expect(stats.excluded).toContainEqual({ reason: 'nonfinal_event', count: 1 });
  });

  it('matches a roster row to exact event week and does not interpret ACT as game participation', () => {
    const game: Event = { id: '2026_17_BUF_MIA', sport: 'NFL', homeTeamId: 'MIA', awayTeamId: 'BUF',
      startsAtUtc: '2027-01-01T01:15:00.000Z', status: 'scheduled', source: stamp };
    const schedules = [{ game_id: game.id, season: '2026', week: '17', game_type: 'REG' }];
    const rows: CsvRow[] = [
      { season: '2026', week: '17', game_type: 'REG', team: 'BUF', gsis_id: 'p1', full_name: 'Player One', football_name: 'Player', position: 'QB', status: 'ACT' },
      { season: '2026', week: '16', game_type: 'REG', team: 'BUF', gsis_id: 'p2', full_name: 'Wrong Week', position: 'QB', status: 'ACT' },
      { season: '2026', week: '17', game_type: 'REG', team: 'MIA', gsis_id: 'p3', full_name: 'Inactive Player', position: 'WR', status: 'INA' },
    ];
    const result = normalizeWeeklyRosterRows(rows, schedules, 2026, [game], stamp);
    expect(result.athletes).toHaveLength(2);
    expect(result.athletes.find(item => item.id === 'p1')?.participation).toBe('unknown');
    expect(result.athletes.find(item => item.id === 'p1')?.displayName).toBe('Player One');
    expect(result.athletes.find(item => item.id === 'p3')?.participation).toBe('inactive');
    expect(result.athletes.some(item => item.id === 'p2')).toBe(false);
  });

  it('uses only the nearest upcoming event week for each team', () => {
    const week17: Event = { id: 'g17', sport: 'NFL', homeTeamId: 'BUF', awayTeamId: 'MIA', startsAtUtc: '2026-12-31T18:00:00.000Z', status: 'scheduled', source: stamp };
    const week18: Event = { id: 'g18', sport: 'NFL', homeTeamId: 'BUF', awayTeamId: 'NYJ', startsAtUtc: '2027-01-07T18:00:00.000Z', status: 'scheduled', source: stamp };
    const schedules = [{ game_id: 'g17', week: '17', game_type: 'REG' }, { game_id: 'g18', week: '18', game_type: 'REG' }];
    const result = normalizeWeeklyRosterRows([
      { season: '2026', week: '17', game_type: 'REG', team: 'BUF', gsis_id: 'p17', status: 'ACT' },
      { season: '2026', week: '18', game_type: 'REG', team: 'BUF', gsis_id: 'p18', status: 'ACT' },
    ], schedules, 2026, [week17, week18], stamp);
    expect(result.athletes.map(row => row.id)).toEqual(['p17']);
  });

  it('suppresses a player when the nearest-event roster has conflicting duplicate statuses', () => {
    const game: Event = { id: 'g17', sport: 'NFL', homeTeamId: 'BUF', awayTeamId: 'MIA', startsAtUtc: '2026-12-31T18:00:00.000Z', status: 'scheduled', source: stamp };
    const result = normalizeWeeklyRosterRows([
      { season: '2026', week: '17', game_type: 'REG', team: 'BUF', gsis_id: 'p1', status: 'ACT' },
      { season: '2026', week: '17', game_type: 'REG', team: 'BUF', gsis_id: 'p1', status: 'INA' },
      { season: '2026', week: '17', game_type: 'REG', team: 'BUF', gsis_id: 'p1', status: 'ACT' },
    ], [{ game_id: 'g17', week: '17', game_type: 'REG' }], 2026, [game], stamp);
    expect(result.athletes).toHaveLength(0);
    expect(result.excluded).toContainEqual({ reason: 'conflicting_roster_status', count: 1 });
  });

  it('preserves injury observations when the source supplies no per-row update column', async () => {
    const { normalizeInjuryRows } = await import('../../src/adapters/nflverse');
    const result = normalizeInjuryRows([{ season: '2026', week: '17', team: 'BUF', gsis_id: 'p1', report_status: 'Questionable', practice_status: 'Limited' }], 2026);
    expect(result.injuries).toEqual([{ playerId: 'p1', teamId: 'BUF', week: 17, reportStatus: 'Questionable', practiceStatus: 'Limited' }]);
    expect(result.excluded).toContainEqual({ reason: 'row_timestamp_unavailable', count: 1 });
  });
});
