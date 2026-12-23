import { describe, expect, it } from 'vitest';
import { ptDateParts } from '../ptDate';

describe('ptDateParts', () => {
  it('reads a day, with or without a time after it', () => {
    expect(ptDateParts('2026-03-01')).toEqual({ day: 1, month: 'março', year: 2026 });
    expect(ptDateParts('2024-02-29T03:00:00Z')).toEqual({ day: 29, month: 'fevereiro', year: 2024 });
  });
  it('refuses a missing or impossible date', () => {
    for (const value of [null, '', 'ontem', '2026-02-30', '2026-13-01']) expect(ptDateParts(value)).toBeNull();
  });
});
