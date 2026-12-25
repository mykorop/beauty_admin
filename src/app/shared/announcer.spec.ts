import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../i18n/i18n.service';
import type { TranslationKey } from '../i18n/translations';
import { announceLoads, Announcer } from './announcer';

/** Longer than the region stays empty before a text. */
const A_WHILE = 500;

describe('Announcer', () => {
  let announcer: Announcer;
  const list = {};

  beforeEach(() => {
    jasmine.clock().install();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    announcer = TestBed.inject(Announcer);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('empties the region before every text, so that the same one is said again', () => {
    for (let time = 0; time < 2; time++) {
      announcer.say('Знайдено: 3', list);
      expect(announcer.said()).toBe('');
      jasmine.clock().tick(A_WHILE);
      expect(announcer.said()).toBe('Знайдено: 3');
    }
  });

  it('says only the last of the texts one list has at once', () => {
    announcer.say('Знайдено: 3', list);
    announcer.say('Знайдено: 1', list);
    jasmine.clock().tick(A_WHILE);
    expect(announcer.said()).toBe('Знайдено: 1');
  });

  it('loses nothing that two parts of a screen say at once, and says once what both say', () => {
    const [figures, statistics] = [{}, {}];

    announcer.say('Не вдалося завантажити показники.', figures);
    announcer.say('Дані завантажено.', statistics);
    jasmine.clock().tick(A_WHILE);
    expect(announcer.said()).toBe('Не вдалося завантажити показники. Дані завантажено.');

    announcer.say('Дані завантажено.', figures);
    announcer.say('Дані завантажено.', statistics);
    jasmine.clock().tick(A_WHILE);
    expect(announcer.said()).toBe('Дані завантажено.');
  });
});

describe('announceLoads', () => {
  const rows = signal<string[] | null>(null);
  const failed = signal(false);
  let say: jasmine.Spy<Announcer['say']>;
  const saidTexts = () => say.calls.allArgs().map(([text]) => text);

  @Component({ template: '' })
  class Screen {
    constructor() {
      announceLoads((): TranslationKey | null =>
        failed() ? 'card.failed' : rows() && 'announce.loaded',
      );
    }
  }

  const render = () => TestBed.tick();

  beforeEach(() => {
    rows.set(null);
    failed.set(false);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.inject(I18nService).setLanguage('uk');
    say = spyOn(TestBed.inject(Announcer), 'say');
    TestBed.createComponent(Screen);
    render();
  });

  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('says nothing while the first answer is on its way', () => {
    expect(say).not.toHaveBeenCalled();
  });

  it('says once that a load has ended, whatever the rows do after it', () => {
    rows.set([]);
    render();
    expect(saidTexts()).toEqual(['Дані завантажено.']);

    rows.set(['a page more']);
    render();
    expect(say).toHaveBeenCalledTimes(1);
  });

  it('says it again for the next load', () => {
    rows.set([]);
    render();
    rows.set(null);
    render();
    rows.set([]);
    render();
    expect(saidTexts()).toEqual(['Дані завантажено.', 'Дані завантажено.']);
  });

  it('says why there is nothing to show', () => {
    failed.set(true);
    render();
    expect(saidTexts()).toEqual(['Не вдалося завантажити дані. Оновіть сторінку.']);
  });

  it('says nothing anew when the language is switched, and the next load in the new one', () => {
    rows.set([]);
    render();
    TestBed.inject(I18nService).setLanguage('ro');
    render();
    expect(say).toHaveBeenCalledTimes(1);

    rows.set(null);
    render();
    rows.set([]);
    render();
    expect(saidTexts()).toEqual(['Дані завантажено.', 'Datele au fost încărcate.']);
  });
});
