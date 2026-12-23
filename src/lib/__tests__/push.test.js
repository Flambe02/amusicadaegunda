import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enablePush, fetchPushKey, getPushInviteKey } from '../push';

const KEY = 'AQIDBA'; // 1,2,3,4
const json = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const makeSub = (bytes = [1, 2, 3, 4]) => ({
  options: { applicationServerKey: new Uint8Array(bytes).buffer }, toJSON: () => ({ endpoint: 'e' }), unsubscribe: vi.fn(async () => true),
});

describe('aviso da segunda', () => {
  let manager;
  beforeEach(() => {
    localStorage.clear();
    manager = { getSubscription: vi.fn(async () => null), subscribe: vi.fn(async () => makeSub()) };
    vi.stubGlobal('navigator', { userAgent: 'Android', standalone: true, serviceWorker: { ready: Promise.resolve({ pushManager: manager }) } });
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn(async () => 'granted') });
    vi.stubGlobal('fetch', vi.fn(async (url) => json(url.endsWith('/config') ? { ready: true, publicKey: KEY } : { ok: true })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stays hidden while the server is not ready, offline included', async () => {
    fetch.mockResolvedValueOnce(json({ ready: false }));
    expect(await getPushInviteKey()).toBeNull();
    fetch.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchPushKey()).toBeNull();
  });

  it('is offered once ready, never to a device already registered', async () => {
    expect(await getPushInviteKey()).toBe(KEY);
    manager.getSubscription.mockResolvedValue(makeSub());
    expect(await getPushInviteKey()).toBeNull();
  });

  it('after a key change, an allowed device registers again by itself', async () => {
    const old = makeSub([9, 9, 9, 9]);
    manager.getSubscription.mockResolvedValueOnce(old).mockResolvedValue(null);
    Notification.permission = 'granted';
    expect(await getPushInviteKey()).toBeNull();
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(manager.subscribe).toHaveBeenCalled();
  });

  it('undoes the subscription when the server refuses it, and says when permission is denied', async () => {
    const sub = makeSub();
    manager.subscribe.mockResolvedValueOnce(sub);
    fetch.mockResolvedValueOnce(json({}, false));
    await expect(enablePush(KEY)).rejects.toThrow('subscribe 500');
    expect(sub.unsubscribe).toHaveBeenCalled();
    Notification.requestPermission.mockResolvedValueOnce('denied');
    await expect(enablePush(KEY)).rejects.toThrow('denied');
  });
});
