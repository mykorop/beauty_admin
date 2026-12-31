import { LANGUAGE_LOCALES } from '../i18n/language.model';
import { formatPercent } from './percent';

describe('formatPercent', () => {
  it('writes a fraction and the sign as the language does', () => {
    expect(formatPercent(LANGUAGE_LOCALES.uk, 35.5)).toBe('35,5%');
    expect(formatPercent(LANGUAGE_LOCALES.ru, 35.5)).toBe('35,5\u00a0%');
    expect(formatPercent(LANGUAGE_LOCALES.ro, 35.5)).toBe('35,5\u00a0%');
    expect(formatPercent('en', 35.5)).toBe('35.5%');
  });

  it('gives a whole number no fraction, zero neither', () => {
    expect([0, 20, 100].map((percent) => formatPercent(LANGUAGE_LOCALES.uk, percent))).toEqual([
      '0%',
      '20%',
      '100%',
    ]);
    expect(formatPercent(LANGUAGE_LOCALES.ro, 20)).toBe('20\u00a0%');
  });

  it('rounds nothing', () => {
    expect(formatPercent(LANGUAGE_LOCALES.uk, 35.555)).toBe('35,555%');
    expect(formatPercent(LANGUAGE_LOCALES.ru, 33.333333333)).toBe('33,333333333\u00a0%');
  });
});
