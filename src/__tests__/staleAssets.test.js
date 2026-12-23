// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const { keepPreviousAssets } = createRequire(import.meta.url)('../../scripts/keep-previous-assets.cjs');

const makeDist = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amds-dist-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets/index-new.js'), 'new');
  return dir;
};
const site = (files) => async (url) => {
  const body = files[new URL(url).pathname];
  return body === undefined ? new Response('', { status: 404 }) : new Response(body);
};

describe('keepPreviousAssets', () => {
  it('keeps the files of the version online, and lists only its own', async () => {
    const distDir = makeDist();
    const fetchImpl = site({
      '/assets-list.json': JSON.stringify({ assets: ['/assets/index-old.js', '/assets/index-new.js', '/assets/../x.js', '/assets/gone.js'] }),
      '/assets/index-old.js': 'old',
      '/assets/index-new.js': 'should not replace',
    });
    expect(await keepPreviousAssets({ distDir, fetchImpl })).toEqual({ kept: 1, failed: 1, listed: true });
    expect(fs.readFileSync(path.join(distDir, 'assets/index-old.js'), 'utf8')).toBe('old');
    expect(fs.readFileSync(path.join(distDir, 'assets/index-new.js'), 'utf8')).toBe('new');
    expect(JSON.parse(fs.readFileSync(path.join(distDir, 'assets-list.json'), 'utf8')).assets).toEqual(['/assets/index-new.js']);
  });

  it('falls back to sw-assets.json, and never throws when the site is unreachable', async () => {
    const fetchImpl = site({ '/sw-assets.json': JSON.stringify({ assets: ['/', '/assets/a-1.css'] }), '/assets/a-1.css': 'css' });
    expect((await keepPreviousAssets({ distDir: makeDist(), fetchImpl })).kept).toBe(1);
    const down = async () => { throw new Error('offline'); };
    expect(await keepPreviousAssets({ distDir: makeDist(), fetchImpl: down })).toEqual({ kept: 0, failed: 0, listed: false });
  });
});

describe('old iPhones', () => {
  it('no lookbehind in the source: before iOS 16.4 the whole file fails to parse', () => {
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(full);
      return /\.(jsx?|tsx?)$/.test(entry.name) ? [full] : [];
    });
    const found = walk('src').filter((file) => /\/.*\(\?<[=!][^…].*\//.test(fs.readFileSync(file, 'utf8')));
    expect(found).toEqual([]);
  });
});
