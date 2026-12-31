import type { Athlete, Event, Forecast, PlayerGameStat, Selection, SourceStamp } from './contracts';

export const FORECAST_MODEL_VERSION = 'nfl-empirical-rate-v1';
export const MINIMUM_HISTORY_GAMES = 8;
const SUPPORTED_NFL_MARKETS = new Set(['passing_yards', 'rushing_yards', 'receiving_yards', 'receptions']);

export interface ForecastGateContext {
  now: string;
  eventAsOfMaxAgeSeconds: number;
  athleteAsOfMaxAgeSeconds: number;
  injuryAsOfMaxAgeSeconds: number;
  quoteMaxAgeSeconds: number;
  sourceSnapshotHash: string;
  /** A source-backed, exact-event assessment. Missing or adverse status withholds the forecast. */
  injuryAssessment?: {
    eventId: string;
    playerId: string;
    teamId: string;
    status: 'clear' | 'questionable' | 'out' | 'unknown';
    asOf: string;
    source: SourceStamp;
  };
}

export type ForecastResult = { status: 'ready'; forecast: Forecast } | { status: 'withheld'; reason: string };

function wilsonInterval(successes: number, trials: number, z = 1.96): { lower: number; upper: number } {
  if (trials === 0) return { lower: 0, upper: 1 };
  const p = successes / trials;
  const z2 = z * z;
  const denominator = 1 + z2 / trials;
  const center = (p + z2 / (2 * trials)) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * trials)) / trials) / denominator;
  return { lower: Math.max(0, center - margin), upper: Math.min(1, center + margin) };
}

function sourceStampIsFresh(source: SourceStamp, now: number, maxAgeSeconds?: number): boolean {
  const checkedAt = Date.parse(source.checkedAt);
  const updatedAt = source.providerUpdatedAt ? Date.parse(source.providerUpdatedAt) : Number.NaN;
  return Boolean(source.provider.trim() && source.sourceUrl.trim() && source.dataset.trim() &&
    source.freshness === 'fresh' && Number.isFinite(checkedAt) && Number.isFinite(updatedAt) &&
    checkedAt <= now && updatedAt <= checkedAt && updatedAt <= now &&
    (maxAgeSeconds === undefined || (Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0 && (checkedAt - updatedAt) / 1000 <= maxAgeSeconds)));
}

