import type { AppData, SportResearchData } from '../app/view-model';
import type { Athlete, Availability, EvaluationSummary, NflResearchData, QuickDrawBaseline, SourceStamp, Sport } from '../domain/contracts';
import { buildNflResearchData, fetchCachedText, loadCsvDataset, normalizeInjuryRows, normalizePlayerStatsRows, normalizeScheduleRows, normalizeWeeklyRosterRows, NFLVERSE_ATTRIBUTION, NFLVERSE_DATA_URL, type DatasetLoad, type DatasetRows, type InjuryObservation } from '../adapters/nflverse';
import { easternWallTimeToUtc } from '../domain/time';

export type DatasetHealth =
  | { status: 'ready'; source: SourceStamp; rowCount: number; ageSeconds?: number; coverageYears?: number[] }
  | { status: 'partial'; source: SourceStamp; rowCount: number; coverageYears: number[]; missingYears: number[]; warning: string }
  | { status: 'unavailable'; reason: string; checkedAt: string }
  | { status: 'error'; message: string; checkedAt: string; retryable: boolean };

export interface ResearchSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  status: 'ready' | 'partial' | 'unavailable' | 'error';
  /** Remote transport/parse errors are separate from providers that have no usable artifact. */
  error?: { message: string; retryable: boolean };
  sources: {
    nba: { status: 'unavailable'; reason: string; checkedAt: string };
    nflverse: {
      schedules: DatasetHealth;
      playerStats: DatasetHealth;
      weeklyRosters: DatasetHealth;
      injuries: DatasetHealth;
    };
    quickDrawHistory: DatasetHealth;
  };
  /** Complete current-season schedule plus supported player histories, with exclusions counted. */
  nflResearch: Availability<NflResearchData>;
  /** Injury report rows stay separate and do not imply active status when absent. */
  nflInjuries: Availability<InjuryObservation[]>;
  quickDrawHistory: Availability<QuickDrawResult[]>;
  /** The UI-facing shape already used by the rebuild. */
  appData: AppData;
  quickDrawChanceBaseline: QuickDrawBaseline;
  attribution: string;
}

export interface QuickDrawResult {
  drawNumber: string;
  drawnAtUtc: string;
  drawTimeEastern: string;
  numbers: number[];
  extra?: string;
  source: SourceStamp;
}

const NBA_UNAVAILABLE = 'No licensed NBA schedule, roster, prop-line, or stats feed is configured. NBA predictions are withheld.';
const NFL_SELECTION_UNAVAILABLE = 'No verified current player-prop quote feed is connected. Enter an exact line manually to use the forecast engine.';
const NFL_FORECAST_UNAVAILABLE = 'Forecasts require a fresh event-linked participation signal and a supported exact line. The available roster history does not confirm game participation.';
const EVALUATION_UNAVAILABLE = 'No frozen, settled prospective forecast records are available yet.';

function unavailable<T>(reason: string, checkedAt: string): Availability<T> {
  return { status: 'unavailable', reason, checkedAt };
}
function asDatasetHealth<T>(result: DatasetLoad<T>, rowCount: number): DatasetHealth {
  if (result.status === 'ready') return { status: 'ready', source: result.source, rowCount, ...(result.ageSeconds !== undefined ? { ageSeconds: result.ageSeconds } : {}) };
  return result;
}
function ready<T>(data: T, source: SourceStamp): Availability<T> { return { status: 'ready', data, source }; }
function sourceOrUnavailable<T>(result: DatasetLoad<DatasetRows>, value: T, staleReason: string): Availability<T> {
  if (result.status !== 'ready') return result.status === 'error'
    ? { status: 'error', message: result.message, checkedAt: result.checkedAt, retryable: result.retryable }
    : unavailable(result.reason, result.checkedAt);
  if (result.source.freshness === 'stale' || result.source.freshness === 'unknown') return unavailable(staleReason, result.source.checkedAt);
  return ready(value, result.source);
}

