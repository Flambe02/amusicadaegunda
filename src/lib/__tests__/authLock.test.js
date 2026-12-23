import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_LOCK_WAIT_MS, resilientAuthLock } from '../authLock';

// Verrou exclusif minimal, avec l'annulation par signal de `navigator.locks`.
function fakeLocks({ held }) {
  return {
    request: vi.fn((name, options, callback) => {
      if (!held) return Promise.resolve().then(() => callback({ name }));
      if (options.ifAvailable) return Promise.resolve().then(() => callback(null));
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason));
      });
    }),
  };
}

function setLocks(locks) {
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
}

afterEach(() => {
  vi.useRealTimers();
  delete navigator.locks;
});

describe('resilientAuthLock', () => {
  it('runs without the lock when another tab keeps it', async () => {
    vi.useFakeTimers();
    setLocks(fakeLocks({ held: true }));
    const fn = vi.fn().mockResolvedValue('session');
    const result = resilientAuthLock('lock:test', 10000, fn);
    await vi.advanceTimersByTimeAsync(AUTH_LOCK_WAIT_MS - 1);
    expect(fn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('session');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('uses the lock when it is free, and never runs a failed operation twice', async () => {
    setLocks(fakeLocks({ held: false }));
    await expect(resilientAuthLock('lock:test', 10000, async () => 'ok')).resolves.toBe('ok');
    const fn = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(resilientAuthLock('lock:test', 10000, fn)).rejects.toThrow('boom');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('keeps « only if free » for the periodic refresh', async () => {
    setLocks(fakeLocks({ held: true }));
    const fn = vi.fn();
    await expect(resilientAuthLock('lock:test', 0, fn)).rejects.toMatchObject({ isAcquireTimeout: true });
    expect(fn).not.toHaveBeenCalled();
  });

  it('works without navigator.locks', async () => {
    setLocks(undefined);
    await expect(resilientAuthLock('lock:test', 10000, async () => 'ok')).resolves.toBe('ok');
  });
});
