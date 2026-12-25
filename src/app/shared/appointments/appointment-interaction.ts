import { inject, Injectable, InjectionToken, type Provider } from '@angular/core';
import {
  catchError,
  map,
  mergeMap,
  type Observable,
  of,
  ReplaySubject,
  Subject,
  tap,
  throwError,
} from 'rxjs';
import { EDIT_CONFLICT_CODE } from '../../core/api/api-error';
import {
  type Appointment,
  APPOINTMENT_STALE_CODES,
  type AppointmentDetails,
  AppointmentsClient,
  type VenueAppointment,
} from '../../core/api/appointments.client';
import { type CardFailure, cardFailure, listLevel } from '../profile-card/card-lifetime';
import { LOADED_CARD } from '../profile-card/loaded-card';
import { readAnewOn } from '../read-anew';
import type { SentAction } from '../sent-action';
import { followedMove } from './followed-move';

/** What `EDIT_CONFLICT` is worded as once the changed Запис is shown. */
const SHOWN_CHANGED_WORDING = 'APPOINTMENT_CHANGED';

/** The Запис open in a list, as far as its read has got. */
export type OpenedAppointment = {
  appointmentId: string;
  /** The whole Запис; `null` while it is being read, and after the read failed. */
  details: AppointmentDetails | null;
  /**
   * Why this opening's read failed, or that the Запис was gone when it was read anew. The next
   * opening starts over with its own.
   */
  failure: CardFailure | null;
};

/**
 * How a list of Записи is read. Newest first is the order of a Клієнт's own list: a Запис still
 * «заброньовано» stands there by its start, any other by the moment it got its status.
 */
export type AppointmentOrder = 'soonestFirst' | 'newestFirst';

const APPOINTMENT_ORDER = new InjectionToken<AppointmentOrder>('The order of a list of Записи');

/** What a list of Записи provides: an `AppointmentInteraction` of its own, told the list's order. */
export const provideAppointmentInteraction = (order: AppointmentOrder): Provider[] => [
  AppointmentInteraction,
  { provide: APPOINTMENT_ORDER, useValue: order },
];

/**
 * One list of Записи and the one Запис open in it: which is open, the read of its details, and
 * where the answer of an action over it lands.
 *
 * The list keeps changing under a slow answer — another Запис is opened, the open one closed, the
 * filters changed — so every answer is bound to what asked for it:
 *
 * - A details read belongs to its opening. Opening another Запис, or closing this one, drops it:
 *   neither its answer nor its failure reaches the next opening, and a closed Запис stays closed.
 * - An action's answer belongs to the list it was taken in and to its own Запис. Its row takes it
 *   even if the row has been closed since, and the details take it while that Запис is the one
 *   open — never another's, and a closed one is not reopened for it. A new list shown since —
 *   another target, other filters — is left as it was read.
 * - A page appended to the list shown is the same list read further, not a new one, and so is the
 *   list read again (`refresh`): the open Запис stays open with its dialog, as long as the list has
 *   it, and an answer to an action taken before still lands.
 * - A refusal may say that the Запис is no longer as shown (`APPOINTMENT_STALE_CODES`). That one
 *   Запис is then read anew, once, and lands as an answer would.
 *
 * The row is redrawn from the Запис itself, on its opening too, and the list is not re-read for it:
 * under a «заброньовано» filter that would drop a Запис just cancelled from under its card. One that
 * has another start goes to its place among the rows shown (`inItsPlace`), also when it is out of the
 * period now, and the focus and the page follow it. Any other change leaves the row where it is. What
 * is read again is the number of future Записи, where the card states one: after an answer, and after
 * a refusal that shows the Запис changed, for either may be about a Запис still ahead.
 *
 * Whose Записи these are, how they are fetched and how their rows are printed is the list's own — a
 * venue's window, a Клієнт's history by cursor, a platform day or window; the list only says in
 * which order it is read (`provideAppointmentInteraction`), when it shows a new one and when it has
 * read the same one again. Provided by the list, so the actions under its open Запис reach it too; a
 * Запис's own reads and actions are addressed by its id alone, whichever list it was opened from.
 *
 * The binding is the request scope's (`RequestScope`): the list shown is a level inside the opening
 * of the card it sits on, and the open Запис a level inside the list.
 */
