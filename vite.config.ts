import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fetchAllowlistedSource, SOURCE_PROXY_PATH } from './src/adapters/source-proxy';

export default defineConfig({
  plugins: [react(), {
    name: 'parlayiq-local-source-proxy',
    configureServer(server) {
      server.middlewares.use(SOURCE_PROXY_PATH, async (request, response) => {
        if (request.method !== 'GET') {
          response.statusCode = 405;
          response.setHeader('Allow', 'GET');
          response.end('Method not allowed.');
          return;
        }
        const sourceId = new URL(request.url ?? '/', 'http://localhost').searchParams.get('source');
        if (!sourceId) {
          response.statusCode = 400;
          response.setHeader('Content-Type', 'text/plain; charset=utf-8');
          response.end('A source identifier is required.');
          return;
        }
        const result = await fetchAllowlistedSource(sourceId);
        response.statusCode = result.status;
        response.setHeader('Content-Type', result.contentType);
        response.setHeader('Cache-Control', result.status >= 200 && result.status < 400 ? 'public, max-age=60' : 'no-store');
        if (result.contentEncoding) response.setHeader('Content-Encoding', result.contentEncoding);
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.end(result.body);
      });
    },
  }],
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    exclude: [...configDefaults.exclude, 'tests/e2e/**'],
    restoreMocks: true,
    clearMocks: true,
  },
});
