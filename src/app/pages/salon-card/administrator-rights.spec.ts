import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SalonAdministrator } from '../../core/api/salons.client';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import type { LanguageCode } from '../../i18n/language.model';
import { administratorRightsLine } from './administrator-rights';

type Rights = Pick<SalonAdministrator, 'rights' | 'clientPhones'>;

const NONE: SalonAdministrator['rights'] = {
  calendar: 'none',
  masters: 'none',
  services: 'none',
  profile: 'none',
  finance: 'none',
};

describe('administratorRightsLine', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] }),
  );
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  const line = (administrator: Rights, language: LanguageCode = 'uk'): string => {
    const i18n = TestBed.inject(I18nService);
    i18n.setLanguage(language);
    return administratorRightsLine(i18n, administrator);
  };

  it('names the modules edited, then those only seen, then the client phones', () => {
    const administrator: Rights = {
      rights: { ...NONE, profile: 'edit', services: 'view', masters: 'view', calendar: 'edit' },
      clientPhones: true,
    };

    expect(line(administrator)).toBe(
      'Редагує: Календар і записи, Профіль салону · Бачить: Майстри, Послуги · Бачить телефони клієнтів',
    );
    expect(line(administrator, 'ru')).toBe(
      'Редактирует: Календарь и записи, Профиль салона · Видит: Мастера, Услуги · Видит телефоны клиентов',
    );
    expect(line(administrator, 'ro')).toBe(
      'Editează: Calendar și programări, Profilul salonului · Vede: Maeștri, Servicii · Vede telefoanele clienților',
    );
  });

  it('leaves out what nothing is granted of', () => {
    expect(line({ rights: { ...NONE, finance: 'view' }, clientPhones: false })).toBe(
      'Бачить: Фінанси',
    );
  });

  it('says so when no module is granted, client phones or not', () => {
    expect(line({ rights: NONE, clientPhones: false })).toBe('Без доступу до модулів');
    expect(line({ rights: NONE, clientPhones: true })).toBe(
      'Без доступу до модулів · Бачить телефони клієнтів',
    );
  });
});
