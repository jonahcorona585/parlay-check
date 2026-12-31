import { describe, expect, it, vi } from 'vitest';
import type { Athlete, Event, Forecast, PlayerGameStat, Selection, SourceStamp } from '../../src/domain/contracts';
import { classifyFreshness } from '../../src/domain/freshness';
import { forecastSelection, withholdParlayProbability } from '../../src/domain/forecast';
import { evaluateForecasts } from '../../src/domain/evaluation';
import { settleSelection } from '../../src/domain/settlement';
import { easternWallTimeToUtc, wallTimeToUtc } from '../../src/domain/time';
import { loadQuickDrawHistory } from '../../src/services/research';
import { clearNflverseResponseCache } from '../../src/adapters/nflverse';

const now = '2026-12-30T18:00:00.000Z';
const source: SourceStamp = { provider: 'nflverse', dataset: 'stats_player', sourceUrl: 'https://example.test/stats.csv',
  license: 'CC BY 4.0', providerUpdatedAt: now, checkedAt: now, freshness: 'fresh' };
const event: Event = { id: 'g-next', sport: 'NFL', homeTeamId: 'BUF', awayTeamId: 'MIA', startsAtUtc: '2027-01-02T18:00:00.000Z', status: 'scheduled', source };
const selection: Selection = { id: 's1', eventId: event.id, playerId: 'p1', playerName: 'Test Player', sport: 'NFL', market: 'receiving_yards',
  period: 'game', side: 'over', line: 49.5, origin: 'user_entered', capturedAt: '2026-12-30T17:00:00.000Z', status: 'open', sourceLabel: 'Manual line' };
const athlete: Athlete = { id: 'p1', displayName: 'Test Player', teamId: 'BUF', position: 'WR', participation: 'active', participationAsOf: now, source };
const injuryAssessment = { eventId: event.id, playerId: athlete.id, teamId: athlete.teamId!, status: 'clear' as const, asOf: now, source };
const gateContext = { now, eventAsOfMaxAgeSeconds: 3600, athleteAsOfMaxAgeSeconds: 3600, injuryAsOfMaxAgeSeconds: 3600,
  quoteMaxAgeSeconds: 1800, sourceSnapshotHash: 'hash', injuryAssessment };
const history: PlayerGameStat[] = Array.from({ length: 10 }, (_, index) => ({ id: `g${index}:p1`, eventId: `g${index}`, playerId: 'p1',
  playedAtUtc: `2026-12-${String(19 - index).padStart(2, '0')}T18:00:00.000Z`, teamId: 'BUF', stats: { receiving_yards: index % 2 ? 70 : 30 }, source }));

describe('freshness and time zones', () => {
  it('does not call missing or future provider timestamps fresh', () => {
    expect(classifyFreshness(undefined, now, 3600).freshness).toBe('unknown');
    expect(classifyFreshness('2026-12-30T18:01:00.000Z', now, 3600).freshness).toBe('unknown');
    expect(classifyFreshness('2026-12-30T17:30:00.000Z', now, 3600).freshness).toBe('fresh');
    expect(classifyFreshness('2026-12-30T16:30:00.000Z', now, 3600).freshness).toBe('aging');
    expect(classifyFreshness('2026-12-30T15:00:00.000Z', now, 3600).freshness).toBe('stale');
  });

  it('converts Eastern kickoffs across daylight saving time and rejects ambiguous local times', () => {
    expect(easternWallTimeToUtc('2026-12-30', '13:00')).toBe('2026-12-30T18:00:00.000Z');
    expect(easternWallTimeToUtc('2026-07-30', '13:00')).toBe('2026-07-30T17:00:00.000Z');
    expect(easternWallTimeToUtc('2026-03-08', '02:30')).toBeUndefined();
    expect(easternWallTimeToUtc('2026-11-01', '01:30')).toBeUndefined();
  });

  it('uses the explicitly selected IANA zone and rejects daylight-saving gaps or repeats', () => {
    expect(wallTimeToUtc('2026-12-30', '13:00', 'America/Los_Angeles')).toBe('2026-12-30T21:00:00.000Z');
    expect(wallTimeToUtc('2026-03-08', '02:30', 'America/Los_Angeles')).toBeUndefined();
    expect(wallTimeToUtc('2026-11-01', '01:30', 'America/Los_Angeles')).toBeUndefined();
    expect(wallTimeToUtc('2027-03-14', '02:30', 'America/New_York')).toBeUndefined();
    expect(wallTimeToUtc('2027-11-07', '01:30', 'America/New_York')).toBeUndefined();
    expect(wallTimeToUtc('2026-12-30', '13:00', 'invalid zone')).toBeUndefined();
  });
});

