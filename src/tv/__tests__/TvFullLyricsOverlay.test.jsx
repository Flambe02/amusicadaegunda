import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import TvFullLyricsOverlay from '../components/TvFullLyricsOverlay';

vi.mock('@noriginmedia/norigin-spatial-navigation', () => ({ SpatialNavigation: { pause: vi.fn(), resume: vi.fn() } }));

describe('TvFullLyricsOverlay', () => {
  it('shows the context and the lyrics together', () => {
    render(<TvFullLyricsOverlay title="X" lyrics={'Linha 1\nLinha 2'} context="A notícia inteira." contextFooter={<a href="https://g1.globo.com">fonte</a>} onClose={() => {}} />);
    const context = screen.getByRole('region', { name: 'Contexto' });
    expect(within(context).getByText('A notícia inteira.')).toBeInTheDocument();
    expect(within(context).getByRole('link', { name: 'fonte' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Letra' })).getByText('Linha 2')).toBeInTheDocument();
  });
  it('keeps the plain lyrics panel without a context, and says when the lyrics are loading', () => {
    const { rerender } = render(<TvFullLyricsOverlay title="X" lyrics="Só letra" onClose={() => {}} />);
    expect(screen.queryByRole('region', { name: 'Contexto' })).toBeNull();
    expect(screen.getByText('Só letra')).toBeInTheDocument();
    rerender(<TvFullLyricsOverlay title="X" lyrics="" loading onClose={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando a letra…');
  });
});
