import type { ApiError } from '../../core/api/api-error';
import type {
  DayHours,
  TimeOffGroup,
  TimeOffRequest,
  TimeOffType,
} from '../../core/api/master-schedule.model';
import type { TranslationKey } from '../../i18n/translations';
import { MAX_TIME_OFF_DAYS, MIN_WORKING_SLOT_MINUTES } from '../field-limits';
import { formatSlots, toMinutes } from './week-hours';

/**
 * What the form offers: only choices that differ in effect. A `BLOCKED` closes whole days exactly
 * like a `DAY_OFF`, so it is shown wherever one is stored but never filed.
 */
export const OFFERED_TIME_OFF_TYPES = [
  'DAY_OFF',
  'CUSTOM_HOURS',
] as const satisfies readonly TimeOffType[];

export type OfferedTimeOffType = (typeof OFFERED_TIME_OFF_TYPES)[number];

export const TIME_OFF_TYPE_KEYS: Record<TimeOffType, TranslationKey> = {
  DAY_OFF: 'timeOff.type.DAY_OFF',
  CUSTOM_HOURS: 'timeOff.type.CUSTOM_HOURS',
  BLOCKED: 'timeOff.type.BLOCKED',
};

/**
 * How a Відсутність is named — on the tab's list and in the Журнал дій alike — as the business app
 * names it (its `timeOffTypeKey`): by its type, except a `DAY_OFF` that is a Відпустка, by its span
 * (more than one day) or, for one day, by the mark the business app's Відпустка tab files it with
 * (`isVacation`).
 */
export function timeOffTypeKey(
  group: Pick<TimeOffGroup, 'type' | 'fromDate' | 'toDate' | 'isVacation'>,
): TranslationKey {
  return group.type === 'DAY_OFF' && (group.isVacation || group.fromDate !== group.toDate)
    ? 'timeOff.type.vacation'
    : TIME_OFF_TYPE_KEYS[group.type];
}

/** The hours still worked, of особливі години only: every other Відсутність closes whole days. */
export const timeOffHours = ({
  type,
  slots,
}: Pick<TimeOffGroup, 'type' | 'slots'>): string | null =>
  type === 'CUSTOM_HOURS' && slots.length > 0 ? formatSlots(slots) : null;

/** `start` / `end` — the window still worked; they only count for особливі години. */
export type TimeOffFormValue = {
  type: OfferedTimeOffType;
  fromDate: string;
  toDate: string;
  start: string;
  end: string;
  reason: string;
};

/**
 * Whether the form differs from an empty one. The window does not count: it is used with особливі
 * години only, and choosing that type is a difference already.
 */
export const isTimeOffTyped = ({ type, fromDate, toDate, reason }: TimeOffFormValue): boolean =>
  type !== 'DAY_OFF' || fromDate !== '' || toDate !== '' || reason.trim() !== '';

const DAY_MS = 86_400_000;
const toUtc = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** Whether a date of the range falls on a weekday the Майстер works, by his week alone. */
function holdsWorkedDay(
  { fromDate, toDate }: TimeOffFormValue,
  weeklyHours: readonly DayHours[],
): boolean {
  const worked = new Set(weeklyHours.flatMap((day) => (day.isOpen ? [day.dayOfWeek] : [])));
  const from = toUtc(fromDate);
  const days = (toUtc(toDate) - from) / DAY_MS + 1;
  return Array.from({ length: Math.min(days, 7) }, (_, day) => from + day * DAY_MS).some((date) =>
    worked.has(new Date(date).getUTCDay()),
  );
}

/** Особливі години only shorten a day: there has to be one he works, and an hour left of it. */
function customHoursIssue(
  value: TimeOffFormValue,
  weeklyHours: readonly DayHours[],
): TranslationKey | null {
  if (!holdsWorkedDay(value, weeklyHours)) {
    return 'timeOff.issue.noWorkedDay';
  }
  if (!value.start || !value.end || value.start >= value.end) {
    return 'timeOff.issue.window';
  }
  return toMinutes(value.end) - toMinutes(value.start) < MIN_WORKING_SLOT_MINUTES
    ? 'timeOff.issue.shortWindow'
    : null;
}

/**
 * What the domain would refuse, worded before the request is sent. `todayDate` is the venue's: a
 * range may start in the past, but not end there. `weeklyHours` is the stored week of the Майстер.
 */
export function timeOffIssue(
  value: TimeOffFormValue,
  todayDate: string,
  weeklyHours: readonly DayHours[],
): TranslationKey | null {
  if (!value.fromDate || !value.toDate) {
    return 'timeOff.issue.dates';
  }
  if (value.fromDate > value.toDate) {
    return 'timeOff.issue.reversed';
  }
  if (value.toDate < todayDate) {
    return 'timeOff.issue.past';
  }
  if ((toUtc(value.toDate) - toUtc(value.fromDate)) / DAY_MS + 1 > MAX_TIME_OFF_DAYS) {
    return 'timeOff.issue.tooLong';
  }
  if (value.type === 'CUSTOM_HOURS') {
    return customHoursIssue(value, weeklyHours);
  }
  return null;
}

/**
 * The last day a Відсутність may end on, or a Запис be moved to, as a `BOOKING_DATE_TOO_FAR` names
 * it, or `null` when it names none. The limit is the backend's alone: nothing checks it beforehand.
 */
export function lastDateAllowed(refusal: ApiError): string | null {
  const maxDate = (refusal.details as { maxDate?: unknown } | null | undefined)?.maxDate;
  return typeof maxDate === 'string' && !Number.isNaN(toUtc(maxDate)) ? maxDate : null;
}

export function buildTimeOff(value: TimeOffFormValue): TimeOffRequest {
  const reason = value.reason.trim();
  return {
    type: value.type,
    fromDate: value.fromDate,
    toDate: value.toDate,
    ...(value.type === 'CUSTOM_HOURS' ? { slots: [{ start: value.start, end: value.end }] } : {}),
    ...(reason ? { reason } : {}),
  };
}

/** A calendar date (`YYYY-MM-DD`) in words; it has no zone, so it is read and written in UTC. */
export function formatCalendarDate(date: string, locale: string): string {
  const utc = toUtc(date);
  return Number.isNaN(utc)
    ? date
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(utc),
      );
}

/** The period of a Відсутність: one day once, a range with both ends. */
export function formatPeriod(fromDate: string, toDate: string, locale: string): string {
  const from = formatCalendarDate(fromDate, locale);
  return fromDate === toDate ? from : `${from} – ${formatCalendarDate(toDate, locale)}`;
}
