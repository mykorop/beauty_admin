import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from './language.model';
import { TRANSLATIONS } from './translations';

describe('translation dictionaries', () => {
  const dictionaries: Record<string, Record<string, string>> = TRANSLATIONS;
  const referenceKeys = Object.keys(dictionaries[DEFAULT_LANGUAGE]).sort();

  for (const language of SUPPORTED_LANGUAGES) {
    it(`${language} has exactly the keys of ${DEFAULT_LANGUAGE}`, () => {
      const keys = Object.keys(dictionaries[language]).sort();
      const missing = referenceKeys.filter((key) => !keys.includes(key));
      const extra = keys.filter((key) => !referenceKeys.includes(key));

      expect(missing).withContext(`missing in ${language}`).toEqual([]);
      expect(extra).withContext(`only in ${language}`).toEqual([]);
    });

    it(`${language} has no empty wording`, () => {
      const empty = Object.entries(dictionaries[language])
        .filter(([, value]) => value.trim() === '')
        .map(([key]) => key);

      expect(empty).toEqual([]);
    });

    it(`${language} uses the same interpolation params as ${DEFAULT_LANGUAGE}`, () => {
      const paramsOf = (value: string): string[] =>
        [...value.matchAll(/\{\{\s*(\w+)\s*}}/g)].map((match) => match[1]).sort();
      const mismatched = referenceKeys.filter(
        (key) =>
          paramsOf(dictionaries[language][key] ?? '').join() !==
          paramsOf(dictionaries[DEFAULT_LANGUAGE][key]).join(),
      );

      expect(mismatched).toEqual([]);
    });
  }

  it('ro puts no noun right after a number, since many numbers need «de» between the two', () => {
    // «30 de zile» (30 days), as after every number that ends in 00 or 20–99, but «19 zile» and
    // «101 zile». `t` holds one form for all of them, so the noun goes in front: «Zile: {{count}}».
    // A new param that carries a number is added to this pattern; `length` is left out, because the
    // cycle of a Ротація ends at 14 days.
    const wordAfterNumber =
      /\{\{\s*(?:count|scanned|estimated|cancelled|remaining|number|total|min|max)\s*\}\}\s+(\p{L}+)/gu;
    // «12 din 40» (12 of 40), «de la 1 la 720» and «10 min»: a preposition and an abbreviation take
    // no «de».
    const needNoDe = ['din', 'la', 'min'];
    const ungrammatical = Object.entries(dictionaries['ro'])
      .filter(([, value]) =>
        [...value.matchAll(wordAfterNumber)].some(([, word]) => !needNoDe.includes(word)),
      )
      .map(([key]) => key);

    expect(ungrammatical).toEqual([]);
  });

  it('no wording lets a parameter and its short unit part at the end of a line', () => {
    // «45 хв», «400 MDL» and «/ год» are joined by U+00A0. A new unit is added to this pattern.
    const breakable = /(?:\}\}|\/) (?:хв|год|мин|час|min|oră|мс|ms|дн|zile|MDL|%)(?!\p{L})/u;
    const parting = SUPPORTED_LANGUAGES.flatMap((language) =>
      Object.entries(dictionaries[language])
        .filter(([, value]) => breakable.test(value))
        .map(([key]) => `${language} ${key}`),
    );

    expect(parting).toEqual([]);
  });

  it('ro calls the state of a Запис «status», as the business app does, never «statut» (a statute)', () => {
    const statutes = Object.entries(dictionaries['ro'])
      .filter(([, value]) => /statut/i.test(value))
      .map(([key]) => key);

    expect(statutes).toEqual([]);
  });

  it('no wording explains itself with an endpoint, the file storage or the database table', () => {
    // «Таблиця» alone is fine, the panel has tables on screen; reading the whole one or its rows
    // means the database.
    const developerWords =
      /cloudinary|endpoint|ендпоінт|эндпоинт|всю таблиц|(?:рядків|строк) таблиц|întregul tabel|citite din tabel/i;
    const technical = SUPPORTED_LANGUAGES.flatMap((language) =>
      Object.entries(dictionaries[language])
        .filter(([, value]) => developerWords.test(value))
        .map(([key]) => `${language} ${key}`),
    );

    expect(technical).toEqual([]);
  });
});
