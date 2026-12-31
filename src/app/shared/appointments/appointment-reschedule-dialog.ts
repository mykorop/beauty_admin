import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { Textarea } from 'primeng/textarea';
import { catchError, map, type Observable, of, Subject, switchMap } from 'rxjs';
import { BOOKING_DATE_TOO_FAR_CODE } from '../../core/api/api-error';
import {
  AppointmentsClient,
  type AppointmentDetails,
  type AvailableSlot,
} from '../../core/api/appointments.client';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { I18nService } from '../../i18n/i18n.service';
import type { TranslationKey } from '../../i18n/translations';
import { appointmentClientName } from '../client-name';
import { DateField } from '../date-field';
import { FieldError } from '../field-error';
import { REASON_MAX_LENGTH } from '../field-limits';
import { reasonControl } from '../field-rules';
import { KEPT_KEYBOARD } from '../kept-keyboard';
import { markedIn } from '../marked-field';
import { returnedFocus } from '../returned-focus';
import { shownNames } from '../shown-name';
import { formatVenueDateTime, venueDate, venueToday } from '../venue-date';
import { formatCalendarDate } from '../working-schedule/time-off';
import { clientNoticeKey } from './appointment-wording';
import {
  type HourState,
  hourState,
  type NoHours,
  noHoursAfter,
  visitMinutes,
} from './reschedule-hours';

/** What an hour that cannot be picked is called, reason included: a disabled button has no hint. */
const HOUR_NAME_KEYS: Partial<Record<HourState, TranslationKey>> = {
  booked: 'appointments.reschedule.hour.booked',
  too_short: 'appointments.reschedule.hour.tooShort',
  now: 'appointments.reschedule.hour.now',
};

/**
 * «Перенести Запис»: a day, the free hours of that day, and an optional reason.
 *
 * The grid is the backend's own availability answer with this Запис excluded, so that it can be
 * shifted by fifteen minutes, the commonest перенесення there is. Only `available` is selectable:
 * `booked` and `too_short` are drawn, greyed and explained, because "why can I not pick 14:00" is
 * the question the dialog exists to answer, and an empty row answers nothing. The hour the Запис
 * holds now is marked, not offered.
 *
 * The hours are always of the day the field shows, once the field is left. A day without any says
 * why in their place. A passed one is not asked for; the far limit is the backend's to judge.
 *
 * The dialog does not perform the move. The caller does, keeps `busy` true meanwhile and closes it
 * (`visible`) on success, or once the Запис can no longer be moved; any other refusal leaves the
 * day and the reason as they were. One that says the hours are out of date has that day read once
 * more (`readDayAgain`), as has a Запис that comes changed into the open dialog: the picked slot
 * stays picked only if it is still free.
 */
