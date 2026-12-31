import type { Athlete, Event, NflResearchData, PlayerGameStat, SourceStamp, StatMarket } from '../domain/contracts';
import { classifyFreshness } from '../domain/freshness';
import { easternWallTimeToUtc } from '../domain/time';
import { sourceProxyUrl } from './source-proxy';

export const NFLVERSE_DATA_URL = 'https://github.com/nflverse/nflverse-data/releases/download';
export const NFLVERSE_LICENSE = 'CC BY 4.0';
export const NFLVERSE_ATTRIBUTION = 'Data from nflverse and its upstream sources. See https://nflverse.com/data.html.';

export interface CsvRow { [column: string]: string }
export interface DatasetRows {
  rows: CsvRow[];
  source: SourceStamp;
  freshnessAgeSeconds?: number;
}
export type DatasetLoad<T> =
  | { status: 'ready'; data: T; source: SourceStamp; ageSeconds?: number }
  | { status: 'unavailable'; reason: string; checkedAt: string }
  | { status: 'error'; message: string; checkedAt: string; retryable: boolean };

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
class DataContractError extends Error {}

function sourceRequestCredentials(url: string): RequestCredentials {
  if (typeof location === 'undefined') return 'omit';
  try { return new URL(url, location.href).origin === location.origin ? 'same-origin' : 'omit'; }
  catch { return 'omit'; }
}
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_BYTES = 64 * 1024 * 1024;
const CACHE_MAX_ENTRIES = 24;
interface CacheEntry { body: string; lastModified?: string; checkedAt: string; expiresAt: number; sizeBytes: number; touchedAt: number }
const responseCache = new Map<string, CacheEntry>();

function cacheBytes(): number { return [...responseCache.values()].reduce((sum, entry) => sum + entry.sizeBytes, 0); }
function trimResponseCache(nowMs: number): void {
  for (const [key, entry] of responseCache) if (entry.expiresAt <= nowMs) responseCache.delete(key);
  while (responseCache.size > CACHE_MAX_ENTRIES || cacheBytes() > CACHE_MAX_BYTES) {
    const oldest = [...responseCache.entries()].sort((a, b) => a[1].touchedAt - b[1].touchedAt)[0];
    if (!oldest) break;
    responseCache.delete(oldest[0]);
  }
}

export function clearNflverseResponseCache(): void { responseCache.clear(); }
export function nflverseResponseCacheStats(): { entries: number; bytes: number; ttlMs: number; maxBytes: number } {
  trimResponseCache(Date.now());
  return { entries: responseCache.size, bytes: cacheBytes(), ttlMs: CACHE_TTL_MS, maxBytes: CACHE_MAX_BYTES };
}

export function parseCsv(text: string): CsvRow[] {
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); matrix.push(row); row = []; field = ''; }
    else field += char;
  }
  if (quoted) throw new DataContractError('CSV ended inside a quoted field.');
  if (field.length || row.length) { row.push(field.replace(/\r$/, '')); matrix.push(row); }
  const headers = matrix.shift()?.map(header => header.trim()) ?? [];
  if (!headers.length || headers.some(header => !header)) throw new DataContractError('CSV header is missing or malformed.');
  if (new Set(headers).size !== headers.length) throw new DataContractError('CSV header contains duplicate columns.');
  return matrix.filter(values => values.some(value => value !== '')).map(values => {
    const result: CsvRow = {};
    headers.forEach((header, index) => { result[header] = values[index] ?? ''; });
    return result;
  });
}

/** CSV parsing yields to the browser between chunks so multi-season downloads don't block the UI. */
export async function parseCsvAsync(text: string, yieldEveryChars = 1_000_000): Promise<CsvRow[]> {
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const chunkSize = Math.max(100_000, yieldEveryChars);
  let nextYieldAt = chunkSize;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); matrix.push(row); row = []; field = ''; }
    else field += char;
    if (index >= nextYieldAt) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      nextYieldAt += chunkSize;
    }
  }
  if (quoted) throw new DataContractError('CSV ended inside a quoted field.');
  if (field.length || row.length) { row.push(field.replace(/\r$/, '')); matrix.push(row); }
  const headers = matrix.shift()?.map(header => header.trim()) ?? [];
  if (!headers.length || headers.some(header => !header)) throw new DataContractError('CSV header is missing or malformed.');
  if (new Set(headers).size !== headers.length) throw new DataContractError('CSV header contains duplicate columns.');
  return matrix.filter(values => values.some(value => value !== '')).map(values => {
    const result: CsvRow = {};
    headers.forEach((header, index) => { result[header] = values[index] ?? ''; });
    return result;
  });
}

