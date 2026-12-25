import { ApiError, MASTER_HAS_ACTIVE_APPOINTMENTS_CODE } from '../../core/api/api-error';
import { type AppointmentFilters, clampEnd } from '../../shared/appointments/appointment-filters';
import { venueDate } from '../../shared/venue-date';
import { formatCalendarDate } from '../../shared/working-schedule/time-off';

/** How many days the sentence names; «…» stands for the rest. */
const DAYS_NAMED = 5;

/** Whether a removal from the Ростер was refused because the Майстер has active Записи in the Салон. */
export const isOverActiveAppointments = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.code === MASTER_HAS_ACTIVE_APPOINTMENTS_CODE;

/** The active Записи that a refused removal from the Ростер names. */
export type ActiveAppointments = {
  /** All of them; the refusal lists only the soonest, 50 at most. */
  count: number;
  /** The days the listed ones start on, on the clock of the Салон: each once, soonest first. */
  days: string[];
};

type RefusalDetails = {
  appointmentCount: number;
  appointments: { startAtUtc: string }[];
  timezone: string;
};

/**
 * What stands in the way of a removal from the Ростер. `null` when the refusal does not name it: an
 * older admin-api sends no `details`, and a Запис whose start cannot be read is counted but not
 * listed. Unlike the refusals of `appointmentsConflict` this one cannot be confirmed: the Записи are
 * to be cancelled first.
 */
export function activeAppointments({ details }: ApiError): ActiveAppointments | null {
  const {
    appointmentCount: count,
    appointments = [],
    timezone,
  } = (details ?? {}) as Partial<RefusalDetails>;
  if (!count || !timezone) {
    return null;
  }
  const days = appointments
    .map(({ startAtUtc }) => venueDate(startAtUtc, timezone))
    .filter((day) => day !== null);
  return days.length > 0 ? { count, days: [...new Set(days)] } : null;
}

/**
 * The filters «Записи» opens with on those `days`. A period wider than the backend answers ends
 * earlier: what stands beyond it is named by the next refusal.
 */
export function activeAppointmentsFilters(days: string[]): AppointmentFilters {
  const from = days[0];
  const to = clampEnd(from, days[days.length - 1]);
  return { from, to, status: 'BOOKED', masterId: null };
}

/** The days as the sentence names them. */
export function nameDays(days: string[], locale: string): string {
  const named = days.slice(0, DAYS_NAMED).map((day) => formatCalendarDate(day, locale));
  return [...named, ...(days.length > DAYS_NAMED ? ['…'] : [])].join(', ');
}
