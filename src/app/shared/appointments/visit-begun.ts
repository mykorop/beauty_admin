import type { Appointment } from '../../core/api/appointments.client';

/**
 * Whether the visit of a Запис has begun by its booked start, from which on the backend takes
 * «завершено» and «не з'явився», with no upper limit. Instants compare regardless of zone. A start
 * that cannot be read holds nothing back, as on the backend.
 */
export function hasBegun({ startTime }: Pick<Appointment, 'startTime'>, now: number): boolean {
  return !(Date.parse(startTime) > now);
}
