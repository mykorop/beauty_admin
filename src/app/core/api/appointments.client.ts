import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CardScope } from '../../shared/profile-card/card-scope';
import type { ProfileStatus } from '../../shared/profile-status';
import { adminApiUrl, salonPath } from './admin-api-url';
import { CHANGES_NOTHING, SILENT_ERROR_CODES } from './admin-api.interceptor';
import {
  BOOKING_DATE_TOO_FAR_CODE,
  EDIT_CONFLICT_CODE,
  PROFILE_NOT_BLOCKED_CODE,
  VALIDATION_ERROR_CODE,
} from './api-error';
import type { TableRun } from './table-run.model';

/** The four states of a Запис, as the business apps write them. */
export const APPOINTMENT_STATUSES = ['BOOKED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_STATUS_SEVERITY: Record<AppointmentStatus, 'info' | 'success' | 'secondary' | 'danger'> = {
  BOOKED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'secondary',
  NO_SHOW: 'danger',
};

/** One Запис as the table of the Записи tab reads it. */
export type Appointment = {
  appointmentId: string;
  /** UTC instants; every screen prints them on the venue's clock, never the browser's. */
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  clientName: string;
  masterId: string;
  masterName: string;
  /** `null` for a Запис a Незалежний майстер took: there is no Салон behind it. */
  salonId: string | null;
  serviceNames: string[];
  totalPrice: number;
  currency: string;
  /** Ручний запис — created by the business, the only kind allowed outside the Робочий графік. */
  isManual: boolean;
};

/**
 * One Запис of a list that spans venues — a Клієнт's feed, the наскрізний список. The venue's name
 * and clock travel **on the row**, not on the page the way a card's Записи tab carries them: such a
 * list has no one venue whose clock it could be printed on.
 */
export type VenueAppointment = Appointment & {
  /** The Салон's name, or the Незалежний майстер's own — as the Запис recorded it. */
  venueName: string;
  timezone: string;
};

/** The window as it was answered, and the clock it was cut on — the venue's. */
export type AppointmentsPage = { timezone: string; items: Appointment[] };

export type AppointmentService = {
  serviceId: string;
  name: string;
  durationMinutes: number;
  price: number;
};

/** Everything the card of one Запис shows — what a disputed booking is read for. */
export type AppointmentDetails = Appointment & {
  timezone: string;
  /** `null` for a walk-in: the phone number belongs to nobody with an account. */
  clientId: string | null;
  clientPhone: string;
  /**
   * The state of the Клієнт now, not on the day of the Запис. `null` for a walk-in and where it could
   * not be read: unknown, as it is without the field, which an older `admin-api` does not answer.
   */
  clientStatus?: ProfileStatus | null;
  salonName: string | null;
  /**
   * The state of the Місце the Запис was made in — its Салон, or the Незалежний майстер who took
   * it — which decides what may be done over it (`AppointmentActions`). `null` when the venue is
   * gone: an unknown state, never a healthy-looking one.
   */
  venueStatus: ProfileStatus | null;
  services: AppointmentService[];
  totalDurationMinutes: number;
  notes: string | null;
  /** The clock every action over this Запис carries back — see `SeenAt`. */
  updatedAt: string | null;
};

/**
 * The three states the panel may move a Запис into. «Заброньовано» is absent on purpose, as it is
 * on the backend: the platform un-cancels nothing.
 */
export const APPOINTMENT_ACTION_STATUSES = ['CANCELLED', 'COMPLETED', 'NO_SHOW'] as const;
export type AppointmentActionStatus = (typeof APPOINTMENT_ACTION_STATUSES)[number];

/**
 * The clock the card showed, carried by every action: if the Запис has moved since — the Клієнт
 * cancelled it, the Салон shifted it — the backend refuses with `EDIT_CONFLICT` instead of
 * overwriting. `null` is a value, not a missing field: a Запис written before the attribute
 * existed has none, and the guard then demands it still be absent.
 */
export type SeenAt = { updatedAt: string | null };

/** Скасування needs a reason; closing a visit that happened may carry one. */
export type AppointmentStatusChange = SeenAt & {
  status: AppointmentActionStatus;
  reason?: string;
};

/** A перенесення: a new start on the venue's clock, and why. Nothing else moves. */
export type AppointmentRescheduleRequest = SeenAt & { startDateTime: string; reason?: string };

/**
 * One candidate start in the Майстер's day. `available` is the only selectable one — `booked` is
 * an hour already taken, `too_short` one where this Запис would run into the next.
 */
export type SlotStatus = 'available' | 'booked' | 'too_short';

export type AvailableSlot = {
  date: string;
  /** Venue-local `HH:mm` — what the button shows. */
  localTime: string;
  /** The instant the перенесення is asked for. */
  startAtUtc: string;
  utcOffset: string;
  status: SlotStatus;
};