export function getNflSeason(now: Date): number {
  return now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

function emptySport(reason: string, checkedAt: string): SportResearchData {
  return {
    events: unavailable(reason, checkedAt),
    athletes: unavailable(reason, checkedAt),
    selections: unavailable(reason, checkedAt),
    forecasts: unavailable(NFL_FORECAST_UNAVAILABLE, checkedAt),
    evaluations: unavailable(EVALUATION_UNAVAILABLE, checkedAt),
  };
}

export function quickDrawChanceBaseline(): QuickDrawBaseline {
  return {
    numbersDrawn: 20,
    rangeStart: 1,
    rangeEnd: 80,
    drawsPerDay: 353,
    chanceNote: 'The game draws 20 numbers from 1–80 every four minutes, with drawings closed from 3:30–4:00 a.m. Eastern. Historical draws do not predict the next draw. The daily count is an approximate cadence-derived figure.',
    resultVerificationUrl: 'https://nylottery.ny.gov/live-drawings/quickdraw',
  };
}

function metadataUpdatedAt(metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== 'object') return undefined;
  const record = metadata as Record<string, unknown>;
  const raw = record.rowsUpdatedAt ?? record.rowsUpdatedAtStr ?? record.viewLastModified ?? record.updatedAt;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const milliseconds = raw < 10_000_000_000 ? raw * 1000 : raw;
    return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : undefined;
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
    const numeric = Number(raw);
    if (Number.isFinite(numeric)) return new Date(numeric < 10_000_000_000 ? numeric * 1000 : numeric).toISOString();
  }
  return undefined;
}

