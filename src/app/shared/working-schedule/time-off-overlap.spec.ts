import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ApiError } from '../../core/api/api-error';
import type { TimeOffGroup } from '../../core/api/master-schedule.model';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { nameAbsences, timeOffOverlap } from './time-off-overlap';

const absence = (overrides: Partial<TimeOffGroup> = {}): TimeOffGroup => ({
  groupId: 'g1',
  type: 'DAY_OFF',
  fromDate: '2027-01-10',
  toDate: '2027-01-20',
  slots: [],
  createdAt: '2026-12-01T08:00:00.000Z',
  ...overrides,
});
const MORNING = absence({
  groupId: 'g2',
  type: 'CUSTOM_HOURS',
  fromDate: '2027-01-05',
  toDate: '2027-01-05',
  slots: [{ start: '06:00', end: '09:00' }],
});

describe('timeOffOverlap', () => {
  it('reads the Відсутності that stand there, and the dates they share with the new one', () => {
    const details = { dates: ['2027-01-15'], timeOff: [absence()] };

    expect(timeOffOverlap(new ApiError('TIME_OFF_OVERLAPS', 'x', 409, details))).toEqual(details);
  });

  it('is nothing for any other refusal', () => {
    expect(timeOffOverlap(new ApiError('TIME_OFF_HAS_APPOINTMENTS', 'x', 409))).toBeNull();
    expect(timeOffOverlap(new Error('x'))).toBeNull();
    expect(timeOffOverlap(null)).toBeNull();
  });
});

describe('nameAbsences', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  // «5 січ. 2027 р.» ends with a full stop, and so does the sentence the names stand at the end of.
  it('names one by its type, its hours and its period, without the full stop of the date', () => {
    expect(nameAbsences(i18n, [MORNING])).toBe('Особливі години 06:00 – 09:00, 5 січ. 2027 р');
    expect(nameAbsences(i18n, [absence()])).toBe('Відпустка, 10 січ. 2027 р. – 20 січ. 2027 р');
  });

  it('names every one of them, in the language of the panel', () => {
    i18n.setLanguage('ro');

    expect(nameAbsences(i18n, [MORNING, absence()])).toBe(
      'Ore speciale 06:00 – 09:00, 5 ian. 2027; Concediu, 10 ian. 2027 – 20 ian. 2027',
    );
  });
});
