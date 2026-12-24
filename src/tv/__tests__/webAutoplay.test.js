import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardWebAutoplay } from '../webAutoplay';

const setup = (state = -1) => {
  const player = { mute: vi.fn(), unMute: vi.fn(), playVideo: vi.fn(), getPlayerState: () => state };
  const onMuted = vi.fn();
  const onNeedsTap = vi.fn();
  return { player, onMuted, onNeedsTap, guard: guardWebAutoplay(player, { onMuted, onNeedsTap }) };
};

describe('guardWebAutoplay', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does nothing when the video plays with sound', () => {
    const t = setup();
    t.guard.playing();
    vi.advanceTimersByTime(10000);
    expect(t.player.mute).not.toHaveBeenCalled();
    expect(t.onNeedsTap).not.toHaveBeenCalled();
  });
  it('retries without sound when playback is refused, once', () => {
    const t = setup();
    vi.advanceTimersByTime(1500);
    expect(t.player.mute).toHaveBeenCalledTimes(1);
    expect(t.onMuted).toHaveBeenCalledTimes(1);
    t.guard.playing();
    vi.advanceTimersByTime(10000);
    expect(t.player.playVideo).toHaveBeenCalledTimes(1);
    expect(t.onNeedsTap).not.toHaveBeenCalled();
  });
  it('waits longer while the video is loading', () => {
    const t = setup(3);
    vi.advanceTimersByTime(3000);
    expect(t.player.mute).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(t.player.mute).toHaveBeenCalledTimes(1);
  });
  it('asks for a tap, with sound back, when even muted playback is refused', () => {
    const t = setup();
    vi.advanceTimersByTime(4000);
    expect(t.player.unMute).toHaveBeenCalledTimes(1);
    expect(t.onNeedsTap).toHaveBeenCalledTimes(1);
  });
  it('stops everything when the clip is closed', () => {
    const t = setup();
    t.guard.stop();
    vi.advanceTimersByTime(10000);
    expect(t.onMuted).not.toHaveBeenCalled();
  });
});
