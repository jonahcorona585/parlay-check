import { fetchAllowlistedSource } from '../src/adapters/source-proxy-runtime.js';

const TEXT_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export async function handleSourceProxyRequest(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method not allowed.', { status: 405, headers: { ...TEXT_HEADERS, Allow: 'GET' } });
  }

  const sourceId = new URL(request.url).searchParams.get('source');
  if (!sourceId) {
    return new Response('A source identifier is required.', { status: 400, headers: TEXT_HEADERS });
  }

  const result = await fetchAllowlistedSource(sourceId);
  const successful = result.status >= 200 && result.status < 400;
  const headers = new Headers({
    'Content-Type': result.contentType,
    'Cache-Control': successful ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=300' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (result.contentEncoding) headers.set('Content-Encoding', result.contentEncoding);
  const body = [204, 205, 304].includes(result.status) ? null : result.body;
  return new Response(body, { status: result.status, headers });
}

export default { fetch: handleSourceProxyRequest };
