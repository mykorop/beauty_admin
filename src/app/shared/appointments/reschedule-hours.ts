import { ApiError, BOOKING_DATE_TOO_FAR_CODE } from '../../core/api/api-error';
import type {
  AppointmentDetails,
  AvailableSlot,
  SlotStatus,
} from '../../core/api/appointments.client';
import { lastDateAllowed } from '../working-schedule/time-off';

/** Why «Перенести Запис» has no hours of a day to show. */
export type NoHours =
  /** The day is over on the venue's clock. */
  | { reason: 'passed' }
  /** Past the backend's limit, whose last day is `lastDay`; `null` when the refusal names none. */
  | { reason: 'tooFar'; lastDay: string | null }
  /** The Запис is no more, or the Салон or the Майстер it was made with. */
  | { reason: 'gone' }
  /** The hours were not read: the only case where asking again may help. */
  | { reason: 'failed' };

/** What the refusal of a read of the hours says of the day. */
export function noHoursAfter(refusal: unknown): NoHours {
  if (refusal instanceof ApiError) {
    if (refusal.code === BOOKING_DATE_TOO_FAR_CODE) {
      return { reason: 'tooFar', lastDay: lastDateAllowed(refusal) };
    }
    if (refusal.code === 'NOT_FOUND') {
      return { reason: 'gone' };
    }
  }
  return { reason: 'failed' };
}

/**
 * The length the hours were counted for. An old Запис has no total of its own, which comes as 0: the
 * backend then goes by its послуги, or by its start and end, and so does this.
 */
export function visitMinutes({
  totalDurationMinutes,
  services,
  startTime,
  endTime,
}: AppointmentDetails): number {
  return (
    totalDurationMinutes ||
    services.reduce((total, { durationMinutes }) => total + durationMinutes, 0) ||
    Math.round((Date.parse(endTime) - Date.parse(startTime)) / 60_000)
  );
}

/** How an hour of the grid is offered: `now` is the one the Запис already stands on. */
export type HourState = SlotStatus | 'now';

/**
 * The backend offers the present hour as a free one, since the Запис is left out of the day it is
 * moved within, and then refuses a move to it. Instants are compared, not their texts.
 */
export function hourState({ startAtUtc, status }: AvailableSlot, startTime: string): HourState {
  return Date.parse(startAtUtc) === Date.parse(startTime) ? 'now' : status;
}