export function parseTimestampManifest(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const candidates: string[] = [];
  try {
    const parsed: unknown = JSON.parse(text);
    const collect = (value: unknown) => {
      if (typeof value === 'string') candidates.push(value);
      else if (value && typeof value === 'object') Object.values(value).forEach(collect);
    };
    collect(parsed);
  } catch { candidates.push(text.trim()); }
  for (const candidate of candidates) {
    const eastern = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:\s+)?(?:EST|EDT)$/i.exec(candidate.trim());
    if (eastern) {
      const converted = easternWallTimeToUtc(eastern[1], eastern[2]);
      if (converted) return converted;
    }
    const iso = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g.exec(candidate)?.[0];
    if (!iso) continue;
    const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T');
    const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized) ? normalized : `${normalized}Z`;
    const timestamp = Date.parse(withZone);
    if (Number.isFinite(timestamp)) return new Date(timestamp).toISOString();
  }
  return undefined;
}

export async function fetchCachedText(url: string, fetcher: FetchLike = fetch): Promise<{ response: Response; body: string; checkedAt: string }> {
  const nowMs = Date.now();
  trimResponseCache(nowMs);
  const cached = responseCache.get(url);
  if (cached && cached.expiresAt > nowMs) {
    cached.touchedAt = nowMs;
    const headers = cached.lastModified ? { 'last-modified': cached.lastModified } : undefined;
    return { response: new Response(cached.body, { status: 200, headers }), body: cached.body, checkedAt: cached.checkedAt };
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetcher(url, { cache: 'no-store', credentials: sourceRequestCredentials(url), signal: controller.signal });
      if ((response.status === 429 || response.status >= 500) && attempt === 0) {
        await response.text().catch(() => '');
        await new Promise(resolve => setTimeout(resolve, 100));
        continue;
      }
      if (!response.ok) return { response, body: '', checkedAt: new Date(Date.now()).toISOString() };
      const body = await response.text();
      const networkCheckedAt = new Date(Date.now()).toISOString();
      const sizeBytes = new TextEncoder().encode(body).byteLength;
      if (sizeBytes <= CACHE_MAX_BYTES) {
        responseCache.set(url, { body, lastModified: response.headers.get('last-modified') ?? undefined, checkedAt: networkCheckedAt,
          expiresAt: Date.now() + CACHE_TTL_MS, sizeBytes, touchedAt: Date.now() });
        trimResponseCache(Date.now());
      }
      return { response, body, checkedAt: networkCheckedAt };
    } catch (error) {
      lastError = error;
      if (attempt === 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 100));
    } finally { clearTimeout(timer); }
  }
  throw lastError instanceof Error ? lastError : new Error('Remote request failed after one retry.');
}