/**
 * The day the reschedule dialog draws. The backend also answers with `bookedBlocks`,
 * `workingWindows` and `workingDayStatus` — the business apps' calendars render those — but this
 * dialog offers a list of hours, and a field declared here that nothing reads would be a promise
 * about the screen that isn't true.
 */
export type AvailableSlotsPage = {
  slotOptions: AvailableSlot[];
  timezone: string;
};

/**
 * «N майбутніх Записів» — the one number the warning on a Видалений or Заблокований card shows, and
 * the one the Блокування dialog states before it asks for anything.
 */
export type UpcomingAppointments = { count: number };

/**
 * What a масове скасування did. `remaining` is the number that answers «did it finish?»: the Записи
 * the backend refused plus whatever its per-call cap left behind. The action is idempotent, so a
 * `remaining` above zero is an invitation to press the button again, not a failure.
 */
export type BulkCancelResult = { cancelled: number; failed: number; remaining: number };

/**
 * The наскрізний список narrowed to a Салон, a Майстер or a Клієнт — at least one of them, always:
 * with nobody named the question is the whole platform, which is a day's gathering, not this read.
 * The window's days are the platform's.
 */
export type PlatformAppointmentQuery = {
  from: string;
  to: string;
  salonId?: string;
  masterId?: string;
  clientId?: string;
  status?: AppointmentStatus;
};

/**
 * Every Запис of one day of the platform, as the last gathering of that day found them — soonest
 * first. `builtAt` is when the table was read: a Запис made or moved since is not here.
 */
export type AppointmentsDay = {
  runId: string;
  date: string;
  builtAt: string;
  timeZone: string;
  scannedItems: number;
  items: VenueAppointment[];
};

/** The latest gathering of a day and its latest result — independent, as the dashboard's are. */
export type AppointmentsDayState = { run: TableRun | null; result: AppointmentsDay | null };

/** What the backend is asked for: the window is never optional, and `masterId` narrows a Салон's list. */
export type AppointmentQuery = {
  from: string;
  to: string;
  status?: AppointmentStatus;
  masterId?: string;
};

/**
 * Refusals of an action over a Запис that say it, or its Місце, is no longer as the panel shows it:
 * changed, closed or gone since it was read.
 */
export const APPOINTMENT_STALE_CODES: readonly string[] = [
  EDIT_CONFLICT_CODE,
  'APPOINTMENT_ALREADY_CANCELLED',
  'APPOINTMENT_NOT_CANCELLABLE',
  'APPOINTMENT_STATUS_TRANSITION_NOT_ALLOWED',
  'APPOINTMENT_NOT_RESCHEDULABLE',
  'SALON_DELETED',
  'MASTER_DELETED',
  'NOT_FOUND',
];

/** Refusals of a перенесення that say the hours it was picked from are out of date. */
export const HOURS_STALE_CODES: readonly string[] = [
  'SLOT_UNAVAILABLE',
  'OUTSIDE_WORKING_HOURS',
  'APPOINTMENT_IN_THE_PAST',
];

/** `EDIT_CONFLICT` is left to the caller, which reads the Запис anew before it words it. */
const conflictUnsaid = (context = new HttpContext()): HttpContext =>
  context.set(SILENT_ERROR_CODES, [EDIT_CONFLICT_CODE]);

const params = (query: AppointmentQuery): Record<string, string> => ({
  from: query.from,
  to: query.to,
  ...(query.status ? { status: query.status } : {}),
  ...(query.masterId ? { masterId: query.masterId } : {}),
});

/**
 * Записи as the panel reads and acts on them. There is deliberately nothing here that **creates**
 * one: the platform never books instead of the business, and the backend has no endpoint for it
 * either. What it does have is the three actions over a Запис that already exists.
 */
@Injectable({ providedIn: 'root' })
export class AppointmentsClient {
  private readonly http = inject(HttpClient);

  /**
   * Записи of the profile a card is open on, in the window asked. A Салон's are every Майстер of the
   * Ростер — the ones who left included — and `masterId` narrows them to one; a Незалежний майстер's
   * are the ones he took on his own. A Майстер салону's are his Салон's, narrowed to him: it is the
   * Салон that answers for them, on its clock, and `/admin/masters/{masterId}/appointments` is a
   * Незалежний майстер's address, which refuses him.
   */
  list(scope: CardScope, query: AppointmentQuery): Observable<AppointmentsPage> {
    const through = scope.capabilities.appointmentsThroughSalon;
    return this.http.get<AppointmentsPage>(
      adminApiUrl(`${through ? salonPath(through.salonId) : scope.base}/appointments`),
      { params: params(through ? { ...query, masterId: through.masterId } : query) },
    );
  }

