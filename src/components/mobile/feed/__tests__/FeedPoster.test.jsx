import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FeedPoster from '../FeedPoster';

const song = (id) => ({ id, title: 'Alô é Golpe', youtube_music_url: `https://www.youtube.com/shorts/${id}` });
const poster = (root) => root.querySelector('img[loading="eager"]');
const load = (img, width) => {
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
  fireEvent.load(img);
};

describe('FeedPoster', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays hidden until the image has arrived in full', () => {
    const onSettled = vi.fn();
    const { container } = render(<FeedPoster song={song('AAAAAAAAAA1')} onSettled={onSettled} />);
    expect(poster(container)).toHaveClass('invisible');
    load(poster(container), 1080);
    expect(poster(container)).not.toHaveClass('invisible');
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('fills the screen with a light preview only when the image is late', () => {
    const { container } = render(<FeedPoster song={song('AAAAAAAAAA2')} />);
    expect(container.querySelector('[data-feed-preview]')).toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(container.querySelector('[data-feed-preview] img').src).toContain('/AAAAAAAAAA2/default.jpg');
    load(poster(container), 1080);
    expect(container.querySelector('[data-feed-preview]')).toBeNull();
  });

  it('shows an image already loaded by the neighbour slide at once', () => {
    const first = render(<FeedPoster song={song('AAAAAAAAAA3')} />);
    load(poster(first.container), 1080);
    const second = render(<FeedPoster song={song('AAAAAAAAAA3')} />);
    expect(poster(second.container)).not.toHaveClass('invisible');
  });

  it('never shows the grey YouTube placeholder', () => {
    const { container } = render(<FeedPoster song={song('AAAAAAAAAA4')} />);
    load(poster(container), 120);
    expect(poster(container).src).toContain('hqdefault.jpg');
    expect(poster(container)).toHaveClass('invisible');
  });
});