export async function loadCsvDataset(dataset: string, dataUrl: string, checkedAt: string, maxAgeSeconds: number, fetcher: FetchLike = fetch, releaseTag = dataset, proxySourceId?: string): Promise<DatasetLoad<DatasetRows>> {
  try {
    const dataRequestUrl = proxySourceId ? sourceProxyUrl(proxySourceId) : dataUrl;
    const timestampUrl = (extension: 'json' | 'txt') => proxySourceId
      ? sourceProxyUrl(`nflverse:manifest:${releaseTag}:timestamp.${extension}`)
      : `${new URL(dataUrl).origin}/nflverse/nflverse-data/releases/download/${releaseTag}/timestamp.${extension}`;
    const [dataResult, jsonTimestamp, textTimestamp] = await Promise.all([
      fetchCachedText(dataRequestUrl, fetcher),
      fetchCachedText(timestampUrl('json'), fetcher).catch(() => undefined),
      fetchCachedText(timestampUrl('txt'), fetcher).catch(() => undefined),
    ]);
    if (dataResult.response.status === 404) return { status: 'unavailable', reason: `The ${dataset} release artifact is not published.`, checkedAt: dataResult.checkedAt };
    if (!dataResult.response.ok) return { status: 'error', message: `${dataset} returned HTTP ${dataResult.response.status}.`, checkedAt: dataResult.checkedAt, retryable: dataResult.response.status >= 500 || dataResult.response.status === 429 };
    const rows = await parseCsvAsync(dataResult.body);
    if (!rows.length) return { status: 'unavailable', reason: `The ${dataset} release artifact contains no rows.`, checkedAt: dataResult.checkedAt };
    const manifestText = jsonTimestamp?.response.ok ? jsonTimestamp.body : textTimestamp?.response.ok ? textTimestamp.body : undefined;
    const providerUpdatedAt = parseTimestampManifest(manifestText) ??
      (dataResult.response.headers.get('last-modified') ? new Date(dataResult.response.headers.get('last-modified')!).toISOString() : undefined);
    const sourceCheckedAt = [dataResult.checkedAt, jsonTimestamp?.checkedAt, textTimestamp?.checkedAt]
      .filter((value): value is string => Boolean(value)).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? checkedAt;
    const freshness = classifyFreshness(providerUpdatedAt, sourceCheckedAt, maxAgeSeconds);
    return {
      status: 'ready',
      data: { rows, source: { provider: 'nflverse', dataset, sourceUrl: dataUrl, license: NFLVERSE_LICENSE, providerUpdatedAt,
        checkedAt: sourceCheckedAt, freshness: freshness.freshness, ...(providerUpdatedAt ? { revision: providerUpdatedAt } : {}) }, freshnessAgeSeconds: freshness.ageSeconds },
      source: { provider: 'nflverse', dataset, sourceUrl: dataUrl, license: NFLVERSE_LICENSE, providerUpdatedAt,
        checkedAt: sourceCheckedAt, freshness: freshness.freshness, ...(providerUpdatedAt ? { revision: providerUpdatedAt } : {}) },
      ageSeconds: freshness.ageSeconds,
    };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : `Unable to fetch ${dataset}.`, checkedAt: new Date(Date.now()).toISOString(), retryable: !(error instanceof DataContractError) };
  }
}

