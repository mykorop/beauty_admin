import { computed, inject, linkedSignal, type Signal } from '@angular/core';
import { AppointmentsClient } from '../../core/api/appointments.client';
import { actionLevel } from '../profile-card/card-lifetime';
import type { CardScope } from '../profile-card/card-scope';

/** How many Записи a profile still has ahead of it, as the dialogs and the banner of its card state it. */
export type UpcomingCount = {
  /**
   * The number read just then, for a decision to rest on: `null` while it is being read, and when it
   * could not be. Neither of them is a 0, and whoever states the number says which one it is.
   */
  readonly known: Signal<number | null>;
  /** The last number that came, kept while a new one is read; `null` before the first, and after a failure. */
  readonly last: Signal<number | null>;
  /** The number could not be read, and none has come since, whether or not it is being read again. */
  readonly failed: Signal<boolean>;
  readonly reading: Signal<boolean>;
  /** Reads the number again; an answer still on its way is dropped for the new one. */
  read(): void;
  /** The number an action has just answered with: newer than any read sent before it. */
  set(count: number): void;
};

/**
 * The number changes behind the panel, as Клієнти book and cancel, so it is not kept for later: it is
 * read anew whenever something is about to state it, and only then. A card opened to read a Каталог
 * does not pay for a query over a year of bookings it will not print.
 *
 * Bound to the opening of the card, as the actions the number stands beside (`actionLevel`). Made in
 * an injection context.
 */
export function upcomingCount(scope: Signal<CardScope>): UpcomingCount {
  const client = inject(AppointmentsClient);
  const level = actionLevel();
  /** One read at a time. */
  const reads = level.nested();
  const last = level.state<number | null>(null);
  const failed = level.state(false);
  const reading = reads.state(false);

  const take = (count: number): void => {
    last.set(count);
    failed.set(false);
  };

  return {
    known: computed(() => (reading() ? null : last())),
    last: last.asReadonly(),
    failed: failed.asReadonly(),
    reading: reading.asReadonly(),
    read: () => {
      reads.renew();
      reading.set(true);
      reads.run(client.upcomingCount(scope()), {
        next: ({ count }) => take(count),
        // The interceptor has already worded the refusal, but not what is missing because of it.
        error: () => {
          last.set(null);
          failed.set(true);
        },
        done: () => reading.set(false),
      });
    },
    set: (count) => {
      reads.renew();
      take(count);
    },
  };
}

/** What the number says at one moment. */
type Stated = {
  known: number | null;
  last: number | null;
  failed: boolean;
  reading: boolean;
};

/**
 * The number as a dialog states it: `upcoming` itself while the dialog is `open`, and what it stated
 * last once it closes. The answer it closes on changes the number, or has it read again, while the
 * dialog is still fading out, and it goes with the words it was confirmed with.
 */
export function upcomingInDialog(upcoming: UpcomingCount, open: () => boolean): UpcomingCount {
  const stated = linkedSignal<{ open: boolean; now: Stated }, Stated>({
    source: () => ({
      open: open(),
      now: {
        known: upcoming.known(),
        last: upcoming.last(),
        failed: upcoming.failed(),
        reading: upcoming.reading(),
      },
    }),
    computation: ({ open, now }, before) => (open || !before ? now : before.value),
  });
  return {
    known: computed(() => stated().known),
    last: computed(() => stated().last),
    failed: computed(() => stated().failed),
    reading: computed(() => stated().reading),
    read: upcoming.read,
    set: upcoming.set,
  };
}
