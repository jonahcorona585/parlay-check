import type { EvaluationSummary, Forecast, SourceStamp } from './contracts';

export const MINIMUM_BRIER_INTERVAL_SAMPLE_SIZE = 30;

export type OutcomeProvenance =
  | { kind: 'verified_source'; source: SourceStamp }
  | { kind: 'manual'; enteredAt: string; label: string };

export interface SettledForecastObservation {
  forecast: Forecast;
  outcome: 'over' | 'under' | 'push' | 'void' | 'pending';
  marketKey: string;
  eventStartedAtUtc: string;
  /** Manual settlement is retained as a distinct record and never scores model accuracy. */
  outcomeProvenance: OutcomeProvenance;
}

function stableSnapshot(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSnapshot).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableSnapshot(record[key])}`).join(',')}}`;
  }
  if (value === undefined) return 'undefined';
  return JSON.stringify(value) ?? 'undefined';
}

function brierHoeffdingInterval(scores: Array<{ score: number }>): EvaluationSummary['interval'] {
  if (scores.length < MINIMUM_BRIER_INTERVAL_SAMPLE_SIZE) return undefined;
  const mean = scores.reduce((sum, item) => sum + item.score, 0) / scores.length;
  // For independent observations in [0, 1], Hoeffding gives a conservative finite-sample bound.
  const radius = Math.sqrt(Math.log(2 / 0.05) / (2 * scores.length));
  return {
    lower: Math.max(0, mean - radius),
    upper: Math.min(1, mean + radius),
    method: `95% two-sided Hoeffding bound for independent per-selection Brier scores in [0, 1]; omitted below ${MINIMUM_BRIER_INTERVAL_SAMPLE_SIZE} settled selections`,
  };
}

function hasVerifiedOutcomeSource(row: SettledForecastObservation, eventStartedAt: number, evaluatedAt: number): boolean {
  if (!row.outcomeProvenance || row.outcomeProvenance.kind !== 'verified_source') return false;
  const source = row.outcomeProvenance.source;
  const checkedAt = Date.parse(source.checkedAt);
  const providerUpdatedAt = source.providerUpdatedAt ? Date.parse(source.providerUpdatedAt) : Number.NaN;
  return Boolean(source.provider.trim() && source.dataset.trim() && /^https:\/\//i.test(source.sourceUrl) &&
    (source.freshness === 'fresh' || source.freshness === 'aging') && Number.isFinite(checkedAt) &&
    Number.isFinite(providerUpdatedAt) && providerUpdatedAt >= eventStartedAt && providerUpdatedAt <= checkedAt &&
    checkedAt >= eventStartedAt && checkedAt <= evaluatedAt);
}

export function evaluateForecasts(rows: SettledForecastObservation[], evaluatedAtUtc: string): EvaluationSummary[] {
  const evaluatedAt = Date.parse(evaluatedAtUtc);
  if (!Number.isFinite(evaluatedAt)) return [];
  const groups = new Map<string, SettledForecastObservation[]>();
  const firstFrozenForecast = new Map<string, SettledForecastObservation>();
  const ambiguousSelectionIds = new Set<string>();
  for (const row of rows) {
    if (row.forecast.status !== 'pending' && row.forecast.status !== 'settled') continue;
    const frozenAt = Date.parse(row.forecast.frozenAt);
    const createdAt = Date.parse(row.forecast.createdAt);
    const eventStartedAt = Date.parse(row.eventStartedAtUtc);
    if (!Number.isFinite(frozenAt) || !Number.isFinite(createdAt) || !Number.isFinite(eventStartedAt) ||
        frozenAt >= eventStartedAt || createdAt > frozenAt || !row.forecast.sourceSnapshotHash.trim() ||
        !hasVerifiedOutcomeSource(row, eventStartedAt, evaluatedAt)) continue;
    const probabilityOver = row.forecast.probabilityOver;
    const probabilityUnder = row.forecast.probabilityUnder;
    if (!Number.isFinite(probabilityOver) || !Number.isFinite(probabilityUnder) || probabilityOver! < 0 || probabilityOver! > 1 ||
        probabilityUnder! < 0 || probabilityUnder! > 1 || Math.abs(probabilityOver! + probabilityUnder! - 1) > 1e-6) continue;
    const key = row.forecast.selectionId;
    const earlier = firstFrozenForecast.get(key);
    if (!earlier || Date.parse(earlier.forecast.frozenAt) > frozenAt) {
      firstFrozenForecast.set(key, row);
      ambiguousSelectionIds.delete(key);
    } else if (Date.parse(earlier.forecast.frozenAt) === frozenAt && stableSnapshot(earlier) !== stableSnapshot(row)) {
      ambiguousSelectionIds.add(key);
    }
  }
  for (const [selectionId, row] of firstFrozenForecast) {
    if (ambiguousSelectionIds.has(selectionId)) continue;
    const group = groups.get(row.marketKey) ?? [];
    group.push(row);
    groups.set(row.marketKey, group);
  }
  return [...groups.entries()].map(([marketKey, group]) => {
    const pendingCount = group.filter(row => row.outcome === 'pending').length;
    const settled = group.filter(row => row.outcome === 'over' || row.outcome === 'under');
    const scores = settled.flatMap(row => {
      const probability = row.forecast.probabilityOver;
      if (!Number.isFinite(probability) || probability! < 0 || probability! > 1) return [];
      const observed = row.outcome === 'over' ? 1 : 0;
      return [{ probability: probability!, observed, score: (probability! - observed) ** 2 }];
    });
    const calibration = Array.from({ length: 5 }, (_, index) => {
      const lower = index / 5;
      const upper = (index + 1) / 5;
      const inBucket = scores.filter(item => item.probability >= lower && (index === 4 ? item.probability <= upper : item.probability < upper));
      return { bucket: `${Math.round(lower * 100)}–${Math.round(upper * 100)}%`, count: inBucket.length,
        predicted: inBucket.length ? inBucket.reduce((sum, item) => sum + item.probability, 0) / inBucket.length : 0,
        observed: inBucket.length ? inBucket.reduce((sum, item) => sum + item.observed, 0) / inBucket.length : 0 };
    }).filter(bucket => bucket.count > 0);
    const interval = brierHoeffdingInterval(scores);
    return {
      marketKey,
      sampleSize: scores.length,
      settledCount: scores.length,
      pendingCount,
      ...(scores.length ? {
        brierScore: scores.reduce((sum, item) => sum + item.score, 0) / scores.length,
        baselineBrierScore: 0.25,
        calibration,
        ...(interval ? { interval } : {}),
      } : {}),
      baselineLabel: scores.length
        ? '50/50 chance baseline, Brier 0.2500. Lower Brier scores are better.'
        : '50/50 chance baseline. No settled over/under sample is available.',
    };
  });
}