@Component({
  selector: 'app-appointment-reschedule-dialog',
  imports: [
    ButtonDirective,
    DateField,
    Dialog,
    FieldError,
    ReactiveFormsModule,
    Textarea,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'onEscape($event)' },
  template: `
    <p-dialog
      [modal]="true"
      [draggable]="false"
      [resizable]="false"
      [dismissableMask]="!busy()"
      [closable]="!busy()"
      [closeOnEscape]="false"
      [closeAriaLabel]="'common.close' | t"
      [header]="'appointments.reschedule.title' | t"
      styleClass="reason-dialog reschedule-dialog"
      [pt]="keptKeyboard"
      [focusOnShow]="false"
      (onShow)="focusDay()"
      (onHide)="restoreFocus()"
      [visible]="visible()"
      (visibleChange)="onVisibilityChange($event)"
    >
      <div class="flex flex-col gap-4 text-sm" data-testid="reschedule-dialog">
        <!-- All of it describes the day, where the focus starts. -->
        <div class="flex flex-col gap-1 text-ink" id="reschedule-current">
          <p class="font-medium" data-testid="reschedule-visit">{{ visit() }}</p>
          <p data-testid="reschedule-current">
            {{ 'appointments.reschedule.current' | t: { when: currentWhen() } }}
          </p>
          <p class="mt-1" data-testid="reschedule-notice">{{ noticeKey() | t }}</p>
        </div>

        <app-date-field
          class="text-xs"
          fieldId="reschedule-day"
          describedBy="reschedule-current reschedule-no-hours"
          [asTyped]="true"
          [label]="'appointments.reschedule.day' | t"
          [disabled]="busy()"
          [min]="today()"
          [day]="day()"
          (dayChange)="onDayChange($event)"
        />

        @if (hours(); as hours) {
          @if (hours.length) {
            <div class="flex flex-wrap gap-2" data-testid="reschedule-slots">
              @for (hour of hours; track hour.startAtUtc) {
                <button
                  type="button"
                  class="reschedule-slot"
                  data-testid="reschedule-slot"
                  [attr.data-status]="hour.state"
                  [attr.aria-label]="hour.nameKey && (hour.nameKey | t: { time: hour.localTime })"
                  [attr.aria-pressed]="picked() === hour.startAtUtc"
                  [disabled]="hour.state !== 'available' || rereading() || busy()"
                  (click)="picked.set(hour.startAtUtc)"
                >
                  {{ hour.localTime }}
                  @if (hour.state === 'now') {
                    <span class="reschedule-slot-now">{{ 'appointments.reschedule.now' | t }}</span>
                  }
                </button>
              }
            </div>
            @if (kinds().has('booked') || kinds().has('too_short')) {
              <div class="flex flex-col gap-1 text-xs text-muted" data-testid="reschedule-legend">
                @if (kinds().has('booked')) {
                  <p>{{ 'appointments.reschedule.legend.booked' | t }}</p>
                }
                @if (kinds().has('too_short')) {
                  <p>
                    {{ 'appointments.reschedule.legend.tooShort' | t: { minutes: minutes() } }}
                  </p>
                }
              </div>
            }
          } @else {
            <p class="text-muted" data-testid="reschedule-no-slots">
              {{ 'appointments.reschedule.noSlots' | t }}
            </p>
          }
        } @else if (noHours(); as noHours) {
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p
              class="text-muted"
              id="reschedule-no-hours"
              [attr.data-testid]="'reschedule-slots-' + noHours.reason"
            >
              {{ noHoursText() }}
            </p>
            @if (noHours.reason === 'failed') {
              <button
                pButton
                type="button"
                severity="secondary"
                size="small"
                data-testid="reschedule-slots-retry"
                [label]="'common.retry' | t"
                (click)="askAgain()"
              ></button>
            }
          </div>
        } @else {
          <p class="text-muted" data-testid="reschedule-slots-loading">
            {{ 'appointments.details.loading' | t }}
          </p>
        }

        <div>
          <label class="flex flex-col gap-1 text-muted" for="reschedule-reason">
            {{ 'reasonDialog.reasonOptional' | t }}
            <textarea
              pTextarea
              #reasonInput
              id="reschedule-reason"
              data-testid="reschedule-reason"
              rows="3"
              aria-describedby="reschedule-reason-error reschedule-reason-note"
              [formControl]="reason"
              [readonly]="busy()"
              [invalid]="reasonMarked()"
              [attr.aria-invalid]="reasonMarked()"
            ></textarea>
          </label>
          @if (reasonMarked()) {
            <app-field-error
              class="mt-1"
              id="reschedule-reason-error"
              key="field.error.optionalText"
              [params]="reasonLimits"
            />
          }
          <p class="mt-1 text-xs text-muted" id="reschedule-reason-note">
            {{ 'appointments.notice.reason' | t }}
          </p>
        </div>
      </div>

      <ng-template #footer>
        <button
          pButton
          type="button"
          severity="secondary"
          data-testid="reschedule-cancel"
          [text]="true"
          [label]="'reasonDialog.cancel' | t"
          [disabled]="busy()"
          (click)="visible.set(false)"
        ></button>
        <button
          pButton
          type="button"
          data-testid="reschedule-confirm"
          [label]="'appointments.reschedule.confirm' | t"
          [disabled]="!picked() || reasonMarked() || rereading() || busy()"
          [loading]="busy()"
          (click)="confirm()"
        ></button>
      </ng-template>
    </p-dialog>
  `,
})
export class AppointmentRescheduleDialog {
  readonly visible = model(false);
  readonly details = input.required<AppointmentDetails>();
  /** The caller's own call is in flight: nothing can be confirmed twice or dismissed from under it. */
  readonly busy = input(false);

