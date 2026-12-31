import * as limits from '../shared/field-limits';
import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from './language.model';
import { TRANSLATIONS } from './translations';

/**
 * The codes `admin-api` can refuse a request of the panel with. Kept by hand, so nothing here tells
 * of a code it has only now gained: that one gets its line together with its `error.<CODE>`. Left
 * out are the codes no request of the panel meets, such as those of the business apps' roles.
 */
const ADMIN_API_REFUSALS = [
  'ACTIVITY_PERIOD_TOO_LONG',
  'APPOINTMENT_ALREADY_CANCELLED',
  'APPOINTMENT_IN_THE_PAST',
  'APPOINTMENT_NOT_CANCELLABLE',
  'APPOINTMENT_NOT_EDITABLE',
  'APPOINTMENT_NOT_RESCHEDULABLE',
  'APPOINTMENT_STATUS_TRANSITION_NOT_ALLOWED',
  'APPOINTMENT_UNCHANGED',
  'BAD_REQUEST',
  'BLOCK_CHANGED',
  'BOOKING_DATE_TOO_FAR',
  'CLIENT_DELETED',
  'COLLABORATION_ENDED',
  'COMMISSION_PROPOSAL_CHANGED',
  'EDIT_CONFLICT',
  'FORBIDDEN',
  'INTERNAL_SERVER_ERROR',
  'MASTER_DELETED',
  'MASTER_HAS_ACTIVE_APPOINTMENTS',
  'MASTER_HOURS_OUTSIDE_SALON_HOURS',
  'MASTER_ON_ROSTER',
  'NOT_FOUND',
  'OUTSIDE_WORKING_HOURS',
  'OWNER_MASTER_PROTECTED',
  'PROFILE_ALREADY_BLOCKED',
  'PROFILE_NOT_BLOCKED',
  'REVIEW_ALREADY_HIDDEN',
  'REVIEW_MODERATION_RETRY_LATER',
  'REVIEW_NOT_HIDDEN',
  'ROSTER_HOURS_OUTSIDE_SALON_HOURS',
  'SALON_DELETED',
  'SCHEDULE_CHANGE_HAS_APPOINTMENTS',
  'SLOT_UNAVAILABLE',
  'TIME_OFF_HAS_APPOINTMENTS',
  'TIME_OFF_OVERLAPS',
  'UNAUTHORIZED',
  'VALIDATION_ERROR',
];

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

    it(`${language} words every listed refusal of admin-api`, () => {
      const bare = ADMIN_API_REFUSALS.filter((code) => !dictionaries[language][`error.${code}`]);

      expect(bare).toEqual([]);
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
    // Written with «de», which every length the panel limits a text to takes.
    const lengths = ['field.error.requiredText', 'field.error.optionalText'];
    const ungrammatical = Object.entries(dictionaries['ro'])
      .filter(([key]) => !lengths.includes(key))
      .filter(([, value]) =>
        [...value.matchAll(wordAfterNumber)].some(([, word]) => !needNoDe.includes(word)),
      )
      .map(([key]) => key);

    expect(ungrammatical).toEqual([]);
  });

  it('ro says «de caractere», so every length a text is limited to ends in 00 or 20–99', () => {
    const withoutDe = Object.entries(limits).filter(
      ([name, limit]) =>
        name.endsWith('_MAX_LENGTH') &&
        typeof limit === 'number' &&
        limit % 100 > 0 &&
        limit % 100 < 20,
    );

    expect(withoutDe).toEqual([]);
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

  it('ro quotes with „ ”, as the apps do, never with « »', () => {
    const guillemets = Object.entries(dictionaries['ro'])
      .filter(([, value]) => /[«»]/.test(value))
      .map(([key]) => key);

    expect(guillemets).withContext('write „…” in ro').toEqual([]);
  });

  it('ru and ro have one word for one thing', () => {
    // `say` is the word of the thing, `not` finds another one for it. A key where that other word
    // means something else goes into `except`.
    const words: { language: string; not: RegExp; say: string; except?: string[] }[] = [
      {
        language: 'ro',
        not: /(?<!\p{L})(?:unitate|unităț|locați|localul)/iu,
        say: '«Locul» for a venue',
        except: ['services.field.priceUnit'],
      },
      {
        language: 'ro',
        not: /pentru citire(?!\p{L})|doar consultat|(?:este|sunt) doar pentru vizualizare/iu,
        say: '«este disponibilă doar pentru vizualizare» for what is read-only',
      },
      { language: 'ro', not: /^la lista/i, say: '«Înapoi la lista …» for a link back' },
      { language: 'ro', not: /^găsite:/i, say: '«Rezultate: …» for how many a list has found' },
      { language: 'ro', not: /din tot timpul/i, say: '«din toată perioada»' },
      { language: 'ro', not: /conform săptămânii/i, say: '«conform orelor săptămânale»' },
      { language: 'ru', not: /работает по неделе/i, say: '«по недельным часам»' },
      {
        language: 'ru',
        not: /часы подаются/i,
        say: '«действуют» or «можно задать» of Особые часы',
      },
      { language: 'ru', not: /инвайт/i, say: '«Приглашение» for an Інвайт' },
      // NO_SHOW as the apps call it. In a sentence «Клиент не пришёл» and «Clientul nu s-a
      // prezentat» stay: there it is a plain verb.
      {
        language: 'ru',
        not: /^не приш[её]л(?![\p{L} ])|«не приш[её]л»/iu,
        say: '«Не явился» or «неявка» for NO_SHOW',
      },
      {
        language: 'ro',
        not: /^nu s-a prezentat(?![\p{L} ])|„nu s-a prezentat”/iu,
        say: '«Neprezentare» for NO_SHOW',
      },
    ];
    const strays = words.flatMap(({ language, not, say, except = [] }) =>
      Object.entries(dictionaries[language])
        .filter(([key, value]) => !except.includes(key) && not.test(value))
        .map(([key]) => `${language} ${key}: say ${say}`),
    );

    expect(strays).toEqual([]);
  });

  it('the filter, the chip, the button and the chart name NO_SHOW with one word', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      const names = [
        'appointments.status.NO_SHOW',
        'appointments.action.noShow',
        'stats.appointments.series.noShow',
      ].map((key) => dictionaries[language][key]);

      expect(new Set(names).size)
        .withContext(`${language}: ${names.join(', ')}`)
        .toBe(1);
    }
  });

  it('no text of a dialog calls its action by the word of the button that leaves the dialog', () => {
    // «Закрити» under «Візит буде закрито…» reads as the action itself.
    const leaving = { uk: /закри/i, ru: /закр[ыо]/i, ro: /[îi]nchi[ds]/i };
    for (const language of SUPPORTED_LANGUAGES) {
      expect(dictionaries[language]['reasonDialog.cancel']).toMatch(leaving[language]);
    }
    const ambiguous = SUPPORTED_LANGUAGES.flatMap((language) =>
      Object.entries(dictionaries[language])
        .filter(
          ([key, value]) =>
            /\.(?:title|message|notice|confirm)(?:\.|$)/.test(key) && leaving[language].test(value),
        )
        .map(([key]) => `${language} ${key}`),
    );

    expect(ambiguous).toEqual([]);
  });

  it('no text of a failed read tells anybody to reload the page: the place offers to read again', () => {
    const reload = /оновіть сторінку|обновите страницу|reîncărcați pagina/i;
    const reloading = SUPPORTED_LANGUAGES.flatMap((language) =>
      Object.entries(dictionaries[language])
        .filter(([key, value]) => /failed(?:\.|$)/i.test(key) && reload.test(value))
        .map(([key]) => `${language} ${key}`),
    );

    expect(reloading).toEqual([]);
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
