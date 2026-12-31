import type {
  AppointmentDetails,
  AppointmentsDay,
  VenueAppointment,
} from '../../core/api/appointments.client';
import { takenInto } from '../../shared/appointments/appointment-interaction';

/**
 * The rows of a gathered day with what has changed in them since: each Запис read or answered in full
 * meanwhile, in the order it came.
 *
 * `builtAt` is the moment the gathering began to read. What had changed by then is in its rows
 * already, and maybe something newer with it, so they are left as gathered; a later change may have
 * been missed. Every change writes an `updatedAt`: without one there was none to miss.
 */
export function gatheredRows(
  { items, builtAt }: AppointmentsDay,
  changes: readonly AppointmentDetails[],
): VenueAppointment[] {
  const beganToRead = Date.parse(builtAt);
  return changes
    .filter(({ updatedAt }) => updatedAt !== null && Date.parse(updatedAt) >= beganToRead)
    .reduce((rows, change) => takenInto(rows, change, 'soonestFirst'), items);
}
