// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { generateOfflinePosters, listPosters } = require('../../scripts/generate-offline-posters.cjs');
const { buildOfflinePack } = require('../../scripts/generate-offline-pack.cjs');
const SW = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');

const song = { youtube_music_url: 'https://www.youtube.com/shorts/SHORTSHORT1', youtube_url: 'https://youtu.be/FULLFULLFU1' };
const HTML = (js) => `<script src="/assets/${js}"></script>`;

/** Service worker réel, avec un faux réseau (`site`) et un faux cache. */
function worker(site) {
  const store = new Map();
  const key = (request) => new URL(typeof request === 'string' ? request : request.url, 'https://x.com').pathname;
  const cache = {
    match: async (request) => store.get(key(request))?.clone(),
    put: async (request, response) => { store.set(key(request), response); },
    keys: async () => [...store.keys()].map((url) => ({ url: `https://x.com${url}` })),
    delete: async (request) => store.delete(key(request)),
    add: async () => {},
  };
  const handlers = {};
  const net = { online: true, asked: [] };
  const self = {
    location: { origin: 'https://x.com' },
    navigator: { get onLine() { return net.online; } },
    addEventListener: (type, fn) => { handlers[type] = fn; },
  };
  const fetchFake = async (request) => {
    const url = key(request);
    net.asked.push(url);
    if (!net.online) throw new TypeError('offline');
    return url in site ? new Response(site[url]) : new Response('', { status: 404 });
  };
  vm.runInNewContext(SW, { self, caches: { open: async () => cache, match: cache.match, keys: async () => [] }, fetch: fetchFake, URL, Response, console });
  return {
    store,
    net,
    prepare: () => new Promise((resolve) => handlers.message({ data: { type: 'PREPARE_OFFLINE' }, waitUntil: (p) => p.then(resolve) })),
    async get(url, init) {
      let answer = null;
      handlers.fetch({ request: { method: 'GET', mode: 'no-cors', url, ...init }, respondWith: (p) => { answer = p; }, preloadResponse: Promise.resolve() });
      return answer && (await answer);
    },
    page(pathname) { return this.get(`https://x.com${pathname}`, { mode: 'navigate' }).then((r) => r.text()); },
  };
}

const site = (js = 'app-1.js') => ({
  '/offline-pack.json': JSON.stringify({ files: [`/assets/${js}`, '/assets/song.js'], images: [], posters: ['/offline/posters/SHORTSHORT1.webp'] }),
  '/content/songs.json': '[]',
  '/': HTML(js),
  [`/assets/${js}`]: 'app',
  '/assets/song.js': 'song',
  '/offline/posters/SHORTSHORT1.webp': 'poster',
});

describe('service worker sem internet', () => {
  it('opens any page of the app offline, but never the admin', async () => {
    const sw = worker(site());
    await sw.prepare();
    sw.net.online = false;
    expect(await sw.page('/musica/uma-musica/')).toBe(HTML('app-1.js'));
    expect(await sw.page('/karaoke/')).toBe(HTML('app-1.js'));
    expect(await sw.page('/admin/')).not.toBe(HTML('app-1.js'));
  });

  it('downloads only what is missing on the next visit', async () => {
    const sw = worker(site());
    await sw.prepare();
    sw.net.asked.length = 0;
    await sw.prepare();
    expect(sw.net.asked).toEqual(['/offline-pack.json', '/content/songs.json', '/']);
  });

  it('keeps the previous app when the new one is incomplete, then replaces it', async () => {
    const pages = site();
    const sw = worker(pages);
    await sw.prepare();
    Object.assign(pages, site('app-2.js'));
    delete pages['/assets/app-2.js'];
    await sw.prepare();
    expect(await sw.store.get('/__offline-shell').clone().text()).toBe(HTML('app-1.js'));
    expect(sw.store.has('/assets/app-1.js')).toBe(true);
    pages['/assets/app-2.js'] = 'app';
    await sw.prepare();
    expect(await sw.store.get('/__offline-shell').clone().text()).toBe(HTML('app-2.js'));
    expect(sw.store.has('/assets/app-1.js')).toBe(false);
  });

  it('serves the small copy of a YouTube image offline only', async () => {
    const sw = worker(site());
    await sw.prepare();
    const url = 'https://i.ytimg.com/vi/SHORTSHORT1/oar2.jpg';
    expect((await sw.get(url)).status).toBe(404); // la réponse de YouTube, telle quelle
    sw.net.online = false;
    expect(await (await sw.get(url)).text()).toBe('poster');
  });
});

describe('fichiers hors ligne du build', () => {
  const dist = () => fs.mkdtempSync(path.join(os.tmpdir(), 'amds-'));

  it('lists the vertical Short and the full song once each', () => {
    expect(listPosters([song, song]).map((p) => p.id)).toEqual(['SHORTSHORT1', 'FULLFULLFU1']);
  });

  it('writes light copies, and refuses the grey placeholder', async () => {
    const sharp = require('sharp');
    const jpg = (width) => sharp({ create: { width, height: width * 2, channels: 3, background: 'red' } }).jpeg().toBuffer();
    const [big, grey] = [await jpg(600), await jpg(120)];
    const distDir = dist();
    const result = await generateOfflinePosters({
      distDir, songs: [song], fetchImpl: async (url) => new Response(url.includes('SHORT') ? big : grey),
    });
    expect(result).toEqual({ done: 1, total: 2 });
    expect((await sharp(path.join(distDir, 'offline/posters/SHORTSHORT1.webp')).metadata()).width).toBe(360);
  });

  it('never fails the build when YouTube is unreachable', async () => {
    const result = await generateOfflinePosters({ distDir: dist(), songs: [song], fetchImpl: async () => { throw new Error('x'); } });
    expect(result).toEqual({ done: 0, total: 2 });
  });

  it('leaves the admin out of the pack', () => {
    const distDir = dist();
    fs.mkdirSync(path.join(distDir, 'assets'));
    for (const name of ['index-a.js', 'ProtectedAdmin-b.js', 'index-c.css']) fs.writeFileSync(path.join(distDir, 'assets', name), '');
    expect(buildOfflinePack(distDir).files).toEqual(['/assets/index-a.js', '/assets/index-c.css']);
  });
});