  /** The chosen instant and the reason behind it — the body of the перенесення, already trimmed. */
  readonly confirmed = output<{ startDateTime: string; reason?: string }>();

  private readonly dayField = viewChild(DateField);
  private readonly reasonInput = viewChild<ElementRef<HTMLTextAreaElement>>('reasonInput');
  private readonly returned = returnedFocus();
  private readonly client = inject(AppointmentsClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18nService);

  protected readonly keptKeyboard = KEPT_KEYBOARD;
  protected readonly reasonLimits = { max: REASON_MAX_LENGTH };
  protected readonly reason = reasonControl();
  protected readonly reasonMarked = markedIn(this.reason);

  /** On the venue's clock, read anew with every day asked for: a tab may stay open past midnight. */
  protected readonly today = signal('');
  protected readonly day = signal('');
  protected readonly picked = signal<string | null>(null);
  private readonly slots = signal<AvailableSlot[] | null>(null);
  protected readonly noHours = signal<NoHours | null>(null);
  /** The hours in sight are being read again: they stay until the answer, but cannot be used. */
  protected readonly rereading = signal(false);

  // The reader's own language, on the venue's clock — as every other dated line in the panel.
  protected readonly currentWhen = computed(() =>
    formatVenueDateTime(this.details().startTime, this.i18n.locale(), this.details().timezone),
  );

  /** Which Запис is moved; `currentWhen` under it says when. A damaged one may have no length. */
  protected readonly visit = computed(() => {
    const details = this.details();
    const count = this.minutes();
    return [
      appointmentClientName(this.i18n, details),
      shownNames(details.services.map(({ name }) => name)),
      ...(count ? [this.i18n.t('services.value.minutes', { count })] : []),
    ].join(' · ');
  });

  protected readonly noticeKey = computed(() => clientNoticeKey(this.details()));

  /** The slots as the grid draws them. A Запис moved under the open dialog moves the mark too. */
  protected readonly hours = computed(() =>
    this.slots()?.map((slot) => {
      const state = hourState(slot, this.details().startTime);
      return { ...slot, state, nameKey: HOUR_NAME_KEYS[state] };
    }),
  );
  /** The kinds of hours in the grid: the legend explains only those that are there. */
  protected readonly kinds = computed(() => new Set(this.hours()?.map(({ state }) => state)));

  protected readonly minutes = computed(() => visitMinutes(this.details()));

  protected readonly noHoursText = computed(() => {
    const noHours = this.noHours();
    switch (noHours?.reason) {
      case 'passed':
        return this.i18n.t('appointments.reschedule.dayPassed');
      case 'tooFar':
        return noHours.lastDay
          ? this.i18n.t('appointments.reschedule.dayTooFar', {
              date: formatCalendarDate(noHours.lastDay, this.i18n.locale()),
            })
          : this.i18n.errorMessage(BOOKING_DATE_TOO_FAR_CODE);
      case 'gone':
        return this.i18n.errorMessage('NOT_FOUND');
      case 'failed':
        return this.i18n.t('appointments.reschedule.slotsFailed');
      case undefined:
        return '';
    }
  });

  private readonly asked = new Subject<string>();