export function forecastSelection(selection: Selection, event: Event, athlete: Athlete, history: PlayerGameStat[], context: ForecastGateContext): ForecastResult {
  const now = Date.parse(context.now);
  const kickoff = Date.parse(event.startsAtUtc);
  if (!Number.isFinite(now) || !Number.isFinite(kickoff) || kickoff <= now) return { status: 'withheld', reason: 'The event is not a future event with a valid kickoff.' };
  if (!sourceStampIsFresh(event.source, now, context.eventAsOfMaxAgeSeconds)) return { status: 'withheld', reason: 'The event source is missing, stale, or checked after the forecast freeze.' };
  const capturedAt = Date.parse(selection.capturedAt);
  if (!Number.isFinite(capturedAt) || capturedAt > now || capturedAt >= kickoff) return { status: 'withheld', reason: 'The exact line was not captured before the forecast freeze and event start.' };
  if (event.status !== 'scheduled' || selection.status !== 'open') return { status: 'withheld', reason: 'The event or selection is not open for forecasting.' };
  if (selection.eventId !== event.id || selection.playerId !== athlete.id || selection.sport !== event.sport || selection.sport !== 'NFL') {
    return { status: 'withheld', reason: 'The player, sport, and event identities do not match.' };
  }
  if (athlete.teamId !== event.homeTeamId && athlete.teamId !== event.awayTeamId) return { status: 'withheld', reason: 'The athlete is not listed on either team in this event.' };
  if (athlete.participation !== 'active' || !athlete.participationAsOf) return { status: 'withheld', reason: 'Current event participation is not explicitly confirmed.' };
  const athleteAge = now - Date.parse(athlete.participationAsOf);
  if (!Number.isFinite(athleteAge) || athleteAge < 0 || athleteAge / 1000 > context.athleteAsOfMaxAgeSeconds ||
      Date.parse(athlete.participationAsOf) > kickoff || !sourceStampIsFresh(athlete.source, now, context.athleteAsOfMaxAgeSeconds) ||
      Date.parse(athlete.participationAsOf) > Date.parse(athlete.source.checkedAt)) {
    return { status: 'withheld', reason: 'Participation evidence is stale, inconsistent, or has an invalid timestamp.' };
  }
  const injury = context.injuryAssessment;
  if (!injury || injury.eventId !== event.id || injury.playerId !== athlete.id || injury.teamId !== athlete.teamId || injury.status !== 'clear') {
    return { status: 'withheld', reason: 'A fresh, event-linked injury clearance is required.' };
  }
  const injuryAt = Date.parse(injury.asOf);
  if (!Number.isFinite(injuryAt) || injuryAt > now || injuryAt > kickoff || (now - injuryAt) / 1000 > context.injuryAsOfMaxAgeSeconds ||
      !sourceStampIsFresh(injury.source, now, context.injuryAsOfMaxAgeSeconds) || injuryAt > Date.parse(injury.source.checkedAt)) {
    return { status: 'withheld', reason: 'Injury clearance is stale or has an inconsistent source timestamp.' };
  }
  if (!SUPPORTED_NFL_MARKETS.has(selection.market)) return { status: 'withheld', reason: 'This market has no validated stat mapping in the baseline model.' };
  if (!Number.isFinite(selection.line) || selection.line < 0 || selection.origin === 'model_estimate' || selection.origin === 'unknown') {
    return { status: 'withheld', reason: 'An exact user-entered or provider-verified line is required.' };
  }
  if (!selection.sourceLabel.trim()) return { status: 'withheld', reason: 'Line provenance is missing.' };
  if (selection.origin === 'verified_quote') {
    const providerAt = selection.providerUpdatedAt ? Date.parse(selection.providerUpdatedAt) : Number.NaN;
    if (!selection.provider?.trim() || !Number.isFinite(providerAt) || !Number.isFinite(context.quoteMaxAgeSeconds) || context.quoteMaxAgeSeconds <= 0 ||
        providerAt > capturedAt || now - providerAt > context.quoteMaxAgeSeconds * 1000) {
      return { status: 'withheld', reason: 'The verified quote lacks a valid provider or a fresh, pre-capture provider timestamp.' };
    }
  }
  if (Number.isInteger(selection.line)) return { status: 'withheld', reason: 'This discrete stat can push on a whole-number line, and the baseline model does not estimate push probability.' };
  if (selection.period !== 'game') return { status: 'withheld', reason: 'Only full-game markets are supported.' };
  if (!context.sourceSnapshotHash.trim()) return { status: 'withheld', reason: 'A frozen source snapshot identifier is required.' };

  const orderedHistory = history
    .filter(row => row.playerId === athlete.id && row.eventId !== event.id && Date.parse(row.playedAtUtc) < now &&
      Date.parse(row.playedAtUtc) < kickoff && Number.isFinite(row.stats[selection.market]) && Number(row.stats[selection.market]) >= 0 &&
      (!athlete.teamId || row.teamId === athlete.teamId) && sourceStampIsFresh(row.source, now))
    .sort((a, b) => Date.parse(b.playedAtUtc) - Date.parse(a.playedAtUtc))
  const seenEvents = new Set<string>();
  const usableHistory = orderedHistory.filter(row => {
    if (!row.eventId || seenEvents.has(row.eventId)) return false;
    seenEvents.add(row.eventId);
    return true;
  }).slice(0, 20);
  if (usableHistory.length < MINIMUM_HISTORY_GAMES) return { status: 'withheld', reason: `At least ${MINIMUM_HISTORY_GAMES} valid prior games are required.` };

  const over = usableHistory.filter(row => Number(row.stats[selection.market]) > selection.line).length;
  const under = usableHistory.filter(row => Number(row.stats[selection.market]) < selection.line).length;
  const settled = over + under;
  if (settled < MINIMUM_HISTORY_GAMES) return { status: 'withheld', reason: 'Too many historical observations push on this exact line.' };
  // A symmetric Beta(1,1) prior avoids 0% and 100% from small samples.
  const probabilityOver = (over + 1) / (settled + 2);
  const interval = wilsonInterval(over, settled);
  const probabilityUnder = 1 - probabilityOver;
  const forecast: Forecast = {
    id: `forecast:${selection.id}:${FORECAST_MODEL_VERSION}`,
    selectionId: selection.id,
    probabilityOver,
    probabilityUnder,
    createdAt: context.now,
    frozenAt: context.now,
    modelVersion: FORECAST_MODEL_VERSION,
    sourceSnapshotHash: context.sourceSnapshotHash,
    sampleSize: settled,
    uncertainty: { ...interval, method: 'Wilson 95% interval on unweighted prior-game over rate; pushes excluded' },
    assumptions: ['Prior games are exchangeable with the upcoming game.', 'A symmetric Beta(1,1) prior is used.', 'The non-integer line makes pushes impossible for these integer-valued stats.', 'No opponent, weather, role, injury, or game-script adjustment is applied.'],
    exclusions: ['No quote or market-implied probability is available.', 'No dependence adjustment is available for parlays.'],
    status: 'pending',
  };
  return { status: 'ready', forecast };
}

export function withholdParlayProbability(legCount: number): { status: 'withheld'; reason: string } {
  if (legCount <= 1) return { status: 'withheld', reason: 'Use the single-leg forecast for a one-leg entry.' };
  return { status: 'withheld', reason: 'Joint probability is withheld because no validated dependence model covers these legs.' };
}