describe('conservative NFL baseline', () => {
  it('requires fresh explicit participation and exact pre-event lines', () => {
    const unknown = { ...athlete, participation: 'unknown' as const };
    expect(forecastSelection(selection, event, unknown, history, gateContext).status).toBe('withheld');
    const lateLine = { ...selection, capturedAt: '2027-01-02T18:00:00.000Z' };
    expect(forecastSelection(lateLine, event, athlete, history, gateContext).status).toBe('withheld');
    const staleAthlete = { ...athlete, participationAsOf: '2026-12-28T18:00:00.000Z' };
    expect(forecastSelection(selection, event, staleAthlete, history, gateContext).status).toBe('withheld');
    const staleEvent = { ...event, source: { ...source, freshness: 'stale' as const } };
    expect(forecastSelection(selection, staleEvent, athlete, history, gateContext).status).toBe('withheld');
  });

  it('requires fresh event-linked injury clearance and rejects questionable, mismatched, or stale assessments', () => {
    expect(forecastSelection(selection, event, athlete, history, { ...gateContext, injuryAssessment: undefined }).status).toBe('withheld');
    expect(forecastSelection(selection, event, athlete, history, { ...gateContext, injuryAssessment: { ...injuryAssessment, status: 'questionable' } }).status).toBe('withheld');
    expect(forecastSelection(selection, event, athlete, history, { ...gateContext, injuryAssessment: { ...injuryAssessment, playerId: 'wrong' } }).status).toBe('withheld');
    expect(forecastSelection(selection, event, athlete, history, { ...gateContext, injuryAssessment: { ...injuryAssessment, asOf: '2026-12-28T18:00:00.000Z' } }).status).toBe('withheld');
    expect(forecastSelection(selection, event, athlete, history, gateContext).status).toBe('ready');
  });

  it('uses only prior same-team games and reports a smoothed empirical rate with uncertainty', () => {
    const result = forecastSelection(selection, event, athlete, history, { ...gateContext, sourceSnapshotHash: 'frozen-hash' });
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.forecast.probabilityOver).toBeCloseTo(0.5);
      expect(result.forecast.probabilityUnder).toBeCloseTo(0.5);
      expect(result.forecast.sampleSize).toBe(10);
      expect(result.forecast.uncertainty.lower).toBeLessThan(0.5);
      expect(result.forecast.uncertainty.upper).toBeGreaterThan(0.5);
      expect(result.forecast.assumptions.join(' ')).toContain('No opponent');
    }
  });

  it('excludes stale source rows and deduplicates player-event history before sampling', () => {
    const duplicate = { ...history[0], id: 'duplicate-row', stats: { receiving_yards: 99 } };
    const withDuplicate = forecastSelection(selection, event, athlete, [...history, duplicate], gateContext);
    expect(withDuplicate.status).toBe('ready');
    if (withDuplicate.status === 'ready') expect(withDuplicate.forecast.sampleSize).toBe(10);
    const staleRows = history.map(row => ({ ...row, source: { ...row.source, freshness: 'stale' as const } }));
    expect(forecastSelection(selection, event, athlete, staleRows, gateContext).status).toBe('withheld');
  });

  it('withholds a whole-number line when historical push probability is not represented', () => {
    const wholeNumberLine = { ...selection, line: 50 };
    const result = forecastSelection(wholeNumberLine, event, athlete, history, gateContext);
    expect(result.status).toBe('withheld');
    if (result.status === 'withheld') expect(result.reason).toContain('push probability');
  });

  it('requires verified quotes to have provider, label, and a fresh timestamp no later than capture', () => {
    const verified = { ...selection, origin: 'verified_quote' as const };
    const context = { ...gateContext, quoteMaxAgeSeconds: 7200 };
    expect(forecastSelection(verified, event, athlete, history, context).status).toBe('withheld');
    const currentQuote = { ...verified, provider: 'ExampleBook', providerUpdatedAt: '2026-12-30T16:45:00.000Z' };
    expect(forecastSelection(currentQuote, event, athlete, history, context).status).toBe('ready');
    const staleQuote = { ...currentQuote, providerUpdatedAt: '2026-12-30T15:00:00.000Z' };
    expect(forecastSelection(staleQuote, event, athlete, history, context).status).toBe('withheld');
    const futureQuote = { ...currentQuote, providerUpdatedAt: '2026-12-30T17:30:00.000Z' };
    expect(forecastSelection(futureQuote, event, athlete, history, context).status).toBe('withheld');
  });

  it('withholds same-entry probabilities without a validated dependence model', () => {
    expect(withholdParlayProbability(2).status).toBe('withheld');
  });
});

