import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';

const WEEK = { id: 3, slug: 'semana-tres', title: 'Semana Tres', release_date: '2026-09-21', __summary: true };
const OLD = { id: 2, slug: 'dois', title: 'Dois', release_date: '2026-09-14', __summary: true };
const api = vi.hoisted(() => ({
  getCurrentLite: vi.fn(), listHomeFeed: vi.fn(), listHomeDescriptions: vi.fn(), getFull: vi.fn(),
}));
const kind = vi.hoisted(() => ({ value: 'mobile' }));
vi.mock('@/api/entities', () => ({ Song: api }));
vi.mock('@/lib/offlineSongStore', () => ({ saveLastSongSnapshot: vi.fn() }));
vi.mock('@/hooks/useInterface', () => ({ useInterfaceKind: () => kind.value }));
vi.mock('@/lib/interface', () => ({ getInterface: () => ({ kind: kind.value }), isBigScreenUiEnabled: () => false }));
vi.mock('@/components/LyricsDialog', () => ({ default: () => null }));
vi.mock('@/components/mobile/feed/MobileFeed', () => ({
  default: ({ startSlug, songs }) => (
    <div data-testid="feed">{startSlug}|{songs.map((song) => song.slug).join(',')}<Link to="/musica/dois/">ficha</Link></div>
  ),
}));
vi.mock('../Song', () => ({ default: () => <div data-testid="song-page" /> }));

import SongRoute from '../SongRoute';

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[{ pathname: path, key: 'default' }]}>
    <Routes><Route path="/musica/:slug" element={<SongRoute />} /></Routes>
  </MemoryRouter>
);

beforeEach(() => {
  kind.value = 'mobile';
  window.matchMedia = vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  api.getCurrentLite.mockResolvedValue(WEEK);
  api.listHomeFeed.mockResolvedValue([WEEK, OLD]);
  api.listHomeDescriptions.mockResolvedValue([]);
  api.getFull.mockImplementation((song) => Promise.resolve({ ...song, description: 'Contexto', lyrics: 'La la la' }));
});

describe('/musica/:slug', () => {
  it('phone, direct link: the feed on that song, with the address, tags and text of the song', async () => {
    renderAt('/musica/dois/');
    expect(await screen.findByTestId('feed')).toHaveTextContent('dois|semana-tres,dois');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dois');
    expect(await screen.findByText('La la la')).toBeInTheDocument();
    expect(document.querySelector('link[rel="canonical"]').href).toBe('https://www.amusicadasegunda.com/musica/dois/');
    expect(document.title).toContain('Dois');
  });

  it('phone, link inside the app: the song page', async () => {
    renderAt('/musica/dois/');
    await userEvent.click(await screen.findByText('ficha'));
    expect(await screen.findByTestId('song-page')).toBeInTheDocument();
  });

  it('phone, unknown song: the song page (not found)', async () => {
    renderAt('/musica/nada/');
    expect(await screen.findByTestId('song-page')).toBeInTheDocument();
    expect(screen.queryByTestId('feed')).toBeNull();
  });

  it('not a phone: the song page', async () => {
    kind.value = 'bigscreen';
    renderAt('/musica/dois/');
    await waitFor(() => expect(screen.getByTestId('song-page')).toBeInTheDocument());
  });
});