function nonempty(row: CsvRow, ...keys: string[]): string | undefined {
  for (const key of keys) if (row[key]?.trim()) return row[key].trim();
  return undefined;
}
function numberValue(row: CsvRow, ...keys: string[]): number | undefined {
  const raw = nonempty(row, ...keys);
  if (!raw || /^(NA|N\/A|null)$/i.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

export function normalizeScheduleRows(rows: CsvRow[], season: number, source: SourceStamp, now: string): { events: Event[]; excluded: Array<{ reason: string; count: number }> } {
  const excluded = new Map<string, number>();
  const note = (reason: string) => excluded.set(reason, (excluded.get(reason) ?? 0) + 1);
  const seen = new Set<string>();
  const events: Event[] = [];
  for (const row of rows) {
    if (numberValue(row, 'season') !== season) continue;
    const id = nonempty(row, 'game_id');
    const homeTeamId = nonempty(row, 'home_team');
    const awayTeamId = nonempty(row, 'away_team');
    const date = nonempty(row, 'gameday');
    const time = nonempty(row, 'gametime');
    if (!id || !homeTeamId || !awayTeamId || homeTeamId === awayTeamId || !date || !time || seen.has(id)) { note('invalid_or_duplicate_schedule_row'); continue; }
    const startsAtUtc = easternWallTimeToUtc(date, time);
    if (!startsAtUtc) { note('invalid_or_ambiguous_kickoff_time'); continue; }
    const homeScore = numberValue(row, 'home_score');
    const awayScore = numberValue(row, 'away_score');
    const hasBothScores = homeScore !== undefined && awayScore !== undefined;
    const start = Date.parse(startsAtUtc);
    const status: Event['status'] = hasBothScores ? 'final' : start > Date.parse(now) ? 'scheduled' : 'unknown';
    seen.add(id);
    events.push({ id, sport: 'NFL', homeTeamId, awayTeamId, startsAtUtc, status, source });
  }
  return { events: events.sort((a, b) => Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc)), excluded: [...excluded].map(([reason, count]) => ({ reason, count })) };
}

export function normalizePlayerStatsRows(rows: CsvRow[], season: number, events: Event[], source: SourceStamp): { playerGameStats: PlayerGameStat[]; excluded: Array<{ reason: string; count: number }> } {
  const eventById = new Map(events.map(event => [event.id, event]));
  const excluded = new Map<string, number>();
  const note = (reason: string) => excluded.set(reason, (excluded.get(reason) ?? 0) + 1);
  const seen = new Set<string>();
  const playerGameStats: PlayerGameStat[] = [];
  const mappings: Array<[StatMarket, string[]]> = [
    ['passing_yards', ['passing_yards']], ['rushing_yards', ['rushing_yards']],
    ['receiving_yards', ['receiving_yards']], ['receptions', ['receptions']],
    ['interceptions', ['passing_interceptions']], ['rush_attempts', ['carries']],
  ];
  for (const row of rows) {
    if (numberValue(row, 'season') !== season) continue;
    const eventId = nonempty(row, 'game_id');
    const playerId = nonempty(row, 'player_id', 'gsis_id');
    const event = eventId ? eventById.get(eventId) : undefined;
    if (!event || !playerId || !eventId) { note('unmatched_event_or_player_id'); continue; }
    if (event.status !== 'final') { note('nonfinal_event'); continue; }
    const unique = `${eventId}:${playerId}`;
    if (seen.has(unique)) { note('duplicate_player_game'); continue; }
    const teamId = nonempty(row, 'recent_team', 'team');
    const opponentTeamId = nonempty(row, 'opponent_team');
    if (!teamId || (teamId !== event.homeTeamId && teamId !== event.awayTeamId)) { note('team_mismatch'); continue; }
    const expectedOpponent = teamId === event.homeTeamId ? event.awayTeamId : event.homeTeamId;
    if (opponentTeamId && opponentTeamId !== expectedOpponent) { note('opponent_mismatch'); continue; }
    const stats: PlayerGameStat['stats'] = {};
    for (const [market, columns] of mappings) {
      const value = numberValue(row, ...columns);
      if (value === undefined) continue;
      if (value < 0) { note('negative_stat_value'); continue; }
      stats[market] = value;
    }
    if (!Object.keys(stats).length) { note('no_supported_stats'); continue; }
    seen.add(unique);
    playerGameStats.push({ id: `${eventId}:${playerId}`, eventId, playerId, playedAtUtc: event.startsAtUtc,
      teamId, ...(opponentTeamId ? { opponentTeamId } : {}), stats, source });
  }
  return { playerGameStats: playerGameStats.sort((a, b) => Date.parse(a.playedAtUtc) - Date.parse(b.playedAtUtc)),
    excluded: [...excluded].map(([reason, count]) => ({ reason, count })) };
}

export function normalizeWeeklyRosterRows(rows: CsvRow[], scheduleRows: CsvRow[], season: number, events: Event[], source: SourceStamp): { athletes: Athlete[]; excluded: Array<{ reason: string; count: number }> } {
  const futureEvents = events.filter(event => event.status === 'scheduled' && Number.isFinite(Date.parse(event.startsAtUtc)))
    .sort((a, b) => Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc));
  const nextEventByTeam = new Map<string, Event>();
  for (const event of futureEvents) {
    if (!nextEventByTeam.has(event.homeTeamId)) nextEventByTeam.set(event.homeTeamId, event);
    if (!nextEventByTeam.has(event.awayTeamId)) nextEventByTeam.set(event.awayTeamId, event);
  }
  const scheduleById = new Map(scheduleRows.map(row => [nonempty(row, 'game_id'), row]));
  const relevant = new Map<string, { row: CsvRow; sourceEvent: Event }>();
  const conflicted = new Set<string>();
  const excluded = new Map<string, number>();
  const note = (reason: string) => excluded.set(reason, (excluded.get(reason) ?? 0) + 1);
  for (const row of rows) {
    if (numberValue(row, 'season') !== season) continue;
    const week = numberValue(row, 'week');
    const team = nonempty(row, 'team');
    const playerId = nonempty(row, 'gsis_id', 'player_id');
    if (!week || !team || !playerId) continue;
    // Keep the nearest upcoming team roster only, matched to the exact event week and game type.
    const match = nextEventByTeam.get(team);
    const scheduleRow = match ? scheduleById.get(match.id) : undefined;
    const rosterGameType = nonempty(row, 'game_type');
    const scheduleGameType = scheduleRow ? nonempty(scheduleRow, 'game_type') : undefined;
    const exactEventMatch = Boolean(match && scheduleRow && numberValue(scheduleRow, 'week') === week && rosterGameType &&
      scheduleGameType && rosterGameType.toUpperCase() === scheduleGameType.toUpperCase());
    if (!exactEventMatch) continue;
    const statusCode = nonempty(row, 'status');
    if (!statusCode) { note('roster_status_missing'); continue; }
    const normalizedStatus = statusCode.toUpperCase();
    if (!['ACT', 'INA'].includes(normalizedStatus)) continue;
    const key = `${playerId}:${team}`;
    if (conflicted.has(key)) continue;
    const existing = relevant.get(key);
    if (existing && existing.row.status !== row.status) { note('conflicting_roster_status'); relevant.delete(key); conflicted.add(key); continue; }
    relevant.set(key, { row, sourceEvent: match! });
  }
  const athletes: Athlete[] = [...relevant.entries()].map(([key, item]) => {
    const row = item.row;
    const status = (nonempty(row, 'status') ?? '').toUpperCase();
    return { id: key.split(':')[0], displayName: nonempty(row, 'full_name', 'player_name', 'football_name') ?? 'Name unavailable',
      teamId: nonempty(row, 'team'), position: nonempty(row, 'position'),
      // ACT is active on a team roster, not confirmation that the player will participate in the game.
      participation: status === 'INA' ? 'inactive' : 'unknown', participationAsOf: source.providerUpdatedAt, source };
  });
  return { athletes: athletes.sort((a, b) => a.displayName.localeCompare(b.displayName)),
    excluded: [...excluded].map(([reason, count]) => ({ reason, count })) };
}