describe('frozen forecast evaluation and settlement', () => {
  const makeForecast = (id: string, probabilityOver: number, createdAt = '2026-12-30T17:00:00.000Z', frozenAt = '2026-12-30T17:00:00.000Z'): Forecast => ({
    id, selectionId: 's1', probabilityOver, probabilityUnder: 1 - probabilityOver, createdAt, frozenAt,
    modelVersion: 'test-v1', sourceSnapshotHash: 'hash', sampleSize: 12, uncertainty: { lower: 0.1, upper: 0.9, method: 'test' },
    assumptions: [], exclusions: [], status: 'settled',
  });
  const outcomeSource: SourceStamp = { provider: 'Official results', dataset: 'final-player-box-scores', sourceUrl: 'https://results.example.test/nfl',
    license: 'Test', providerUpdatedAt: '2027-01-02T19:00:00.000Z', checkedAt: '2027-01-02T19:05:00.000Z', freshness: 'fresh' };
  const verifiedOutcome = { kind: 'verified_source' as const, source: outcomeSource };

  it('compares scored outcomes with an explicit 50/50 Brier baseline and ignores post-start or revised records', () => {
    const result = evaluateForecasts([
      { forecast: makeForecast('valid', 0.8), outcome: 'over', marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z', outcomeProvenance: verifiedOutcome },
      { forecast: makeForecast('later-revision', 0.99, '2026-12-30T17:30:00.000Z', '2026-12-30T17:30:00.000Z'), outcome: 'over', marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z', outcomeProvenance: verifiedOutcome },
      { forecast: makeForecast('late', 0.99, '2027-01-02T18:01:00.000Z', '2027-01-02T18:01:00.000Z'), outcome: 'over', marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z', outcomeProvenance: verifiedOutcome },
      { forecast: { ...makeForecast('pending', 0.6), selectionId: 's-pending' }, outcome: 'pending', marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z', outcomeProvenance: verifiedOutcome },
      { forecast: { ...makeForecast('push', 0.6), selectionId: 's-push' }, outcome: 'push', marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z', outcomeProvenance: verifiedOutcome },
    ], '2027-01-02T19:10:00.000Z');
    expect(result).toHaveLength(1);
    expect(result[0].sampleSize).toBe(1);
    expect(result[0].brierScore).toBeCloseTo(0.04);
    expect(result[0].baselineBrierScore).toBe(0.25);
    expect(result[0].baselineLabel).toContain('50/50 chance baseline');
    expect(result[0].interval).toBeUndefined();
  });

  it('reports a conservative Hoeffding Brier interval only after the minimum settled sample', () => {
    const makeRows = (count: number) => Array.from({ length: count }, (_, index) => ({
      forecast: { ...makeForecast(`forecast-${index}`, 0.2), selectionId: `selection-${index}` },
      outcome: 'under' as const,
      marketKey: 'receiving_yards',
      eventStartedAtUtc: '2027-01-02T18:00:00.000Z',
      outcomeProvenance: verifiedOutcome,
    }));
    const evaluatedAtUtc = '2027-01-02T19:10:00.000Z';
    const small = evaluateForecasts(makeRows(29), evaluatedAtUtc)[0];
    expect(small.sampleSize).toBe(29);
    expect(small.interval).toBeUndefined();
    const supported = evaluateForecasts(makeRows(30), evaluatedAtUtc)[0];
    const radius = Math.sqrt(Math.log(40) / (2 * 30));
    expect(supported.sampleSize).toBe(30);
    expect(supported.brierScore).toBeCloseTo(0.04);
    expect(supported.interval?.lower).toBe(0);
    expect(supported.interval?.upper).toBeCloseTo(0.04 + radius);
    expect(supported.interval?.method).toContain('95% two-sided Hoeffding bound');
    expect(supported.interval?.method).toContain('independent per-selection Brier scores');
  });

  it('excludes manual settlement and outcome rows without verified post-event provenance', () => {
    const rows = [
      { forecast: makeForecast('manual', 0.8), outcome: 'over' as const, marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z',
        outcomeProvenance: { kind: 'manual' as const, enteredAt: '2027-01-02T20:00:00.000Z', label: 'Manual entry' } },
      { forecast: makeForecast('missing-source', 0.7), outcome: 'over' as const, marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z',
        outcomeProvenance: { kind: 'verified_source' as const, source: { ...outcomeSource, providerUpdatedAt: undefined } } },
      { forecast: makeForecast('source-before-start', 0.7), outcome: 'over' as const, marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z',
        outcomeProvenance: { kind: 'verified_source' as const, source: { ...outcomeSource, providerUpdatedAt: '2027-01-02T17:59:00.000Z' } } },
      { forecast: makeForecast('future-source', 0.7), outcome: 'over' as const, marketKey: 'receiving_yards', eventStartedAtUtc: '2027-01-02T18:00:00.000Z',
        outcomeProvenance: { kind: 'verified_source' as const, source: { ...outcomeSource, checkedAt: '2027-01-02T19:11:00.000Z' } } },
    ];
    expect(evaluateForecasts(rows, '2027-01-02T19:10:00.000Z')).toEqual([]);
  });

  it('suppresses same-freeze records with conflicting forecast snapshots regardless of input order', () => {
    const eventStartedAtUtc = '2027-01-02T18:00:00.000Z';
    const first = { forecast: makeForecast('tie', 0.8), outcome: 'over' as const, marketKey: 'receiving_yards', eventStartedAtUtc, outcomeProvenance: verifiedOutcome };
    const conflict = { forecast: { ...makeForecast('tie', 0.7), sampleSize: 18, modelVersion: 'different-model', sourceSnapshotHash: 'different-hash',
        uncertainty: { lower: 0.2, upper: 0.8, method: 'different interval' } },
      outcome: 'over' as const, marketKey: 'receiving_yards', eventStartedAtUtc, outcomeProvenance: verifiedOutcome };
    const evaluatedAtUtc = '2027-01-02T19:10:00.000Z';
    expect(evaluateForecasts([first, conflict], evaluatedAtUtc)).toEqual([]);
    expect(evaluateForecasts([conflict, first], evaluatedAtUtc)).toEqual([]);
  });

  it('settles over/under, pushes, voids, and pending rows with explicit game status', () => {
    expect(settleSelection(selection, 70, 'final')).toBe('won');
    expect(settleSelection(selection, 20, 'final')).toBe('lost');
    expect(settleSelection(selection, 49.5, 'final')).toBe('push');
    expect(settleSelection(selection, undefined, 'postponed')).toBe('void');
    expect(settleSelection(selection, 70, 'scheduled')).toBe('pending');
    expect(settleSelection(selection, undefined, 'final', true)).toBe('void');
  });
});

describe('Quick Draw official archive results', () => {
  it('loads a bounded, timestamped latest-results slice and never labels results as forecasts', async () => {
    clearNflverseResponseCache();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    const numbers = Array.from({ length: 20 }, (_, index) => index + 1).join(', ');
    const fetcher = async (input: RequestInfo | URL) => String(input).includes('/resource/7sqk-ycpk.json')
      ? new Response(JSON.stringify([{ draw_date: '2026-12-30T00:00:00.000', draw_time: '13:00', draw_number: '999', winning_numbers: numbers, extra_multiplier: '2X' }]))
      : new Response(JSON.stringify({ rowsUpdatedAt: Math.floor(Date.parse(now) / 1000) }));
    const result = await loadQuickDrawHistory(new Date(now), fetcher);
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.data).toHaveLength(1);
      expect(result.data[0].numbers).toHaveLength(20);
      expect(result.data[0].drawnAtUtc).toBe('2026-12-30T18:00:00.000Z');
      expect(result.data[0].extra).toBe('2X');
      expect(result.source.license).toContain('Unspecified');
    }
  });

  it('normalizes NY Open Data after-midnight times encoded above hour 24', async () => {
    clearNflverseResponseCache();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    const numbers = Array.from({ length: 20 }, (_, index) => index + 1).join(' ');
    const fetcher = async (input: RequestInfo | URL) => String(input).includes('/resource/7sqk-ycpk.json')
      ? new Response(JSON.stringify([{ draw_date: '2026-12-29T00:00:00.000', draw_time: '27:24', draw_number: '3046897', winning_numbers: numbers }]))
      : new Response(JSON.stringify({ rowsUpdatedAt: Math.floor(Date.parse(now) / 1000) }));
    const result = await loadQuickDrawHistory(new Date(now), fetcher);
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.data[0].drawTimeEastern).toBe('03:24');
      expect(result.data[0].drawnAtUtc).toBe('2026-12-30T08:24:00.000Z');
    }
  });

  it('rejects invalid calendar dates, malformed wall times, and future-dated result rows', async () => {
    clearNflverseResponseCache();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    const numbers = Array.from({ length: 20 }, (_, index) => index + 1).join(' ');
    const rows = [
      { draw_date: '2026-02-31T00:00:00.000', draw_time: '13:00', draw_number: 'a', winning_numbers: numbers },
      { draw_date: '2026-12-30T00:00:00.000', draw_time: '13:00junk', draw_number: 'b', winning_numbers: numbers },
      { draw_date: '2026-12-30T00:00:00.000', draw_time: '23:59', draw_number: 'c', winning_numbers: numbers },
    ];
    const fetcher = async (input: RequestInfo | URL) => String(input).includes('/resource/7sqk-ycpk.json')
      ? new Response(JSON.stringify(rows))
      : new Response(JSON.stringify({ rowsUpdatedAt: Math.floor(Date.parse(now) / 1000) }));
    const result = await loadQuickDrawHistory(new Date(now), fetcher);
    expect(result.status).toBe('unavailable');
  });

  it('preserves the original source check time when Quick Draw data comes from the response cache', async () => {
    clearNflverseResponseCache();
    let clock = Date.parse(now);
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const numbers = Array.from({ length: 20 }, (_, index) => index + 1).join(' ');
    const fetcher = async (input: RequestInfo | URL) => String(input).includes('/resource/7sqk-ycpk.json')
      ? new Response(JSON.stringify([{ draw_date: '2026-12-30T00:00:00.000', draw_time: '13:00', draw_number: '1001', winning_numbers: numbers }]))
      : new Response(JSON.stringify({ rowsUpdatedAt: Math.floor((Date.parse(now) - 60 * 60 * 1000) / 1000) }));
    const first = await loadQuickDrawHistory(new Date(now), fetcher);
    expect(first.status).toBe('ready');
    const firstCheckedAt = first.status === 'ready' ? first.source.checkedAt : '';
    clock += 60_000;
    const cached = await loadQuickDrawHistory(new Date(now), fetcher);
    expect(cached.status).toBe('ready');
    if (cached.status === 'ready') expect(cached.source.checkedAt).toBe(firstCheckedAt);
  });

  it('withholds stale metadata and malformed draw number sets', async () => {
    clearNflverseResponseCache();
    const fetcher = async (input: RequestInfo | URL) => String(input).includes('/resource/7sqk-ycpk.json')
      ? new Response(JSON.stringify([{ draw_date: '2026-12-30T00:00:00.000', draw_time: '13:00', draw_number: '999', winning_numbers: '1, 2, 3' }]))
      : new Response(JSON.stringify({ rowsUpdatedAt: Math.floor(Date.parse('2026-12-20T18:00:00.000Z') / 1000) }));
    const result = await loadQuickDrawHistory(new Date(now), fetcher);
    expect(result.status).toBe('unavailable');
  });
});
