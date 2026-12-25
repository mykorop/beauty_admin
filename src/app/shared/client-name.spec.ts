import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../i18n/i18n.service';
import { appointmentClientName, clientName } from './client-name';

describe('the name of a Клієнт', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('calls a Видалений by the panel’s own words, in its language, whatever name came', () => {
    for (const [language, words] of [
      ['uk', 'Видалений клієнт'],
      ['ru', 'Удалённый клиент'],
      ['ro', 'Client șters'],
    ]) {
      i18n.setLanguage(language);
      for (const name of ['Видалений клієнт', 'Maria Rusu', '']) {
        expect(clientName(i18n, name, true)).toBe(words);
      }
    }
  });

  it('leaves the name of everybody else as it came', () => {
    i18n.setLanguage('ro');

    expect(clientName(i18n, 'Maria Rusu', false)).toBe('Maria Rusu');
    // An older admin-api does not flag a review of a Видалений.
    expect(clientName(i18n, 'Видалений клієнт', false)).toBe('Видалений клієнт');
  });

  it('is on a Запис the one it was made with, also once he is Видалений', () => {
    i18n.setLanguage('ro');

    for (const clientStatus of ['active', 'blocked', 'deleted', null, undefined] as const) {
      expect(appointmentClientName(i18n, { clientName: ' Maria Rusu ', clientStatus })).toBe(
        'Maria Rusu',
      );
    }
  });

  it('is worded on a Запис only for a Видалений it does not name', () => {
    i18n.setLanguage('ro');

    expect(appointmentClientName(i18n, { clientName: ' ', clientStatus: 'deleted' })).toBe(
      'Client șters',
    );
    for (const clientStatus of ['active', 'blocked', null, undefined] as const) {
      expect(appointmentClientName(i18n, { clientName: ' ', clientStatus })).toBe('—');
    }
  });
});
