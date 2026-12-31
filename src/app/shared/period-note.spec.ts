import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../i18n/i18n.service';
import { SUPPORTED_LANGUAGES } from '../i18n/language.model';
import { MAX_APPOINTMENT_WINDOW_DAYS } from './appointments/appointment-filters';
import type { PeriodNote } from './period';
import { periodNoteText } from './period-note';

describe('periodNoteText', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  /** With plain spaces: `Intl` puts one that does not break between a year and «р.». */
  const text = (note: PeriodNote) => periodNoteText(i18n, note).replace(/\s/g, ' ');

  it('names the day shown instead and the reason', () => {
    expect(text({ kind: 'tooLong', to: '2027-03-29' })).toBe(
      'Показано по 29 бер. 2027 р.: період може охоплювати щонайбільше 92 дні.',
    );
    expect(text({ kind: 'reversed', from: '2026-12-28', to: '2027-01-24' })).toBe(
      'Показано по 24 січ. 2027 р.: кінець періоду був раніше за початок (28 груд. 2026 р.).',
    );
  });

  it('names the date left out', () => {
    expect(text({ kind: 'endLeftOut', to: '2026-12-23' })).toBe(
      'Кінець періоду (23 груд. 2026 р.) раніше за початок, тому його не враховано.',
    );
    expect(text({ kind: 'startLeftOut', from: '2026-12-24' })).toBe(
      'Початок періоду (24 груд. 2026 р.) пізніше за кінець, тому його не враховано.',
    );
    expect(text({ kind: 'bothLeftOut', from: '2026-12-24', to: '2026-12-23' })).toBe(
      'Кінець періоду (23 груд. 2026 р.) раніше за початок (24 груд. 2026 р.), тому обидві дати не враховано.',
    );
  });

  it('names the limit the backend has, in every language', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      i18n.setLanguage(language);

      expect(text({ kind: 'tooLong', to: '2027-03-29' }))
        .withContext(language)
        .toMatch(new RegExp(`\\b${MAX_APPOINTMENT_WINDOW_DAYS}\\b`));
    }
  });
});
