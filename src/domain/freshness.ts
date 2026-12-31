import type { Freshness } from './contracts';

export interface FreshnessResult {
  freshness: Freshness;
  ageSeconds?: number;
}

export function classifyFreshness(providerUpdatedAt: string | undefined, checkedAt: string, maxAgeSeconds: number): FreshnessResult {
  const updated = providerUpdatedAt ? Date.parse(providerUpdatedAt) : Number.NaN;
  const checked = Date.parse(checkedAt);
  if (!Number.isFinite(updated) || !Number.isFinite(checked) || !Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0 || updated > checked) {
    return { freshness: 'unknown' };
  }
  const ageSeconds = Math.floor((checked - updated) / 1000);
  if (ageSeconds <= maxAgeSeconds) return { freshness: 'fresh', ageSeconds };
  if (ageSeconds <= maxAgeSeconds * 2) return { freshness: 'aging', ageSeconds };
  return { freshness: 'stale', ageSeconds };
}