export interface InjuryObservation {
  playerId: string;
  teamId: string;
  week: number;
  reportStatus?: string;
  practiceStatus?: string;
  dateModified?: string;
}

export function normalizeInjuryRows(rows: CsvRow[], season: number): { injuries: InjuryObservation[]; excluded: Array<{ reason: string; count: number }> } {
  const excluded = new Map<string, number>();
  const note = (reason: string) => excluded.set(reason, (excluded.get(reason) ?? 0) + 1);
  const latest = new Map<string, InjuryObservation>();
  for (const row of rows) {
    if (numberValue(row, 'season') !== season) continue;
    const playerId = nonempty(row, 'gsis_id', 'player_id');
    const teamId = nonempty(row, 'team');
    const week = numberValue(row, 'week');
    const dateModified = nonempty(row, 'date_modified');
    if (!playerId || !teamId || !week || (dateModified && !Number.isFinite(Date.parse(dateModified)))) { note('invalid_injury_observation'); continue; }
    const observation: InjuryObservation = { playerId, teamId, week, reportStatus: nonempty(row, 'report_status'),
      practiceStatus: nonempty(row, 'practice_status'), ...(dateModified ? { dateModified: new Date(dateModified).toISOString() } : {}) };
    if (!dateModified) { latest.set(`${playerId}:${teamId}:${week}:${latest.size}`, observation); note('row_timestamp_unavailable'); continue; }
    const key = `${playerId}:${teamId}:${week}`;
    const existing = latest.get(key);
    if (!existing || Date.parse(existing.dateModified!) < Date.parse(observation.dateModified!)) latest.set(key, observation);
  }
  return { injuries: [...latest.values()], excluded: [...excluded].map(([reason, count]) => ({ reason, count })) };
}

export function buildNflResearchData(events: Event[], athletes: Athlete[], playerGameStats: PlayerGameStat[], exclusions: Array<{ reason: string; count: number }> = []): NflResearchData {
  return { events, athletes, playerGameStats, excludedRows: exclusions };
}