@Injectable()
export class AppointmentInteraction<R extends Appointment = Appointment> {
  private readonly client = inject(AppointmentsClient);
  private readonly order = inject(APPOINTMENT_ORDER);
  private readonly followMove = followedMove();
  /** The card the list is a tab of; none on the platform's own screen. */
  private readonly card = inject(LOADED_CARD, { optional: true });

  /** The list shown: a new one drops whatever the last one asked, its open Запис with it. */
  private readonly listScope = listLevel();
  /** The Запис open in it: opening another, or closing it, drops the read of its details. */
  private readonly openedScope = this.listScope.nested();

  private readonly shown = this.listScope.state<R[] | null>(null);
  private readonly openedNow = this.listScope.state<OpenedAppointment | null>(null);
  /** The Записи that have got another start in this list. */
  private readonly moved = this.listScope.state<ReadonlySet<string>>(new Set());

  /** The list as shown: what it was given, with every Запис read or answered in full since. */
  readonly rows = this.shown.asReadonly();
  /** The Запис open, or `null`. */
  readonly opened = this.openedNow.asReadonly();

  private readonly absorbed = new Subject<AppointmentDetails>();
  /**
   * Each Запис read or answered in full, as this list takes it in: for a screen that cuts its lists
   * from rows of its own, which would bring the old ones back with the next.
   */
  readonly takenIn = this.absorbed.asObservable();

  /**
   * A new list — `null` while it is being read. The open Запис closes, and nothing asked in the
   * last list reaches this one.
   */
  show(rows: R[] | null): void {
    this.listScope.renew();
    this.shown.set(rows);
  }

  /**
   * The list shown, read again as a whole. Not a new list (see above). The open Запис closes only if
   * it is not among the rows any more. If its details are shown, they are read once more, so that
   * they and the row say the same; a failure of that read changes nothing and is not told.
   */
  refresh(rows: R[]): void {
    const opened = this.opened();
    const shown = opened?.details;
    const isOpened = ({ appointmentId }: R): boolean => appointmentId === opened?.appointmentId;
    const before = this.shown()?.find(isOpened);
    const now = rows.find(isOpened);
    // Whichever rows change places, the browser takes the focus from those it moves in the page. The
    // page itself follows the open one only to another start.
    this.followMove({ pageFollows: !!now && now.startTime !== before?.startTime });
    this.shown.set(rows);
    if (!now) {
      this.close();
    } else if (shown) {
      this.openedScope.renew();
      this.openedScope.run(this.client.readAnew(shown.appointmentId), {
        next: (details) => {
          // The backend may still read the Запис as it was before an action it has just answered.
          if (!isOlder(details, shown)) {
            this.absorb(details);
          }
        },
      });
    }
  }

  /**
   * The list shown, read one page further — or its first page, on a list shown as `null` while it
   * was read. Not a new list (see above). A Запис moved or cancelled since may come again with
   * the page: it stays as it is shown. A moved one goes below the rows of the page that stand before
   * it.
   */
  append(rows: R[]): void {
    const shown = this.shown() ?? [];
    const known = new Set(shown.map(({ appointmentId }) => appointmentId));
    const further = rows.filter(({ appointmentId }) => !known.has(appointmentId));
    this.shown.set(
      shown
        .filter(({ appointmentId }) => this.moved().has(appointmentId))
        .reduce(
          (list, row) => {
            const placed = inItsPlace(row, list, this.order);
            return placed.indexOf(row) > list.indexOf(row) ? placed : list;
          },
          [...shown, ...further],
        ),
    );
  }

