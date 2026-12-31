import { describe, expect, it, vi } from 'vitest';
import { clearNflverseResponseCache, fetchCachedText } from '../../src/adapters/nflverse';
import { fetchAllowlistedSource, resolveAllowlistedSource, sourceProxyUrl } from '../../src/adapters/source-proxy';

const gzipFixture = Uint8Array.from([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);

describe('allowlisted NFL data proxy', () => {
  it('maps only approved nflverse assets to the GitHub release host', () => {
    expect(resolveAllowlistedSource('nflverse:asset:schedules:games.csv', 2026)).toBe('https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv.gz');
    expect(resolveAllowlistedSource('nflverse:asset:stats_player:stats_player_week_2022.csv', 2026)).toContain('/stats_player/stats_player_week_2022.csv.gz');
    expect(resolveAllowlistedSource('nflverse:manifest:stats_player:timestamp.json', 2026)).toContain('/stats_player/timestamp.json');
    expect(resolveAllowlistedSource('nflverse:asset:stats_player:stats_player_week_2020.csv', 2026)).toBeUndefined();
    expect(resolveAllowlistedSource('nflverse:asset:other:../../etc/passwd', 2026)).toBeUndefined();
    expect(resolveAllowlistedSource('https://evil.example/steal', 2026)).toBeUndefined();
    expect(resolveAllowlistedSource('x'.repeat(129), 2026)).toBeUndefined();
  });

  it('constructs a same-origin request URL without accepting an upstream URL', () => {
    expect(sourceProxyUrl('nflverse:asset:schedules:games.csv')).toBe('/api/source-proxy?source=nflverse%3Aasset%3Aschedules%3Agames.csv');
  });

  it('preserves same-origin preview credentials only for first-party proxy requests', async () => {
    clearNflverseResponseCache();
    const sameOriginFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('ok'));
    await fetchCachedText(sourceProxyUrl('nflverse:asset:schedules:games.csv'), sameOriginFetch);
    expect(sameOriginFetch.mock.calls[0][1]?.credentials).toBe('same-origin');

    clearNflverseResponseCache();
    const externalFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('ok'));
    await fetchCachedText('https://data.ny.gov/resource/quick-draw.json', externalFetch);
    expect(externalFetch.mock.calls[0][1]?.credentials).toBe('omit');
  });

  it('omits credentials and forwards only the allowlisted upstream response', async () => {
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv.gz');
      expect(init?.method).toBe('GET');
      expect(init?.credentials).toBe('omit');
      expect(init?.redirect).toBe('manual');
      return new Response(gzipFixture, { status: 200 });
    });
    const result = await fetchAllowlistedSource('nflverse:asset:schedules:games.csv', fakeFetch);
    expect(result.status).toBe(200);
    expect(result.contentEncoding).toBe('gzip');
    expect(result.body).toEqual(gzipFixture);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('follows only HTTPS redirects to the GitHub release asset host', async () => {
    const releaseUrl = 'https://release-assets.githubusercontent.com/assets/data.csv.gz';
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe('manual');
      if (fakeFetch.mock.calls.length === 1) {
        return new Response(null, { status: 302, headers: { location: releaseUrl } });
      }
      expect(String(input)).toBe(releaseUrl);
      return new Response(gzipFixture, { status: 200 });
    });
    const result = await fetchAllowlistedSource('nflverse:asset:schedules:games.csv', fakeFetch);
    expect(result.status).toBe(200);
    expect(result.contentEncoding).toBe('gzip');
    expect(result.body).toEqual(gzipFixture);
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    expect(fakeFetch.mock.calls[0][1]?.redirect).toBe('manual');
  });

  it('rejects an upstream redirect to a non-allowlisted host', async () => {
    const fakeFetch = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: 'https://evil.example/collect' },
    }));
    const result = await fetchAllowlistedSource('nflverse:asset:schedules:games.csv', fakeFetch);
    expect(result.status).toBe(502);
    expect(result.body).toContain('not allowlisted');
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('does not make an upstream request for a rejected source', async () => {
    const fakeFetch = vi.fn();
    const result = await fetchAllowlistedSource('https://example.com/private', fakeFetch);
    expect(result.status).toBe(400);
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it('aborts an upstream fetch at the configured timeout', async () => {
    const fakeFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    const result = await fetchAllowlistedSource('nflverse:asset:schedules:games.csv', fakeFetch as typeof fetch, 5);
    expect(result.status).toBe(502);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('retries one transient proxy response at the client boundary and then returns the allowlisted body', async () => {
    clearNflverseResponseCache();
    let calls = 0;
    const proxyFetcher = vi.fn(async (_input: RequestInfo | URL) => {
      calls += 1;
      return calls === 1 ? new Response('', { status: 503 }) : new Response('game_id,season\n');
    });
    const result = await fetchCachedText(sourceProxyUrl('nflverse:asset:schedules:games.csv'), proxyFetcher);
    expect(result.response.status).toBe(200);
    expect(result.body).toBe('game_id,season\n');
    expect(proxyFetcher).toHaveBeenCalledTimes(2);
  });
});