  /**
   * The наскрізний список narrowed to a Салон, a Майстер or a Клієнт: a read of that one's own
   * partition, answered at once.
   */
  platform(query: PlatformAppointmentQuery): Observable<{ items: VenueAppointment[] }> {
    return this.http.get<{ items: VenueAppointment[] }>(adminApiUrl('/admin/appointments'), {
      params: { ...query },
    });
  }

  /** The latest gathering of one day of the platform and what it found — what the page polls. */
  day(date: string): Observable<AppointmentsDayState> {
    return this.http.get<AppointmentsDayState>(adminApiUrl('/admin/appointments/day'), {
      params: { date },
    });
  }

  /**
   * Gathers every Запис of one day of the platform — a read of the whole table, done by a backend
   * worker — and answers with the run to follow. While that day is being gathered, the backend
   * hands back the run already under way.
   */
  startDay(date: string): Observable<TableRun> {
    return this.http.post<TableRun>(
      adminApiUrl('/admin/appointments/day'),
      { date },
      { context: new HttpContext().set(CHANGES_NOTHING, true) },
    );
  }

  /**
   * One Запис in full. A row that vanished between the list and the click is the tab's own message,
   * not a toast, so `NOT_FOUND` is left to the caller.
   */
  details(appointmentId: string): Observable<AppointmentDetails> {
    return this.http.get<AppointmentDetails>(
      adminApiUrl(`/admin/appointments/${encodeURIComponent(appointmentId)}`),
      { context: new HttpContext().set(SILENT_ERROR_CODES, ['NOT_FOUND']) },
    );
  }

  /**
   * The same read after a refused action, or of the open Запис once its list was read again. Its own
   * failure is not told: the refusal already is, and for the other nobody waits.
   */
  readAnew(appointmentId: string): Observable<AppointmentDetails> {
    return this.http.get<AppointmentDetails>(
      adminApiUrl(`/admin/appointments/${encodeURIComponent(appointmentId)}`),
      { context: new HttpContext().set(SILENT_ERROR_CODES, 'all') },
    );
  }

  /**
   * Скасовано / завершено / не з'явився. Answers with the whole Запис, so the row that asked can
   * redraw from the answer rather than from what it hoped the action did.
   */
  updateStatus(
    appointmentId: string,
    change: AppointmentStatusChange,
    context?: HttpContext,
  ): Observable<AppointmentDetails> {
    return this.http.patch<AppointmentDetails>(
      adminApiUrl(`/admin/appointments/${encodeURIComponent(appointmentId)}`),
      change,
      { context: conflictUnsaid(context) },
    );
  }

  /** The same Запис at another hour — one `availableSlots` has already called free. */
  reschedule(
    appointmentId: string,
    request: AppointmentRescheduleRequest,
    context?: HttpContext,
  ): Observable<AppointmentDetails> {
    return this.http.patch<AppointmentDetails>(
      adminApiUrl(`/admin/appointments/${encodeURIComponent(appointmentId)}/reschedule`),
      request,
      { context: conflictUnsaid(context) },
    );
  }

  /** How many Записи the profile still has ahead of it — the card warning and the block dialog. */
  upcomingCount(scope: CardScope): Observable<UpcomingAppointments> {
    return this.http.get<UpcomingAppointments>(
      adminApiUrl(`${scope.base}/appointments/upcoming-count`),
    );
  }

  /**
   * Every future Запис of the profile called off with one reason. Allowed over a Видалений profile
   * — that is the profile the exception exists for. An active one refuses with
   * `PROFILE_NOT_BLOCKED`, left to the caller, which reads the profile anew before it words that.
   */
  cancelUpcoming(
    scope: CardScope,
    reason: string,
    context = new HttpContext(),
  ): Observable<BulkCancelResult> {
    return this.http.post<BulkCancelResult>(
      adminApiUrl(`${scope.base}/appointments/cancel-upcoming`),
      { reason },
      { context: context.set(SILENT_ERROR_CODES, [PROFILE_NOT_BLOCKED_CODE]) },
    );
  }

  /**
   * One day of the Майстер's calendar for the reschedule dialog, this Запис left out of it. A day
   * the backend refuses (already past, too far ahead, not a date) and a Запис that is gone are the
   * dialog's own messages, not toasts.
   */
  availableSlots(appointmentId: string, date: string): Observable<AvailableSlotsPage> {
    return this.http.get<AvailableSlotsPage>(
      adminApiUrl(`/admin/appointments/${encodeURIComponent(appointmentId)}/available-slots`),
      {
        params: { date },
        context: new HttpContext().set(SILENT_ERROR_CODES, [
          'BAD_REQUEST',
          'NOT_FOUND',
          BOOKING_DATE_TOO_FAR_CODE,
          VALIDATION_ERROR_CODE,
        ]),
      },
    );
  }
}
