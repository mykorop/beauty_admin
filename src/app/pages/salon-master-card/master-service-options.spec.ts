import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SalonService } from '../../core/api/salon-services.client';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { serviceOptions } from './master-service-options';

const service = (overrides: Partial<SalonService> = {}): SalonService => ({
  serviceId: 'svc1',
  name: 'QA Укладка',
  description: '',
  category: 'styling',
  durationMinutes: 45,
  price: 250,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 0,
  createdAt: '',
  updatedAt: '',
  ...overrides,
});

describe('the services a new Копія can be taken from', () => {
  let i18n: I18nService;

  const detailsOf = (overrides: Partial<SalonService>): string =>
    serviceOptions([service(overrides)], i18n)[0].details;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('say under the name what tells two of one name apart, and the whole of it in one label', () => {
    const [styling, haircut] = serviceOptions(
      [service(), service({ serviceId: 'svc2', category: 'haircut', price: 1250 })],
      i18n,
    );

    expect(styling).toEqual({
      value: 'svc1',
      name: 'QA Укладка',
      category: 'Укладка',
      details: 'Укладка · 45\u00a0хв · 250\u00a0MDL',
      label: 'QA Укладка · Укладка · 45\u00a0хв · 250\u00a0MDL',
    });
    expect(haircut.name).toBe(styling.name);
    expect(haircut.details).toBe('Стрижки · 45\u00a0хв · 1\u00a0250\u00a0MDL');
  });

  it('name a price per hour, and put a Деактивована first', () => {
    expect(detailsOf({ priceUnit: 'PER_HOUR' })).toBe(
      'Укладка · 45\u00a0хв · 250\u00a0MDL /\u00a0год',
    );
    expect(detailsOf({ isActive: false })).toBe(
      'Деактивована · Укладка · 45\u00a0хв · 250\u00a0MDL',
    );
  });

  it('keep the order they are given in', () => {
    const ids = ['svc3', 'svc1', 'svc2'];

    expect(
      serviceOptions(
        ids.map((serviceId) => service({ serviceId })),
        i18n,
      ).map((option) => option.value),
    ).toEqual(ids);
  });

  it('call one with a blank name «—»', () => {
    expect(serviceOptions([service({ name: ' ' })], i18n)[0].name).toBe('—');
  });

  it('are worded in the language of the panel', () => {
    i18n.setLanguage('ro');

    expect(detailsOf({ category: 'haircut', price: 1250, priceUnit: 'PER_HOUR' })).toBe(
      'Tunsori · 45\u00a0min · 1.250\u00a0MDL /\u00a0oră',
    );
  });
});
