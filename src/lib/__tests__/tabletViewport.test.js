import { describe, expect, it } from 'vitest';
import { installTabletViewport } from '../tabletViewport';
import indexHtml from '../../../index.html?raw';

const NATURAL = 'width=device-width, initial-scale=1.0';

// Tablette simulée : la largeur de page suit la balise viewport, comme un vrai navigateur.
function tablet({ width = 820, height = 1180, coarse = true, path = '/', search = '', ui = null, native = false } = {}) {
  const screen = { width, height };
  let content = NATURAL;
  const pageWidth = () => Number(/width=(\d+)/.exec(content)?.[1]) || screen.width;
  const listeners = [];
  const win = {
    document: {
      querySelector: () => ({ getAttribute: () => content, setAttribute: (_name, value) => { content = value; } }),
      documentElement: {
        get clientWidth() { return pageWidth(); },
        get clientHeight() { return Math.round((screen.height * pageWidth()) / screen.width); },
      },
    },
    location: { pathname: path, search },
    localStorage: { getItem: (key) => (key === 'force-ui' ? ui : null) },
    matchMedia: (query) => ({ matches: query === '(pointer: coarse)' ? coarse : screen.height > screen.width }),
    addEventListener: (_type, fn) => listeners.push(fn),
    androidBridge: native ? {} : undefined,
  };
  installTabletViewport(win);
  return {
    win,
    width: pageWidth,
    content: () => content,
    resize: (w, h) => { screen.width = w; screen.height = h; listeners.forEach((fn) => fn()); },
  };
}

describe('installTabletViewport', () => {
  it('lays a portrait tablet out at 600 px, enlarged to its screen', () => {
    const t = tablet();
    expect(t.width()).toBe(600);
    expect(t.content()).toContain('initial-scale=1.3667');
    expect(tablet({ width: 1024, height: 1366 }).width()).toBe(600);
    expect(tablet({ width: 744, height: 1133 }).width()).toBe(600);
  });

  it('gives the real width back in landscape, and follows each rotation', () => {
    const t = tablet();
    t.resize(1180, 820);
    expect(t.content()).toBe(NATURAL);
    t.resize(820, 1180);
    expect(t.width()).toBe(600);
  });

  it('leaves phones, computers, the native app, admin and ?ui=bigscreen alone', () => {
    for (const options of [
      { width: 390, height: 844 }, { coarse: false }, { native: true }, { path: '/admin/' },
      { search: '?ui=bigscreen' }, { ui: 'bigscreen' }, { width: 1180, height: 820 },
    ]) expect(tablet(options).content()).toBe(NATURAL);
  });

  it('gives a narrow split-screen window its real width', () => {
    const t = tablet();
    t.resize(400, 1180);
    expect(t.content()).toBe(NATURAL);
  });

  it('keeps the mobile layout during a karaoke, then applies the rotation', () => {
    const t = tablet();
    t.win.__AMDS_VIEWPORT__.hold();
    t.resize(1180, 820);
    expect(t.width()).toBe(760);
    t.win.__AMDS_VIEWPORT__.release();
    expect(t.content()).toBe(NATURAL);
  });

  it('keeps the big screen during a karaoke started in landscape', () => {
    const t = tablet({ width: 1180, height: 820 });
    t.win.__AMDS_VIEWPORT__.hold();
    t.resize(820, 1180);
    expect(t.content()).toBe(NATURAL);
    t.win.__AMDS_VIEWPORT__.release();
    expect(t.width()).toBe(600);
  });

  it('runs in index.html before anything else, in plain old JavaScript', () => {
    expect(indexHtml.indexOf('__AMDS_TABLET_VIEWPORT__')).toBeGreaterThan(0);
    expect(indexHtml.indexOf('__AMDS_TABLET_VIEWPORT__')).toBeLessThan(indexHtml.indexOf('__AMDS_DETECT_INTERFACE__'));
    expect(installTabletViewport.toString()).not.toMatch(/\?\.|=>|`|\bconst\b|\blet\b/);
  });
});