function normalizeQuickDrawRow(row: Record<string, unknown>, source: SourceStamp): QuickDrawResult | undefined {
  const drawDate = String(row.draw_date ?? '').slice(0, 10);
  const rawTime = String(row.draw_time ?? '').trim();
  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(rawTime);
  if (!timeMatch) return undefined;
  const rawHour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? '0');
  if (rawHour > 27 || minute > 59 || second > 59) return undefined;
  const dateOffset = Math.floor(rawHour / 24);
  const normalizedHour = rawHour % 24;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(drawDate);
  if (!dateMatch) return undefined;
  const [year, month, day] = dateMatch.slice(1).map(Number);
  const originalDate = new Date(Date.UTC(year, month - 1, day));
  if (![year, month, day].every(Number.isFinite) || originalDate.getUTCFullYear() !== year || originalDate.getUTCMonth() !== month - 1 || originalDate.getUTCDate() !== day) return undefined;
  const adjustedDate = new Date(Date.UTC(year, month - 1, day + dateOffset)).toISOString().slice(0, 10);
  const time = `${String(normalizedHour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const wallTime = second ? `${time}:${String(second).padStart(2, '0')}` : time;
  const drawnAtUtc = easternWallTimeToUtc(adjustedDate, wallTime);
  const rawNumbers = String(row.winning_numbers ?? '');
  const numbers = rawNumbers.match(/\d+/g)?.map(Number) ?? [];
  if (!drawnAtUtc || Date.parse(drawnAtUtc) > Date.parse(source.checkedAt) || numbers.length !== 20 ||
      numbers.some(number => !Number.isInteger(number) || number < 1 || number > 80) || new Set(numbers).size !== 20) return undefined;
  const drawNumber = String(row.draw_number ?? '').trim();
  if (!drawNumber) return undefined;
  const extra = String(row.extra_multiplier ?? row.extra ?? '').trim();
  return { drawNumber, drawnAtUtc, drawTimeEastern: time.slice(0, 5), numbers,
    ...(extra && extra.toLowerCase() !== 'null' ? { extra } : {}), source };
}

export async function loadQuickDrawHistory(now = new Date(), fetcher: typeof fetch = fetch): Promise<DatasetLoad<QuickDrawResult[]>> {
  const checkedAt = now.toISOString();
  const dataset = 'ny-open-data-quick-draw-winning-numbers-7sqk-ycpk';
  const sourceUrl = 'https://data.ny.gov/resource/7sqk-ycpk.json?$limit=20&$order=draw_date%20DESC,draw_time%20DESC,draw_number%20DESC';
  try {
    const [recordsResponse, metadataResponse] = await Promise.all([
      fetchCachedText(sourceUrl, fetcher),
      fetchCachedText('https://data.ny.gov/api/views/7sqk-ycpk.json', fetcher),
    ]);
    if (recordsResponse.response.status === 404) return { status: 'unavailable', reason: 'The NY Open Data Quick Draw archive is not available.', checkedAt: recordsResponse.checkedAt };
    if (!recordsResponse.response.ok) return { status: 'error', message: `NY Open Data results returned HTTP ${recordsResponse.response.status}.`, checkedAt: recordsResponse.checkedAt,
      retryable: recordsResponse.response.status >= 500 || recordsResponse.response.status === 429 };
    if (!metadataResponse.response.ok) {
      return metadataResponse.response.status === 404
        ? { status: 'unavailable', reason: 'The NY Open Data update timestamp is unavailable, so recent results are not displayed.', checkedAt: metadataResponse.checkedAt }
        : { status: 'error', message: `NY Open Data metadata returned HTTP ${metadataResponse.response.status}.`, checkedAt: metadataResponse.checkedAt,
            retryable: metadataResponse.response.status >= 500 || metadataResponse.response.status === 429 };
    }
    let rows: unknown;
    let metadata: unknown;
    try { rows = JSON.parse(recordsResponse.body); metadata = JSON.parse(metadataResponse.body); }
    catch { return { status: 'error', message: 'NY Open Data returned malformed JSON.', checkedAt: recordsResponse.checkedAt, retryable: false }; }
    if (!Array.isArray(rows)) return { status: 'error', message: 'NY Open Data results were not a row array.', checkedAt: recordsResponse.checkedAt, retryable: false };
    const providerUpdatedAt = metadataUpdatedAt(metadata);
    const maxAgeSeconds = 4 * 60 * 60;
    const sourceCheckedAt = [recordsResponse.checkedAt, metadataResponse.checkedAt]
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? checkedAt;
    const ageSeconds = providerUpdatedAt ? Math.floor((Date.parse(sourceCheckedAt) - Date.parse(providerUpdatedAt)) / 1000) : Number.NaN;
    const freshness = !Number.isFinite(ageSeconds) || ageSeconds < 0 ? 'unknown' : ageSeconds <= maxAgeSeconds ? 'fresh' : ageSeconds <= maxAgeSeconds * 2 ? 'aging' : 'stale';
    const source: SourceStamp = { provider: 'New York State Gaming Commission / NY Open Data', dataset,
      sourceUrl: 'https://data.ny.gov/d/7sqk-ycpk', license: 'Unspecified by dataset publisher; source attribution retained',
      ...(providerUpdatedAt ? { providerUpdatedAt } : {}), checkedAt: sourceCheckedAt, freshness };
    if (freshness === 'unknown') return { status: 'unavailable', reason: 'The NY Open Data archive has no trusted recent update timestamp. Historical results are withheld.', checkedAt: sourceCheckedAt };
    if (freshness === 'stale') return { status: 'unavailable', reason: 'The NY Open Data archive update is stale. Historical results are withheld.', checkedAt: sourceCheckedAt };
    const excluded = rows.length;
    const history = rows.flatMap(row => row && typeof row === 'object' ? [normalizeQuickDrawRow(row as Record<string, unknown>, source)].filter((value): value is QuickDrawResult => Boolean(value)) : [])
      .sort((a, b) => Date.parse(b.drawnAtUtc) - Date.parse(a.drawnAtUtc));
    if (!history.length) return { status: 'unavailable', reason: `No valid Quick Draw rows were returned (${excluded} rows checked).`, checkedAt: sourceCheckedAt };
    return { status: 'ready', data: history, source, ageSeconds };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'Unable to fetch NY Open Data Quick Draw results.', checkedAt: new Date(Date.now()).toISOString(), retryable: true };
  }
}

function errorSummary(results: DatasetLoad<unknown>[]): ResearchSnapshot['error'] | undefined {
  const failures = results.filter(result => result.status === 'error');
  return failures.length ? { message: failures.map(result => result.status === 'error' ? result.message : '').filter(Boolean).join(' '), retryable: failures.some(result => result.status === 'error' && result.retryable) } : undefined;
}

export interface ResearchLoaderOptions {
  now?: Date;
  fetcher?: typeof fetch;
}

export async function loadResearchSnapshot(options: ResearchLoaderOptions = {}): Promise<ResearchSnapshot> {
  const nowDate = options.now ?? new Date();
  const now = nowDate.toISOString();
  const season = getNflSeason(nowDate);
  const fetcher = options.fetcher ?? fetch;
  const scheduleUrl = `${NFLVERSE_DATA_URL}/schedules/games.csv`;
  const rosterUrl = `${NFLVERSE_DATA_URL}/weekly_rosters/roster_weekly_${season}.csv`;
  const injuryUrl = `${NFLVERSE_DATA_URL}/injuries/injuries_${season}.csv`;
  const historySeasons = Array.from({ length: 5 }, (_, index) => season - 4 + index);
  const [scheduleResult, statsResults, rosterResult, injuriesResult, quickDrawResult] = await Promise.all([
    loadCsvDataset('schedules', scheduleUrl, now, 3 * 60 * 60, fetcher, 'schedules', 'nflverse:asset:schedules:games.csv'),
    Promise.all(historySeasons.map(year => loadCsvDataset(`stats_player_week_${year}`,
      `${NFLVERSE_DATA_URL}/stats_player/stats_player_week_${year}.csv`, now,
      year === season ? 48 * 60 * 60 : 365 * 24 * 60 * 60, fetcher, 'stats_player', `nflverse:asset:stats_player:stats_player_week_${year}.csv`))),
    loadCsvDataset('weekly_rosters', rosterUrl, now, 36 * 60 * 60, fetcher, 'weekly_rosters', `nflverse:asset:weekly_rosters:roster_weekly_${season}.csv`),
    loadCsvDataset('injuries', injuryUrl, now, 36 * 60 * 60, fetcher, 'injuries', `nflverse:asset:injuries:injuries_${season}.csv`),
    loadQuickDrawHistory(nowDate, fetcher),
  ]);
  const currentStatsResult = statsResults[statsResults.length - 1];
  const loadedStats = statsResults.map((result, index) => ({ result, year: historySeasons[index] })).filter(item => item.result.status === 'ready');
  const loadedYears = loadedStats.map(item => item.year);
  const missingYears = historySeasons.filter(year => !loadedYears.includes(year));
  const newestStatsResult = [...loadedStats].sort((a, b) => b.year - a.year)[0]?.result;
  const playerStatsHealth: DatasetHealth = newestStatsResult && newestStatsResult.status === 'ready'
    ? missingYears.length
      ? { status: 'partial', source: { ...newestStatsResult.source, dataset: `stats_player_week_${loadedYears.join('_')}` },
          rowCount: loadedStats.reduce((sum, item) => sum + (item.result.status === 'ready' ? item.result.data.rows.length : 0), 0),
          coverageYears: loadedYears, missingYears, warning: 'One or more seasons were unavailable. Forecasts must expose the covered seasons.' }
      : { status: 'ready', source: { ...newestStatsResult.source, dataset: `stats_player_week_${loadedYears.join('_')}` },
          rowCount: loadedStats.reduce((sum, item) => sum + (item.result.status === 'ready' ? item.result.data.rows.length : 0), 0), coverageYears: loadedYears }
    : currentStatsResult.status === 'error'
      ? { status: 'error', message: currentStatsResult.message, checkedAt: now, retryable: currentStatsResult.retryable }
      : { status: 'unavailable', reason: currentStatsResult.status === 'unavailable' ? currentStatsResult.reason : 'NFL player history is unavailable.', checkedAt: now };

  const unavailableSports: Record<Sport, SportResearchData> = {
    NBA: emptySport(NBA_UNAVAILABLE, now),
    NFL: emptySport('NFL source check has not completed.', now),
  };
  const sources = {
    nba: { status: 'unavailable' as const, reason: NBA_UNAVAILABLE, checkedAt: now },
    nflverse: {
      schedules: asDatasetHealth(scheduleResult, scheduleResult.status === 'ready' ? scheduleResult.data.rows.length : 0),
      playerStats: playerStatsHealth,
      weeklyRosters: asDatasetHealth(rosterResult, rosterResult.status === 'ready' ? rosterResult.data.rows.length : 0),
      injuries: asDatasetHealth(injuriesResult, injuriesResult.status === 'ready' ? injuriesResult.data.rows.length : 0),
    },
    quickDrawHistory: asDatasetHealth(quickDrawResult, quickDrawResult.status === 'ready' ? quickDrawResult.data.length : 0),
  };

  let nflResearch: Availability<NflResearchData>;
  let nflInjuries: Availability<InjuryObservation[]>;
  let nflSport = emptySport('NFL schedule data is unavailable or stale.', now);
  const exclusions: Array<{ reason: string; count: number }> = [];
  let futureEvents: ReturnType<typeof normalizeScheduleRows>['events'] = [];
  let allEvents: ReturnType<typeof normalizeScheduleRows>['events'] = [];
  let playerGameStats: ReturnType<typeof normalizePlayerStatsRows>['playerGameStats'] = [];
  let athletes: ReturnType<typeof normalizeWeeklyRosterRows>['athletes'] = [];

  if (scheduleResult.status === 'ready') {
    const normalized = normalizeScheduleRows(scheduleResult.data.rows, season, scheduleResult.source, now);
    allEvents = historySeasons.flatMap(year => normalizeScheduleRows(scheduleResult.data.rows, year, scheduleResult.source, now).events);
    futureEvents = normalized.events.filter(event => event.status === 'scheduled' && Date.parse(event.startsAtUtc) > Date.parse(now));
    exclusions.push(...normalized.excluded);
  }
  if (scheduleResult.status === 'ready' && loadedStats.length) {
    for (const item of loadedStats) {
      if (item.result.status !== 'ready') continue;
      const normalizedStats = normalizePlayerStatsRows(item.result.data.rows, item.year, allEvents, item.result.source);
      playerGameStats.push(...normalizedStats.playerGameStats);
      exclusions.push(...normalizedStats.excluded);
    }
  }
  if (scheduleResult.status === 'ready' && rosterResult.status === 'ready') {
    const normalizedRoster = normalizeWeeklyRosterRows(rosterResult.data.rows, scheduleResult.data.rows, season, allEvents, rosterResult.source);
    athletes = normalizedRoster.athletes;
    exclusions.push(...normalizedRoster.excluded);
  }
  if (injuriesResult.status === 'ready') {
    const normalizedInjuries = normalizeInjuryRows(injuriesResult.data.rows, season);
    exclusions.push(...normalizedInjuries.excluded);
    nflInjuries = sourceOrUnavailable(injuriesResult, normalizedInjuries.injuries,
      'The injury report release has no trusted provider timestamp or is stale. Injury status is unavailable.');
  } else if (injuriesResult.status === 'error') nflInjuries = { status: 'error', message: injuriesResult.message, checkedAt: injuriesResult.checkedAt, retryable: injuriesResult.retryable };
  else nflInjuries = unavailable(injuriesResult.reason, now);

  const quickDrawHistory: Availability<QuickDrawResult[]> = quickDrawResult.status === 'ready'
    ? ready(quickDrawResult.data, quickDrawResult.source)
    : quickDrawResult.status === 'error'
      ? { status: 'error', message: quickDrawResult.message, checkedAt: quickDrawResult.checkedAt, retryable: quickDrawResult.retryable }
      : unavailable(quickDrawResult.reason, quickDrawResult.checkedAt);

  if (scheduleResult.status === 'ready') {
    const eventAvailability = sourceOrUnavailable(scheduleResult, futureEvents,
      'The NFL schedule release has no trusted update timestamp or is stale. Upcoming events are withheld.');
    const athleteAvailability: Availability<Athlete[]> = rosterResult.status === 'ready'
      ? sourceOrUnavailable<Athlete[]>(rosterResult, athletes, 'The weekly roster release has no trusted update timestamp or is stale. Current event rosters are withheld.')
      : rosterResult.status === 'error'
        ? { status: 'error' as const, message: rosterResult.message, checkedAt: rosterResult.checkedAt, retryable: rosterResult.retryable }
        : unavailable(rosterResult.reason, now);
    const selections = unavailable<import('../domain/contracts').Selection[]>(NFL_SELECTION_UNAVAILABLE, now);
    const forecasts = unavailable<import('../domain/contracts').Forecast[]>(NFL_FORECAST_UNAVAILABLE, now);
    const evaluations = unavailable<EvaluationSummary[]>(EVALUATION_UNAVAILABLE, now);
    nflSport = { events: eventAvailability, athletes: athleteAvailability, selections, forecasts, evaluations };
  } else if (scheduleResult.status === 'error') {
    nflSport = {
      ...emptySport(scheduleResult.message, scheduleResult.checkedAt),
      events: { status: 'error', message: scheduleResult.message, checkedAt: scheduleResult.checkedAt, retryable: scheduleResult.retryable },
    };
  } else {
    nflSport = emptySport(scheduleResult.reason, now);
  }

  const aggregateStamp = newestStatsResult?.status === 'ready' ? newestStatsResult.source : scheduleResult.status === 'ready' ? scheduleResult.source : undefined;
  if (scheduleResult.status === 'ready' && loadedStats.length > 0 && aggregateStamp) {
    nflResearch = ready(buildNflResearchData(allEvents, athletes, playerGameStats, exclusions), aggregateStamp);
  } else if (scheduleResult.status === 'error' || statsResults.some(result => result.status === 'error')) {
    const failed = scheduleResult.status === 'error' ? scheduleResult : statsResults.find(result => result.status === 'error');
    nflResearch = { status: 'error', message: failed?.message ?? 'The NFL research sources could not be loaded.', checkedAt: failed?.checkedAt ?? now, retryable: failed?.retryable ?? true };
  } else {
    const missing = [scheduleResult, currentStatsResult].filter(result => result.status === 'unavailable').map(result => result.status === 'unavailable' ? result.reason : '').join(' ');
    nflResearch = unavailable(missing || 'NFL schedule or weekly player history is unavailable.', now);
  }

  const appData: AppData = { checkedAt: now, sports: { NBA: unavailableSports.NBA, NFL: nflSport },
    quickDraw: ready(quickDrawChanceBaseline(), { provider: 'New York Lottery', dataset: 'Quick Draw game rules', sourceUrl: 'https://nylottery.ny.gov/draw-game/?game=quickdraw',
      license: 'Official public rules page; no separate data license stated', checkedAt: now, freshness: 'unknown' }) };
  const allResults: DatasetLoad<unknown>[] = [scheduleResult, ...statsResults, rosterResult, injuriesResult, quickDrawResult];
  const hasUsable = scheduleResult.status === 'ready' || statsResults.some(result => result.status === 'ready') || rosterResult.status === 'ready' || quickDrawResult.status === 'ready';
  const hasErrors = allResults.some(result => result.status === 'error');
  const hasUnavailable = allResults.some(result => result.status === 'unavailable');
  const status: ResearchSnapshot['status'] = hasErrors && !hasUsable ? 'error' : hasUsable && (hasErrors || hasUnavailable) ? 'partial'
    : hasUsable ? 'ready' : hasErrors ? 'error' : 'unavailable';
  const snapshotError = errorSummary(allResults);
  return {
    schemaVersion: 1,
    generatedAt: now,
    status,
    ...(snapshotError ? { error: snapshotError } : {}),
    sources,
    nflResearch,
    nflInjuries,
    quickDrawHistory,
    appData,
    quickDrawChanceBaseline: quickDrawChanceBaseline(),
    attribution: NFLVERSE_ATTRIBUTION,
  };
}
