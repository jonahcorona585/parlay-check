export const SOURCE_PROXY_PATH = '/api/source-proxy';
const NFLVERSE_RELEASE_ROOT = 'https://github.com/nflverse/nflverse-data/releases/download';
const NFLVERSE_TAGS = new Set(['schedules', 'stats_player', 'weekly_rosters', 'injuries']);
const ALLOWED_REDIRECT_HOST = 'release-assets.githubusercontent.com';

export function resolveAllowlistedSource(sourceId, currentYear = new Date().getUTCFullYear()) {
  if (sourceId.length > 128) return undefined;
  const parts = sourceId.split(':');
  if (parts[0] !== 'nflverse') return undefined;
  if (parts[1] === 'manifest' && parts.length === 4) {
    const [, , tag, filename] = parts;
    if (!NFLVERSE_TAGS.has(tag) || !['timestamp.json', 'timestamp.txt'].includes(filename)) return undefined;
    return `${NFLVERSE_RELEASE_ROOT}/${tag}/${filename}`;
  }
  if (parts[1] !== 'asset' || parts.length !== 4) return undefined;
  const [, , tag, filename] = parts;
  if (tag === 'schedules' && filename === 'games.csv') return `${NFLVERSE_RELEASE_ROOT}/schedules/games.csv.gz`;
  const stats = /^stats_player_week_(\d{4})\.csv$/.exec(filename);
  if (tag === 'stats_player' && stats) {
    const year = Number(stats[1]);
    return year >= currentYear - 5 && year <= currentYear ? `${NFLVERSE_RELEASE_ROOT}/stats_player/${filename}.gz` : undefined;
  }
  const roster = /^roster_weekly_(\d{4})\.csv$/.exec(filename);
  if (tag === 'weekly_rosters' && roster) {
    const year = Number(roster[1]);
    return year >= currentYear - 1 && year <= currentYear ? `${NFLVERSE_RELEASE_ROOT}/weekly_rosters/${filename}.gz` : undefined;
  }
  const injury = /^injuries_(\d{4})\.csv$/.exec(filename);
  if (tag === 'injuries' && injury) {
    const year = Number(injury[1]);
    return year >= currentYear - 1 && year <= currentYear ? `${NFLVERSE_RELEASE_ROOT}/injuries/${filename}.gz` : undefined;
  }
  return undefined;
}

export function sourceProxyUrl(sourceId) {
  return `${SOURCE_PROXY_PATH}?source=${encodeURIComponent(sourceId)}`;
}

export async function fetchAllowlistedSource(sourceId, fetcher = fetch, timeoutMs = 25_000) {
  const upstreamUrl = resolveAllowlistedSource(sourceId);
  if (!upstreamUrl) return { status: 400, contentType: 'text/plain; charset=utf-8', body: 'Source is not allowlisted.' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = new URL(upstreamUrl);
    let upstream;
    for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
      upstream = await fetcher(currentUrl, { method: 'GET', credentials: 'omit', redirect: 'manual', signal: controller.signal });
      const location = upstream.status >= 300 && upstream.status < 400 ? upstream.headers.get('location') : null;
      if (!location) break;
      if (redirectCount === 3) return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream redirect limit exceeded.' };
      let destination;
      try { destination = new URL(location, currentUrl); }
      catch { return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream redirect was invalid.' }; }
      const safeHttpsUrl = destination.protocol === 'https:' && !destination.username && !destination.password &&
        (!destination.port || destination.port === '443');
      if (!safeHttpsUrl || destination.hostname !== ALLOWED_REDIRECT_HOST) {
        return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream redirect host is not allowlisted.' };
      }
      currentUrl = destination;
    }
    if (!upstream) return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream source request failed.' };
    const isCsvAsset = sourceId.startsWith('nflverse:asset:') && sourceId.endsWith('.csv');
    const body = !upstream.ok ? '' : isCsvAsset
      ? new Uint8Array(await upstream.arrayBuffer())
      : await upstream.text();
    const contentType = sourceId.endsWith('.json') ? 'application/json; charset=utf-8'
      : sourceId.endsWith('.txt') ? 'text/plain; charset=utf-8'
      : 'text/csv; charset=utf-8';
    return { status: upstream.status, contentType, body,
      ...(upstream.ok && isCsvAsset ? { contentEncoding: 'gzip' } : {}) };
  } catch {
    return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream source request failed.' };
  } finally { clearTimeout(timer); }
}
