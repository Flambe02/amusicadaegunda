import { describe, expect, it } from 'vitest';
import { displaySubtitle } from '../seoText';
import { generateSubtitleLocal } from '../subtitleGenerator';

describe('displaySubtitle', () => {
  it('drops the glued suffix and orphan words of an automatic cut', () => {
    expect(displaySubtitle({ subtitle: 'O mês já virou o setembro mais chuvoso registrado na capital paulista desde o em paródia musical' }))
      .toBe('O mês já virou o setembro mais chuvoso registrado na capital paulista…');
  });
  it('keeps a whole sentence of the description as it is', () => {
    expect(displaySubtitle({ subtitle: 'O algoritmo mandava ficar em paródia musical', description: 'O algoritmo mandava ficar. E ela ficou.' }))
      .toBe('O algoritmo mandava ficar');
  });
  it('leaves written subtitles alone', () => {
    expect(displaySubtitle({ subtitle: 'O escândalo Vorcarô em paródia musical', description: 'Outra coisa.' })).toBe('O escândalo Vorcarô em paródia musical');
    expect(displaySubtitle({ subtitle: 'O apagão elétrico no Brasil em paródia' })).toBe('O apagão elétrico no Brasil em paródia');
    expect(displaySubtitle(null)).toBe('');
  });
});

describe('generateSubtitleLocal', () => {
  it('never glues a suffix, never exceeds 100 characters', () => {
    expect(generateSubtitleLocal({ description: 'A louça nunca mais será a mesma. Fim.' })).toBe('A louça nunca mais será a mesma');
    const long = generateSubtitleLocal({ description: 'No Dia dos Pais de 2026, o almoço está pronto, o café está na mesa e o portão da garagem continua fechado para todos.' });
    expect(long.length).toBeLessThanOrEqual(100);
    expect(long).not.toMatch(/paródia/);
  });
});