  /** Opens the Запис, or closes it if it is the one open. */
  toggle(appointmentId: string): void {
    if (this.isOpen(appointmentId)) {
      this.close();
    } else {
      this.open(appointmentId);
    }
  }

  isOpen(appointmentId: string): boolean {
    return this.opened()?.appointmentId === appointmentId;
  }

  /** Reads the open Запис again after its read failed, as if it were opened anew. */
  retry(): void {
    const opened = this.opened();
    if (opened) {
      this.open(opened.appointmentId);
    }
  }

  /**
   * Sends an action over a Запис of this list and takes in its answer — the whole Запис as the
   * action left it. The returned answer is the caller's to end its own wait on; the list takes it
   * in whether or not anyone still listens. After a refusal of a stale Запис it comes only once the
   * Запис has been read anew (`showAsItIs`), so that nothing goes again under the old `updatedAt`.
   */
  act(
    appointmentId: string,
    action: Observable<AppointmentDetails>,
    sent: SentAction,
  ): Observable<AppointmentDetails> {
    const answer = new ReplaySubject<AppointmentDetails>(1);
    const listLasts = this.listScope.thisOpening();
    const countAgain = (): void => this.card?.upcoming.readAgain();
    // Never dropped, not even with the tab: a change the backend was asked for is not undone by
    // leaving, and its refusal is still worded wherever the administrator is by then.
    action
      .pipe(
        tap(countAgain),
        readAnewOn(APPOINTMENT_STALE_CODES, (refusal) => {
          countAgain();
          return this.showAsItIs(appointmentId, listLasts).pipe(
            mergeMap((isShown) => {
              if (refusal.code === EDIT_CONFLICT_CODE) {
                sent.refuse(isShown ? SHOWN_CHANGED_WORDING : refusal.code);
              }
              return throwError(() => refusal);
            }),
          );
        }),
      )
      .subscribe(answer);
    // The list hears it first, and only while it is the list the action was taken in.
    this.listScope.run(answer, { next: (updated) => this.absorb(updated) });
    return answer.asObservable();
  }

  private open(appointmentId: string): void {
    this.openedScope.renew();
    this.openedNow.set({ appointmentId, details: null, failure: null });
    this.openedScope.run(this.client.details(appointmentId), {
      // Into the row too: the Запис may have changed since the list was read.
      next: (details) => this.absorb(details),
      // Including a Запис that has since vanished: the row says so instead of a toast.
      error: (error) => this.fail(appointmentId, cardFailure(error)),
    });
  }

  /**
   * Reads one Запис anew and takes it in, while the list it is asked for lasts. Answers whether it
   * is now shown as it is: not if the list has been read again since and has it no more. If the read
   * has failed, everything stays as it was, but for a Запис that is gone.
   */
  private showAsItIs(appointmentId: string, listLasts: () => boolean): Observable<boolean> {
    if (!listLasts()) {
      return of(false);
    }
    return this.client.readAnew(appointmentId).pipe(
      map((details) => {
        if (!listLasts()) {
          return false;
        }
        this.absorb(details);
        return !!this.shown()?.some((row) => row.appointmentId === appointmentId);
      }),
      catchError((error: unknown) => {
        if (listLasts() && this.isOpen(appointmentId) && cardFailure(error) === 'notFound') {
          this.fail(appointmentId, 'notFound');
        }
        return of(false);
      }),
    );
  }

  /** The open Запис cannot be shown. */
  private fail(appointmentId: string, failure: CardFailure): void {
    this.openedScope.renew();
    this.openedNow.set({ appointmentId, details: null, failure });
  }

  private close(): void {
    this.openedScope.renew();
    this.openedNow.set(null);
  }

