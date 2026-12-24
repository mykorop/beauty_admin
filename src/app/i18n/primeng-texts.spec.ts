import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PrimeNG } from 'primeng/config';
import { I18nService, LANGUAGE_STORAGE_KEY } from './i18n.service';
import { providePrimeNGTexts } from './primeng-texts';

describe('PrimeNG texts', () => {
  beforeEach(() => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), providePrimeNGTexts()],
    });
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('start in the language the panel starts in', () => {
    const primeng = TestBed.inject(PrimeNG);
    TestBed.tick();

    expect(primeng.getTranslation('emptyFilterMessage')).toBe('Nu s-a găsit nimic.');
    expect(primeng.getTranslation('emptyMessage')).toBe('Nu s-a găsit nimic.');
    expect(primeng.getTranslation('aria').nextPageLabel).toBe('Pagina următoare');
  });

  it('follow a switch of the language', () => {
    const primeng = TestBed.inject(PrimeNG);
    TestBed.tick();

    TestBed.inject(I18nService).setLanguage('ru');
    TestBed.tick();

    expect(primeng.getTranslation('emptyFilterMessage')).toBe('Ничего не найдено.');
    expect(primeng.getTranslation('aria').nextPageLabel).toBe('Следующая страница');
  });

  it('leave the names they do not word as PrimeNG has them', () => {
    const primeng = TestBed.inject(PrimeNG);
    TestBed.tick();

    // The name of a paginator's page button.
    expect(primeng.getTranslation('aria').pageLabel).toBe('{page}');
  });
});
