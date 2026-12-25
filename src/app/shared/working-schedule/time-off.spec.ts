import { ApiError } from '../../core/api/api-error';
import {
  buildTimeOff,
  formatPeriod,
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

  it('finds nothing wrong with a range that started before today but has not ended', () => {
    expect(timeOffIssue(form({ fromDate: '2026-10-01' }), '2026-10-13')).toBeNull();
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
  ).forEach(([label, value, issue]) => {
    it(`names ${label}`, () => {
      expect(
        timeOffIssue(value, label === 'a range that already ended' ? '2026-10-20' : '2026-10-01'),
      ).toBe(issue);
    });
  });

  it('accepts exactly 90 days', () => {
    expect(
      timeOffIssue(form({ fromDate: '2026-10-01', toDate: '2026-12-29' }), '2026-10-01'),
    ).toBeNull();
  });

  it('ignores the window of a whole-day Відсутність', () => {
    expect(timeOffIssue(form({ end: '09:00' }), '2026-10-01')).toBeNull();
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
