import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { CORS_ALLOWED_HEADERS } from '../../apps/api/src/common/cors-config';

// Every custom header the website sends must pass the browser's CORS check, or the request never reaches the server
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
});

describe('CORS allowed headers', () => {
  it('allows the password-confirm header used by Login As and other platform actions', () => {
    expect(CORS_ALLOWED_HEADERS.map((h) => h.toLowerCase())).toContain('x-step-up-token');
  });

  it('allows every X- header the website sets', () => {
    const allowed = new Set(CORS_ALLOWED_HEADERS.map((h) => h.toLowerCase()));
    const sent = new Set<string>();
    for (const f of files(join(__dirname, '../../apps/web/src'))) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/['"]([Xx]-[A-Za-z-]+)['"]\s*:/g)) sent.add(m[1].toLowerCase());
      for (const m of text.matchAll(/headers\[['"]([Xx]-[A-Za-z-]+)['"]\]\s*=/g)) sent.add(m[1].toLowerCase());
    }
    expect(sent.size).toBeGreaterThan(0);
    expect([...sent].filter((h) => !allowed.has(h))).toEqual([]);
  });
});
