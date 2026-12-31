export const SOURCE_PROXY_PATH = '/api/source-proxy';
const NFLVERSE_RELEASE_ROOT = 'https://github.com/nflverse/nflverse-data/releases/download';
const NFLVERSE_TAGS = new Set(['schedules', 'stats_player', 'weekly_rosters', 'injuries']);

export interface ProxyResponse {
  status: number;
  contentType: string;
  body: string;
}

/** An opaque source ID is mapped to a hard-coded provider host and a strict asset pattern. */
export function resolveAllowlistedSource(sourceId: string, currentYear = new Date().getUTCFullYear()): string | undefined {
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
  if (tag === 'schedules' && filename === 'games.csv') return `${NFLVERSE_RELEASE_ROOT}/schedules/games.csv`;
  const stats = /^stats_player_week_(\d{4})\.csv$/.exec(filename);
  if (tag === 'stats_player' && stats) {
    const year = Number(stats[1]);
    return year >= currentYear - 5 && year <= currentYear ? `${NFLVERSE_RELEASE_ROOT}/stats_player/${filename}` : undefined;
  }
  const roster = /^roster_weekly_(\d{4})\.csv$/.exec(filename);
  if (tag === 'weekly_rosters' && roster) {
    const year = Number(roster[1]);
    return year >= currentYear - 1 && year <= currentYear ? `${NFLVERSE_RELEASE_ROOT}/weekly_rosters/${filename}` : undefined;
  }
  const injury = /^injuries_(\d{4})\.csv$/.exec(filename);
  if (tag === 'injuries' && injury) {
    const year = Number(injury[1]);
    return year >= currentYear - 1 && year <= currentYear ? `${NFLVERSE_RELEASE_ROOT}/injuries/${filename}` : undefined;
  }
  return undefined;
}

export function sourceProxyUrl(sourceId: string): string {
  return `${SOURCE_PROXY_PATH}?source=${encodeURIComponent(sourceId)}`;
}

export async function fetchAllowlistedSource(sourceId: string, fetcher: typeof fetch = fetch, timeoutMs = 25_000): Promise<ProxyResponse> {
  const upstreamUrl = resolveAllowlistedSource(sourceId);
  if (!upstreamUrl) return { status: 400, contentType: 'text/plain; charset=utf-8', body: 'Source is not allowlisted.' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = new URL(upstreamUrl);
    let upstream: Response | undefined;
    for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
      upstream = await fetcher(currentUrl, { method: 'GET', credentials: 'omit', redirect: 'manual', signal: controller.signal });
      const location = upstream.status >= 300 && upstream.status < 400 ? upstream.headers.get('location') : null;
      if (!location) break;
      if (redirectCount === 3) return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream redirect limit exceeded.' };
      let destination: URL;
      try { destination = new URL(location, currentUrl); }
      catch { return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream redirect was invalid.' }; }
      const allowedAssetHost = destination.hostname === 'release-assets.githubusercontent.com';
      const safeHttpsUrl = destination.protocol === 'https:' && !destination.username && !destination.password &&
        (!destination.port || destination.port === '443');
      if (!safeHttpsUrl || !allowedAssetHost) {
        return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream redirect host is not allowlisted.' };
      }
      currentUrl = destination;
    }
    if (!upstream) return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream source request failed.' };
    const body = upstream.ok ? await upstream.text() : '';
    const contentType = sourceId.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8';
    return { status: upstream.status, contentType, body };
  } catch {
    return { status: 502, contentType: 'text/plain; charset=utf-8', body: 'Upstream source request failed.' };
  } finally { clearTimeout(timer); }
}
