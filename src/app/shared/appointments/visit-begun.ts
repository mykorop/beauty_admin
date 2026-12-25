import { computed, effect, signal, type Signal } from '@angular/core';
import type { Appointment } from '../../core/api/appointments.client';

/**
 * How long the clock may go unread while a visit is awaited. A timer of the browser stands still
 * while the computer sleeps, and cannot be set further than 24 days ahead.
 */
const LONGEST_WAIT_MS = 60_000;

/**
 * Whether the visit of a Запис has begun by its booked start, from which on the backend takes
 * «завершено» and «не з'явився», with no upper limit. Instants compare regardless of zone. A start
 * that cannot be read holds nothing back, as on the backend.
 */
export function hasBegun({ startTime }: Pick<Appointment, 'startTime'>, now: number): boolean {
  return !(Date.parse(startTime) > now);
}

/**
 * The same of the Запис shown, true by itself once the start comes: its details may stay open over
 * it. The clock is read anew whenever the Запис is, and at the start.
 *
 * Made in the injection context of the details, and ends with them.
 */
export function watchBegun(shown: () => Pick<Appointment, 'startTime'>): Signal<boolean> {
  const now = signal(Date.now());

  effect((onCleanup) => {
    const appointment = shown();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = (): void => {
      const at = Date.now();
      now.set(at);
      if (!hasBegun(appointment, at)) {
        const ahead = Date.parse(appointment.startTime) - at;
        timer = setTimeout(look, Math.min(ahead, LONGEST_WAIT_MS));
      }
    };
    look();
    onCleanup(() => clearTimeout(timer));
  });

  return computed(() => hasBegun(shown(), now()));
}
