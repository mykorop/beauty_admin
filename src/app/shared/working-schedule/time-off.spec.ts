import { ApiError } from '../../core/api/api-error';
import {
  buildTimeOff,
  formatPeriod,
  isTimeOffTyped,
  lastDateAllowed,
  timeOffIssue,
  timeOffTypeKey,
  type TimeOffFormValue,
} from './time-off';

const form = (overrides: Partial<TimeOffFormValue> = {}): TimeOffFormValue => ({
  type: 'DAY_OFF',
  fromDate: '2026-10-12',
  toDate: '2026-10-14',
  start: '10:00',
  end: '14:00',
  reason: '',
  ...overrides,
});

describe('Відсутність form', () => {
  it('builds a whole-day Відсутність without windows and without an empty reason', () => {
    expect(buildTimeOff(form({ reason: '  ' }))).toEqual({
      type: 'DAY_OFF',
      fromDate: '2026-10-12',
      toDate: '2026-10-14',
    });
  });

  it('builds особливі години with the one window still worked', () => {
    expect(buildTimeOff(form({ type: 'CUSTOM_HOURS', reason: ' Dentist ' }))).toEqual({
      type: 'CUSTOM_HOURS',
      fromDate: '2026-10-12',
      toDate: '2026-10-14',
      slots: [{ start: '10:00', end: '14:00' }],
      reason: 'Dentist',
    });
  });

  it('tells a form that says something from an empty one, whatever window it keeps', () => {
    const empty = form({ fromDate: '', toDate: '' });

    expect(isTimeOffTyped(empty)).toBeFalse();
    expect(isTimeOffTyped({ ...empty, start: '11:00', reason: ' ' })).toBeFalse();

    expect(isTimeOffTyped({ ...empty, type: 'CUSTOM_HOURS' })).toBeTrue();
    expect(isTimeOffTyped({ ...empty, fromDate: '2026-10-12' })).toBeTrue();
    expect(isTimeOffTyped({ ...empty, toDate: '2026-10-12' })).toBeTrue();
    expect(isTimeOffTyped({ ...empty, reason: 'Concediu' })).toBeTrue();
  });

  const day = (dayOfWeek: number, isOpen: boolean) => ({ dayOfWeek, isOpen, slots: [] });
  /** Mon–Fri. */
  const WEEK = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => day(dayOfWeek, dayOfWeek % 6 !== 0));
  const issue = (value: TimeOffFormValue, todayDate = '2026-10-01') =>
    timeOffIssue(value, todayDate, WEEK);

  it('finds nothing wrong with a range that started before today but has not ended', () => {
    expect(issue(form({ fromDate: '2026-10-01' }), '2026-10-13')).toBeNull();
  });

  (
    [
      ['no dates', form({ fromDate: '' }), 'timeOff.issue.dates'],
      ['a reversed range', form({ fromDate: '2026-10-15' }), 'timeOff.issue.reversed'],
      ['a range that already ended', form(), 'timeOff.issue.past'],
      ['more than 90 days', form({ toDate: '2027-01-10' }), 'timeOff.issue.tooLong'],
      [
        'a window that ends before it starts',
        form({ type: 'CUSTOM_HOURS', end: '09:00' }),
        'timeOff.issue.window',
      ],
    ] as const
  ).forEach(([label, value, key]) => {
    it(`names ${label}`, () => {
      expect(
        issue(value, label === 'a range that already ended' ? '2026-10-20' : '2026-10-01'),
      ).toBe(key);
    });
  });

  it('accepts exactly 90 days', () => {
    expect(issue(form({ fromDate: '2026-10-01', toDate: '2026-12-29' }))).toBeNull();
  });

  it('wants особливі години of an hour at least', () => {
    const custom = { type: 'CUSTOM_HOURS', start: '14:00' } as const;

    expect(issue(form({ ...custom, end: '14:59' }))).toBe('timeOff.issue.shortWindow');
    expect(issue(form({ ...custom, end: '15:00' }))).toBeNull();
  });

  it('wants особливі години to hold a day worked by the week, and lets a day off fall on any', () => {
    // 2026-10-17 is a Saturday.
    const weekend = { fromDate: '2026-10-17', toDate: '2026-10-18' };
    const fromFriday = { ...weekend, fromDate: '2026-10-16' };

    expect(issue(form({ type: 'CUSTOM_HOURS', ...weekend }))).toBe('timeOff.issue.noWorkedDay');
    expect(issue(form({ type: 'CUSTOM_HOURS', ...fromFriday }))).toBeNull();
    expect(issue(form(weekend))).toBeNull();
    // Any range of a week or more holds it, and nothing does in a week never set.
    const month = form({ type: 'CUSTOM_HOURS', toDate: '2026-11-12' });
    expect(timeOffIssue(month, '2026-10-01', [day(0, true)])).toBeNull();
    expect(timeOffIssue(month, '2026-10-01', [])).toBe('timeOff.issue.noWorkedDay');
  });

  it('ignores the window of a whole-day Відсутність', () => {
    expect(issue(form({ end: '09:00' }))).toBeNull();
  });
});