  private absorb(updated: AppointmentDetails): void {
    const { appointmentId } = updated;
    const shown = this.shown();
    const place = shown?.findIndex((row) => row.appointmentId === appointmentId) ?? -1;
    if (shown && place >= 0) {
      const rows = takenInto(shown, updated, this.order);
      this.shown.set(rows);
      if (updated.startTime !== shown[place].startTime) {
        this.moved.update((moved) => new Set([...moved, appointmentId]));
        if (rows[place].appointmentId !== appointmentId) {
          this.followMove({ pageFollows: this.isOpen(appointmentId) });
        }
      }
    }
    if (this.isOpen(appointmentId)) {
      // The row and the details now say the same; a read still under way would part them again.
      this.openedScope.renew();
      this.openedNow.set({ appointmentId, details: updated, failure: null });
    }
    this.absorbed.next(updated);
  }
}

/**
 * The rows with a Запис read or answered in full taken in: its row redrawn, and in its place in the
 * order of the list if it has another start. One that is not among them changes nothing.
 */
export function takenInto<R extends Appointment>(
  rows: R[],
  updated: AppointmentDetails,
  order: AppointmentOrder,
): R[] {
  const before = rows.find(({ appointmentId }) => appointmentId === updated.appointmentId);
  if (!before) {
    return rows;
  }
  const row = { ...before, ...appointmentRowPatch(updated), ...venueRowPatch(before, updated) };
  const redrawn = rows.map((other) => (other === before ? row : other));
  return row.startTime === before.startTime ? redrawn : inItsPlace(row, redrawn, order);
}

const isBooked = ({ status }: Appointment): boolean => status === 'BOOKED';

/** Whether `one` is the Запис as it was before `other`. One without a date has never been changed. */
const isOlder = (one: AppointmentDetails, other: AppointmentDetails): boolean =>
  other.updatedAt !== null &&
  (one.updatedAt === null || Date.parse(one.updatedAt) < Date.parse(other.updatedAt));

/**
 * The rows with this one of them where its new start belongs: after the last that does not come
 * later in the order of the list. Newest first, only those still «заброньовано» say where: any other
 * stands by a moment that its row does not tell, and so does not leave its own place either.
 */
function inItsPlace<R extends Appointment>(moved: R, rows: R[], order: AppointmentOrder): R[] {
  const newestFirst = order === 'newestFirst';
  if (newestFirst && !isBooked(moved)) {
    return rows;
  }
  const start = Date.parse(moved.startTime);
  const comesBefore = (row: R): boolean =>
    newestFirst
      ? isBooked(row) && Date.parse(row.startTime) >= start
      : Date.parse(row.startTime) <= start;
  const others = rows.filter((row) => row !== moved);
  let place = others.length;
  while (place > 0 && !comesBefore(others[place - 1])) {
    place--;
  }
  return [...others.slice(0, place), moved, ...others.slice(place)];
}

/**
 * What a Запис read or answered in full says in its row: the card narrowed back down to the row's
 * fields. A field left out here is a cell that quietly stops updating.
 */
function appointmentRowPatch(details: AppointmentDetails): Partial<Appointment> {
  return {
    startTime: details.startTime,
    endTime: details.endTime,
    status: details.status,
    clientName: details.clientName,
    masterId: details.masterId,
    masterName: details.masterName,
    serviceNames: details.services.map((service) => service.name),
    totalPrice: details.totalPrice,
    currency: details.currency,
    isManual: details.isManual,
  };
}

/**
 * What it says besides in a row of a list that spans venues: the venue's clock and name. A Запис
 * stays at its Салон, and its row keeps the name that was recorded, as the list has it. One of a
 * Незалежний майстер moves venue with its Майстер, whose name is the venue's.
 */
function venueRowPatch(
  row: Appointment | VenueAppointment,
  { salonId, masterName, timezone }: AppointmentDetails,
): Partial<VenueAppointment> {
  if (!('venueName' in row)) {
    return {};
  }
  return salonId ? { timezone } : { timezone, venueName: masterName };
}
