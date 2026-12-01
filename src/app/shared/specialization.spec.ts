import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../i18n/i18n.service';
import { specializationLabel } from './specialization';

describe('specializationLabel', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('words a stored value of the platform’s list in the panel’s language', () => {
    expect(specializationLabel(i18n, 'nail_specialist')).toBe('Майстер нігтьового сервісу');
  });

  it('words the English title some rows carry as the value it stands for', () => {
    expect(specializationLabel(i18n, 'Nail Specialist')).toBe('Майстер нігтьового сервісу');
    expect(specializationLabel(i18n, 'Hair Specialist')).toBe('Спеціаліст з волосся');
    expect(specializationLabel(i18n, ' Massage-therapist ')).toBe('Масажист');
  });

  it('follows the panel’s language', () => {
    i18n.setLanguage('ro');

    expect(specializationLabel(i18n, 'Hair Specialist')).toBe('Specialist păr');
  });

  it('keeps a value the panel does not know as it was entered', () => {
    expect(specializationLabel(i18n, 'Brow Artist')).toBe('Brow Artist');
  });

  it('shows nothing stored as a dash', () => {
    expect(specializationLabel(i18n, '')).toBe('—');
  });
});
