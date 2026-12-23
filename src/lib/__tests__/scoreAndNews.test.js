import { describe, expect, it } from 'vitest';
import { buildScoreShare } from '../scoreShare';
import { newsSource } from '../newsSource';
import { songSeoTitle, TITLE_MAX } from '../seoText';

const song = { title: 'Combo Master', slug: 'combo-master' };

describe('partage de la note', () => {
  it('names the score, the stars and the song page', () => {
    const { verses, text } = buildScoreShare({ song, score: 5200, stars: 4 });
    expect(verses).toEqual(['Fiz 5.200 pontos no karaokê', '★★★★☆', 'Consegue fazer mais?']);
    expect(text).toContain('https://www.amusicadasegunda.com/musica/combo-master/');
  });
  it('names the winner or the team', () => {
    expect(buildScoreShare({ song, score: 10, name: 'Ana' }).verses[0]).toBe('Ana fez 10 pontos no karaokê');
    expect(buildScoreShare({ song, score: 10, team: true }).verses[0]).toBe('Nossa equipe fez 10 pontos no karaokê');
  });
});

describe('source de l’actualité', () => {
  it('shows the site name, and only http(s) links', () => {
    expect(newsSource({ news_url: 'https://www.g1.globo.com/x' })).toEqual({ url: 'https://www.g1.globo.com/x', label: 'g1.globo.com' });
    for (const news_url of [null, '', 'g1', 'javascript:alert(1)']) expect(newsSource({ news_url })).toBeNull();
  });
});

describe('titre d’une fiche avec karaokê', () => {
  it('says letra e karaokê, within 60 characters', () => {
    expect(songSeoTitle({ title: 'Combo Master', category: 'politica', karaoke: true })).toBe('Combo Master (paródia) — letra e karaokê');
    expect(songSeoTitle({ title: 'O casal da traição no show de Coldplay', karaoke: true })).toBe('O casal da traição no show de Coldplay — letra e karaokê');
    expect(songSeoTitle({ title: 'Palavra '.repeat(12), karaoke: true }).length).toBeLessThanOrEqual(TITLE_MAX);
  });
});