  constructor() {
    this.destroyRef.onDestroy(() => queueMicrotask(() => this.restoreFocus()));
    effect(() => {
      if (this.visible() && this.busy()) this.reasonInput()?.nativeElement.focus();
    });
    // Every opening starts from the day the Запис is on now — the commonest move is within it — or
    // from today once that day has passed, and forgets whatever the last opening had picked or
    // typed. Only the opening does: a Запис that changes under the open dialog keeps the day and
    // the reason.
    effect(() => {
      if (this.visible()) {
        untracked(() => {
          this.returned.remember();
          this.reason.reset();
          this.pickDay(this.startDay());
        });
      }
    });
    // Whatever has changed the time or the послуги of the Запис, and `updatedAt` with them, may have
    // changed the hours too. A Запис read again as it was leaves them alone while one is picked.
    const changedAt = computed(() => this.details().updatedAt);
    effect(() => {
      changedAt();
      untracked(() => {
        if (this.visible()) this.readDayAgain();
      });
    });

    // One day at a time: asking for another drops the answer to the last one, so a slow reply
    // cannot land under a grid that has since moved on.
    this.asked
      .pipe(
        switchMap((day) => this.read(day)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ slots, noHours }) => {
        this.slots.set(slots);
        this.noHours.set(noHours);
        this.rereading.set(false);
        this.picked.update((picked) =>
          this.hours()?.some(
            ({ startAtUtc, state }) => startAtUtc === picked && state === 'available',
          )
            ? picked
            : null,
        );
      });
  }

  protected focusDay(): void {
    this.dayField()?.focus();
  }

  protected onVisibilityChange(visible: boolean): void {
    // PrimeNG's opening-time backdrop listener must also respect the current busy state.
    if (!this.busy()) this.visible.set(visible);
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    this.onVisibilityChange(false);
  }

  protected restoreFocus(): void {
    this.returned.giveBack();
  }

  /** The Запис's own day on the venue's clock, or today when it has passed — where the dialog opens. */
  private startDay(): string {
    const { startTime, timezone } = this.details();
    const today = venueToday(timezone);
    const day = venueDate(startTime, timezone);
    return day && day > today ? day : today;
  }

  /** A field that was emptied and left shows its day again: a move needs one. */
  protected onDayChange(day: string): void {
    if (day) {
      this.pickDay(day);
    }
  }

  private pickDay(day: string): void {
    this.day.set(day);
    this.picked.set(null);
    this.slots.set(null);
    this.noHours.set(null);
    this.rereading.set(false);
    this.ask(day);
  }

  /** The button is about to go, so the focus moves to the day it asks for. */
  protected askAgain(): void {
    this.focusDay();
    this.pickDay(this.day());
  }

  /** Reads the hours of the day in sight once more, for what they show may no longer be so. */
  readDayAgain(): void {
    this.rereading.set(true);
    this.ask(this.day());
  }

  private ask(day: string): void {
    this.today.set(venueToday(this.details().timezone));
    this.asked.next(day);
  }

  private read(
    day: string,
  ): Observable<{ slots: AvailableSlot[] | null; noHours: NoHours | null }> {
    if (day < this.today()) {
      return of({ slots: null, noHours: { reason: 'passed' } });
    }
    return this.client.availableSlots(this.details().appointmentId, day).pipe(
      map(({ slotOptions }) => ({ slots: slotOptions, noHours: null })),
      // Worded in the place of the grid, where the reader is looking; only a failure of the
      // network or the server has its toast beside it.
      catchError((refusal: unknown) => of({ slots: null, noHours: noHoursAfter(refusal) })),
    );
  }

  protected confirm(): void {
    const startDateTime = this.picked();
    if (!startDateTime || this.reasonMarked() || this.rereading() || this.busy()) {
      return;
    }
    const reason = this.reason.value.trim();
    this.confirmed.emit({ startDateTime, ...(reason ? { reason } : {}) });
  }
}
