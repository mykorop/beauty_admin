import { LANGUAGE_LOCALES } from '../i18n/language.model';
import { countFormat } from './count';

describe('countFormat', () => {
  it('parts the thousands as the language does, with a space no line ends at', () => {
    expect(countFormat(LANGUAGE_LOCALES.uk)(1539)).toBe('1\u00a0539');
    expect(countFormat(LANGUAGE_LOCALES.ru)(1539)).toBe('1\u00a0539');
    expect(countFormat(LANGUAGE_LOCALES.ro)(1539)).toBe('1.539');
  });

  it('leaves a count below a thousand as it is', () => {
    for (const locale of Object.values(LANGUAGE_LOCALES)) {
      expect([0, 7, 999].map(countFormat(locale)))
        .withContext(locale)
        .toEqual(['0', '7', '999']);
    }
  });
});
