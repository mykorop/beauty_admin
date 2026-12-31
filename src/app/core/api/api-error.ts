/**
 * A refusal from `admin-api`, or a request that got no answer dressed as one: status 0, with the
 * code `NETWORK_ERROR`, or `INTERNAL_SERVER_ERROR` when Cognito failed to renew the token.
 */
export class ApiError extends Error {
  constructor(
    /** The backend's stable `error.code`; what the UI translates and what callers branch on. */
    readonly code: string,
    /** The backend's English message — for logs, never for the screen. */
    message: string,
    readonly status: number,
    readonly details?: unknown,
    /**
     * The answer to a write was lost, or API Gateway stopped waiting for it: the change may be stored
     * all the same. `false` when nothing was sent, and for a request that changes nothing.
     */
    readonly mayBeDone = false,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const NETWORK_ERROR_CODE = 'NETWORK_ERROR';

/** The record changed after the form was opened; every edit form answers it by offering a reload. */
export const EDIT_CONFLICT_CODE = 'EDIT_CONFLICT';

/** The profile is active: there is no Блокування to lift, and its future Записи stand. */
export const PROFILE_NOT_BLOCKED_CODE = 'PROFILE_NOT_BLOCKED';

/** The proposal of a new Комісія to be taken back was made by somebody else, or waits no more. */
export const COMMISSION_PROPOSAL_CHANGED_CODE = 'COMMISSION_PROPOSAL_CHANGED';

export const VALIDATION_ERROR_CODE = 'VALIDATION_ERROR';

/**
 * A Майстер салону cannot be taken off the Ростер while he has active Записи in that Салон; `details`
 * counts them and lists the soonest, and they are to be cancelled first.
 */
export const MASTER_HAS_ACTIVE_APPOINTMENTS_CODE = 'MASTER_HAS_ACTIVE_APPOINTMENTS';

/** New Години роботи would leave a Майстер салону working outside them; `details.masters` names them. */
export const ROSTER_HOURS_OUTSIDE_SALON_HOURS_CODE = 'ROSTER_HOURS_OUTSIDE_SALON_HOURS';

/** A Майстер салону's week would stick out of the Години роботи of his Салон; `details` names the day. */
export const MASTER_HOURS_OUTSIDE_SALON_HOURS_CODE = 'MASTER_HOURS_OUTSIDE_SALON_HOURS';

/** Live Записи stand inside a Відсутність; `details` names the days, and the same request confirms it. */
export const TIME_OFF_HAS_APPOINTMENTS_CODE = 'TIME_OFF_HAS_APPOINTMENTS';

/**
 * Another Відсутність holds dates of a new one; `details` names each one there and the shared dates,
 * and the same request confirms it by their `groupId`s. It comes before the one about Записи.
 */
export const TIME_OFF_OVERLAPS_CODE = 'TIME_OFF_OVERLAPS';

/** A date is further ahead than a business may plan; `details.maxDate` is the last one it may take. */
export const BOOKING_DATE_TOO_FAR_CODE = 'BOOKING_DATE_TOO_FAR';

/**
 * Live Записи would no longer fit a new week or Години роботи — for Години роботи, those of any
 * Майстер on the Ростер. `details` is shaped as for a Відсутність, and the same request confirms it.
 * The backend does not yet check a Ротація against Записи; its section already answers the refusal
 * so it needs nothing the day the backend starts sending it there.
 */
export const SCHEDULE_CHANGE_HAS_APPOINTMENTS_CODE = 'SCHEDULE_CHANGE_HAS_APPOINTMENTS';

/**
 * Refusals of a weekly-hours save the editor words itself: a week changed since the editor was
 * filled, the broken rule their `details` carry, rule by rule, or the Записи in the way. The clients
 * leave them to the caller instead of a toast.
 */
export const HOURS_REFUSAL_CODES: readonly string[] = [
  EDIT_CONFLICT_CODE,
  VALIDATION_ERROR_CODE,
  ROSTER_HOURS_OUTSIDE_SALON_HOURS_CODE,
  MASTER_HOURS_OUTSIDE_SALON_HOURS_CODE,
  SCHEDULE_CHANGE_HAS_APPOINTMENTS_CODE,
];

/**
 * Refusals of a Ротація its form words itself: one changed since the form was filled, or the Записи
 * the new cycle would leave standing.
 */
export const ROTATION_REFUSAL_CODES: readonly string[] = [
  EDIT_CONFLICT_CODE,
  SCHEDULE_CHANGE_HAS_APPOINTMENTS_CODE,
];

/**
 * Refusals of a Відсутність its form words itself: what is in the way, the window that sticks out,
 * or the last day it may end on.
 */
export const TIME_OFF_REFUSAL_CODES: readonly string[] = [
  TIME_OFF_OVERLAPS_CODE,
  TIME_OFF_HAS_APPOINTMENTS_CODE,
  MASTER_HOURS_OUTSIDE_SALON_HOURS_CODE,
  BOOKING_DATE_TOO_FAR_CODE,
];

/** Whether a request was refused, and with this code. */
export function refusedWith(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}
