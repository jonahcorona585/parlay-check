import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('native Node ESM source-proxy packaging', () => {
  it('imports the API entry point and its JavaScript runtime adapter using explicit extensions', () => {
    const source = `
      const module = await import('./api/source-proxy.ts');
      if (typeof module.default?.fetch !== 'function') throw new Error('Web fetch handler export missing');
      const response = await module.default.fetch(new Request('http://localhost/api/source-proxy'));
      if (response.status !== 400) throw new Error('Expected a 400 for a missing source ID');
    `;
    const output = execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '--eval', source], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    expect(output).toBe('');
  });
});
