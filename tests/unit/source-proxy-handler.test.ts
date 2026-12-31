import { gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sourceProxyHandler from '../../api/source-proxy';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('Vercel Web source-proxy handler', () => {
  it('exports the Vercel standalone Node Web fetch handler', () => {
    expect(typeof sourceProxyHandler.fetch).toBe('function');
  });

  it('returns 405 and Allow: GET for other methods without calling upstream', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;
    const response = await sourceProxyHandler.fetch(new Request('https://parlayiq.example/api/source-proxy?source=nflverse%3Aasset%3Aschedules%3Agames.csv', { method: 'POST' }));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('Method not allowed.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 400 for missing or rejected source IDs without calling upstream', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;
    const missing = await sourceProxyHandler.fetch(new Request('https://parlayiq.example/api/source-proxy'));
    const rejected = await sourceProxyHandler.fetch(new Request('https://parlayiq.example/api/source-proxy?source=https%3A%2F%2Fevil.example%2Fsecret'));
    expect(missing.status).toBe(400);
    expect(await missing.text()).toContain('source identifier');
    expect(rejected.status).toBe(400);
    expect(await rejected.text()).toContain('not allowlisted');
    expect(rejected.headers.get('cache-control')).toBe('no-store');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns allowlisted upstream data with explicit cache and security headers', async () => {
    const fetchSpy = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('GET');
      expect(init?.credentials).toBe('omit');
      expect(init?.redirect).toBe('manual');
      return new Response(gzipSync('game_id,season\n2026_01_BUF_MIA,2026\n'), { status: 200 });
    });
    globalThis.fetch = fetchSpy as typeof fetch;
    const response = await sourceProxyHandler.fetch(new Request('https://parlayiq.example/api/source-proxy?source=nflverse%3Aasset%3Aschedules%3Agames.csv'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=300, stale-while-revalidate=300');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(new Uint8Array(await response.arrayBuffer())).toString('utf8')).toContain('2026_01_BUF_MIA');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
