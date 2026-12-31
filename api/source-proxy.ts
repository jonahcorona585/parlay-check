import { fetchAllowlistedSource } from '../src/adapters/source-proxy';

interface ServerlessRequest { method?: string; url?: string }
interface ServerlessResponse {
  status(code: number): ServerlessResponse;
  setHeader(name: string, value: string): ServerlessResponse;
  send(body: string): void;
}

export default async function handler(request: ServerlessRequest, response: ServerlessResponse): Promise<void> {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET').status(405).send('Method not allowed.');
    return;
  }
  let sourceId: string | null = null;
  try { sourceId = new URL(request.url ?? '/', 'https://parlayiq.local').searchParams.get('source'); }
  catch { sourceId = null; }
  if (!sourceId) {
    response.status(400).setHeader('Content-Type', 'text/plain; charset=utf-8').send('A source identifier is required.');
    return;
  }
  const result = await fetchAllowlistedSource(sourceId);
  response.status(result.status)
    .setHeader('Content-Type', result.contentType)
    .setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=300')
    .setHeader('X-Content-Type-Options', 'nosniff')
    .send(result.body);
}
