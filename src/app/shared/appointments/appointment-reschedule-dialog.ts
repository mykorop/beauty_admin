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
import { InputText } from 'primeng/inputtext';
import { Textarea } from 'primeng/textarea';
import { catchError, map, of, Subject, switchMap } from 'rxjs';
import {
  AppointmentsClient,
  type AppointmentDetails,
  type AvailableSlot,
} from '../../core/api/appointments.client';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { I18nService } from '../../i18n/i18n.service';
import { FieldError } from '../field-error';
import { REASON_MAX_LENGTH } from '../field-limits';
import { reasonControl } from '../field-rules';
import { KEPT_KEYBOARD } from '../kept-keyboard';
import { markedIn } from '../marked-field';
import { returnedFocus } from '../returned-focus';
import { formatVenueDateTime, venueDate, venueToday } from '../venue-date';

/**
 * «Перенести Запис»: a day, the free hours of that day, and an optional reason.
 *
 * The grid is the backend's own availability answer with this Запис excluded, so the hour it holds
 * now is offered back — a shift of fifteen minutes is the commonest перенесення there is. Only
 * `available` is selectable: `booked` and `too_short` are drawn, greyed, because "why can I not
 * pick 14:00" is the question the dialog exists to answer, and an empty row answers nothing.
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
    Dialog,
    FieldError,
    InputText,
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
        <p class="text-ink" id="reschedule-current" data-testid="reschedule-current">
          {{ 'appointments.reschedule.current' | t: { when: currentWhen() } }}
        </p>

        <label class="flex w-48 flex-col gap-1 text-xs text-muted">
          {{ 'appointments.reschedule.day' | t }}
          <input
            pInputText
            #dayInput
            type="date"
            aria-describedby="reschedule-current"
            [disabled]="busy()"
            data-testid="reschedule-day"
            [min]="today()"
            [value]="day()"
            (change)="pickDay($any($event.target).value)"
          />
        </label>

        @if (slots(); as slots) {
          @if (slots.length) {
            <div class="flex flex-wrap gap-2" data-testid="reschedule-slots">
              @for (slot of slots; track slot.startAtUtc) {
                <button
                  type="button"
                  class="reschedule-slot"
                  data-testid="reschedule-slot"
                  [attr.data-status]="slot.status"
                  [attr.aria-pressed]="picked() === slot.startAtUtc"
                  [disabled]="slot.status !== 'available' || rereading() || busy()"
                  (click)="picked.set(slot.startAtUtc)"
                >
                  {{ slot.localTime }}
                </button>
              }
            </div>
          } @else {
            <p class="text-muted" data-testid="reschedule-no-slots">
              {{ 'appointments.reschedule.noSlots' | t }}
            </p>
          }
        } @else if (failed()) {
          <p class="text-muted" data-testid="reschedule-slots-failed">
            {{ 'appointments.reschedule.slotsFailed' | t }}
          </p>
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
              aria-describedby="reschedule-reason-error"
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

  private readonly dayInput = viewChild<ElementRef<HTMLInputElement>>('dayInput');
  private readonly reasonInput = viewChild<ElementRef<HTMLTextAreaElement>>('reasonInput');
  private readonly returned = returnedFocus();
  private readonly client = inject(AppointmentsClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18nService);

  protected readonly keptKeyboard = KEPT_KEYBOARD;
  protected readonly reasonLimits = { max: REASON_MAX_LENGTH };
  protected readonly reason = reasonControl();
  protected readonly reasonMarked = markedIn(this.reason);

  protected readonly today = computed(() => venueToday(this.details().timezone));
  protected readonly day = signal('');
  protected readonly picked = signal<string | null>(null);
  protected readonly slots = signal<AvailableSlot[] | null>(null);
  protected readonly failed = signal(false);
  /** The hours in sight are being read again: they stay until the answer, but cannot be used. */
  protected readonly rereading = signal(false);

  // The reader's own language, on the venue's clock — as every other dated line in the panel.
  protected readonly currentWhen = computed(() =>
    formatVenueDateTime(this.details().startTime, this.i18n.locale(), this.details().timezone),
  );

  private readonly asked = new Subject<string>();

  constructor() {
    this.destroyRef.onDestroy(() => queueMicrotask(() => this.restoreFocus()));
    effect(() => {
      if (this.visible() && this.busy()) this.reasonInput()?.nativeElement.focus();
    });
    // Every opening starts from the day the Запис is on now — the commonest move is within it —
    // and forgets whatever the last opening had picked or typed. Only the opening does: a Запис
    // that changes under the open dialog keeps the day and the reason.
    effect(() => {
      if (this.visible()) {
        untracked(() => {
          this.returned.remember();
          this.reason.reset();
          this.pickDay(this.startDay());
        });
      }
    });
    // Whatever has changed the Запис may have changed the hours too.
    effect(() => {
      this.details();
      untracked(() => {
        if (this.visible()) this.readDayAgain();
      });
    });

    // One day at a time: asking for another drops the answer to the last one, so a slow reply
    // cannot land under a grid that has since moved on.
    this.asked
      .pipe(
        switchMap((date) =>
          this.client.availableSlots(this.details().appointmentId, date).pipe(
            map(({ slotOptions }) => slotOptions),
            // Worded by the dialog, not by a toast: the reader is looking straight at the grid.
            catchError(() => of(null)),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((slots) => {
        this.slots.set(slots);
        this.failed.set(slots === null);
        this.rereading.set(false);
        this.picked.update((picked) =>
          slots?.some(({ startAtUtc, status }) => startAtUtc === picked && status === 'available')
            ? picked
            : null,
        );
      });
  }

  protected focusDay(): void {
    this.dayInput()?.nativeElement.focus();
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

  /** The Запис's own day on the venue's clock — where the dialog opens. */
  private startDay(): string {
    const details = this.details();
    return venueDate(details.startTime, details.timezone) ?? this.today();
  }

  protected pickDay(date: string): void {
    // A cleared date input reports '': the day the Запис is on is the honest fallback.
    const day = date || this.startDay();
    this.day.set(day);
    this.picked.set(null);
    this.slots.set(null);
    this.failed.set(false);
    this.rereading.set(false);
    this.asked.next(day);
  }

  /** Reads the hours of the day in sight once more, for what they show may no longer be so. */
  readDayAgain(): void {
    this.rereading.set(true);
    this.asked.next(this.day());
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