describe('lastDateAllowed', () => {
  const refusal = (details?: unknown) =>
    new ApiError('BOOKING_DATE_TOO_FAR', 'Date is too far ahead', 400, details);

  it('reads the last day a Відсутність may end on from the refusal', () => {
    expect(lastDateAllowed(refusal({ maxDate: '2027-12-24', maxForwardDays: 365 }))).toBe(
      '2027-12-24',
    );
  });

  it('is nothing when the refusal names no such day', () => {
    for (const details of [
      undefined,
      null,
      {},
      { maxDate: null },
      { maxDate: '' },
      { maxDate: 'soon' },
    ]) {
      expect(lastDateAllowed(refusal(details)))
        .withContext(JSON.stringify(details) ?? 'no details')
        .toBeNull();
    }
  });
});

describe('formatPeriod', () => {
  it('writes one day once and a range with both ends', () => {
    expect(formatPeriod('2026-10-12', '2026-10-12', 'en-GB')).toBe('12 Oct 2026');
    expect(formatPeriod('2026-10-12', '2026-10-14', 'en-GB')).toBe('12 Oct 2026 – 14 Oct 2026');
  });
});

describe('timeOffTypeKey', () => {
  const oneDay = { fromDate: '2026-10-12', toDate: '2026-10-12' };
  const days = { fromDate: '2026-10-12', toDate: '2026-10-14' };

  it('names a DAY_OFF of more than one day a Відпустка, as the business app does', () => {
    expect(timeOffTypeKey({ type: 'DAY_OFF', ...days })).toBe('timeOff.type.vacation');
  });

  // The business app's «Відпустка» tab files a Відпустка of one day as a DAY_OFF it marks, since
  // its span alone would read as a Вихідний.
  it('names a one-day DAY_OFF marked isVacation a Відпустка', () => {
    expect(timeOffTypeKey({ type: 'DAY_OFF', ...oneDay, isVacation: true })).toBe(
      'timeOff.type.vacation',
    );
  });

  it('names a one-day DAY_OFF without the mark a Вихідний, and the other types by their type', () => {
    expect(timeOffTypeKey({ type: 'DAY_OFF', ...oneDay })).toBe('timeOff.type.DAY_OFF');
    expect(timeOffTypeKey({ type: 'DAY_OFF', ...oneDay, isVacation: false })).toBe(
      'timeOff.type.DAY_OFF',
    );
    expect(timeOffTypeKey({ type: 'BLOCKED', ...days, isVacation: true })).toBe(
      'timeOff.type.BLOCKED',
    );
    expect(timeOffTypeKey({ type: 'CUSTOM_HOURS', ...days })).toBe('timeOff.type.CUSTOM_HOURS');
  });
});
