import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ApiError } from '../../core/api/api-error';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { wordHoursRefusals } from './hours-refusal-wording';

describe('wordHoursRefusals', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  const masterOutside = (master: Record<string, unknown>) =>
    new ApiError('ROSTER_HOURS_OUTSIDE_SALON_HOURS', 'x', 409, {
      masters: [{ masterId: 'm1', masterName: 'Ion Ceban', dayOfWeek: 1, ...master }],
    });

  it('says beside the day which hours of the master stand in the way, and whose they are', () => {
    const error = masterOutside({ slots: [{ start: '09:00', end: '18:00' }] });

    for (const [language, day] of [
      ['uk', 'понеділок'],
      ['ru', 'понедельник'],
      ['ro', 'luni'],
    ]) {
      i18n.setLanguage(language);
      const [{ text, master }] = wordHoursRefusals(i18n, error);
      expect(text).toContain(`(${day}, 09:00 – 18:00)`);
      expect(master).toEqual({ id: 'm1', name: 'Ion Ceban' });
    }
  });

  it('says the day alone when his hours are not known', () => {
    i18n.setLanguage('uk');

    for (const slots of [undefined, []]) {
      expect(wordHoursRefusals(i18n, masterOutside({ slots }))[0].text).toContain('(понеділок)');
    }
  });

  it('speaks of no master in any other refusal', () => {
    i18n.setLanguage('uk');
    const outsideBounds = new ApiError('MASTER_HOURS_OUTSIDE_SALON_HOURS', 'x', 400, {
      dayOfWeek: 1,
      outsideSlot: { start: '08:00', end: '17:00' },
      salonSlots: [{ start: '09:00', end: '18:00' }],
    });

    expect(wordHoursRefusals(i18n, outsideBounds)).toEqual([
      { text: 'Понеділок: 08:00 – 17:00 виходить за Години роботи Салону (09:00 – 18:00).' },
    ]);
  });
});
