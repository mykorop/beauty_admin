import type { HttpContext } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { finalize, merge, type Observable } from 'rxjs';
import type { DayHours, SchedulePattern } from '../../core/api/master-schedule.model';
import { reportUnsaved } from '../../core/navigation/unsaved-changes';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { Announcer } from '../announcer';
import { EditFocus } from '../edit-focus';
import { FieldError } from '../field-error';
import { MAX_CYCLE_LENGTH, MIN_CYCLE_LENGTH, REASON_MAX_LENGTH } from '../field-limits';
import { reasonControl } from '../field-rules';
import { HeldChoice } from '../held-choice';
import { markedIn } from '../marked-field';
import { NumberField } from '../number-field';
import { listLevel } from '../profile-card/card-lifetime';
import { sentSaves } from '../sent-save';
import { appointmentsConflict } from './appointments-conflict';
import { AppointmentsConflictView } from './appointments-conflict.view';
import { EditConflictView, isEditConflict } from './edit-conflict.view';
import {
  buildRotation,
  changesRotation,
  type RotationField,
  type RotationFormValue,
  rotationIssues,
  toRotationForm,
} from './rotation';
import { rotationLeavesNoDay } from './schedule-calendar';
import { formatCalendarDate } from './time-off';

/**
 * The Ротація to store — `null` clears it — and the optional Журнал reason. `seenPattern` is the one
 * the form was filled with, as it was read, `null` for none: it is stored over no other. With
 * `allowExistingAppointments` it is stored over the Записи it leaves standing, once they were seen.
 */
export type RotationSaveRequest = {
  pattern: SchedulePattern | null;
  seenPattern: SchedulePattern | null;
  reason?: string;
  allowExistingAppointments?: boolean;
};

/**
 * The Ротація of a Майстер: a cycle laid over his week from a date — «2 через 2». Shown, set,
 * changed and removed here, through the `save` it was handed: it does not know whether the Майстер
 * works in a Салон. The cycle only takes days off the week; it carries no hours of its own. A cycle
 * that takes a day holding live Записи is refused over them: they are named here, and the same
 * cycle is stored over them once the administrator confirms — nothing is cancelled. A cycle that
 * takes every day of the week is only warned about, while it is typed and as long as it is stored.
 */
@Component({
  selector: 'app-rotation-section',
  imports: [
    ReactiveFormsModule,
    AppointmentsConflictView,
    ButtonDirective,
    EditConflictView,
    EditFocus,
    FieldError,
    HeldChoice,
    InputText,
    NumberField,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editing()) {
      <form
        class="schedule-form max-w-xl text-sm"
        data-testid="rotation-form"
        appEditFocus="rotation-edit"
        [formGroup]="form"
        (ngSubmit)="submit()"
      >
        <div class="flex flex-col gap-4 rounded-lg border border-divider bg-panel px-6 py-4">
          <div class="flex flex-wrap gap-6">
            <div>
              <label class="flex flex-col gap-1 text-muted">
                {{ 'rotation.anchorDate' | t }}
                <input
                  pInputText
                  type="date"
                  data-testid="rotation-anchor"
                  formControlName="anchorDate"
                  aria-describedby="rotation-anchor-error"
                  [readonly]="busy()"
                  [invalid]="wrong('anchorDate')"
                  [attr.aria-invalid]="wrong('anchorDate')"
                />
              </label>
              @if (wrong('anchorDate')) {
                <app-field-error
                  class="mt-1 max-w-56"
                  id="rotation-anchor-error"
                  key="rotation.issue"
                />
              }
            </div>
            <div>
              <label class="flex flex-col gap-1 text-muted">
                {{ 'rotation.cycleLength' | t }}
                <input
                  pInputText
                  appNumberField="whole"
                  class="w-24"
                  data-testid="rotation-length"
                  formControlName="cycleLength"
                  aria-describedby="rotation-length-error"
                  [readonly]="busy()"
                  [invalid]="wrong('cycleLength')"
                  [attr.aria-invalid]="wrong('cycleLength')"
                />
              </label>
              @if (wrong('cycleLength')) {
                <app-field-error
                  class="mt-1"
                  id="rotation-length-error"
                  key="field.error.wholeNumber"
                  [params]="lengthLimits"
                />
              }
            </div>
          </div>
          <div role="group" aria-labelledby="rotation-days" aria-describedby="rotation-days-hint">
            <p id="rotation-days" class="text-muted">{{ 'rotation.workingDays' | t }}</p>
            <div class="mt-2 flex flex-wrap gap-2">
              @for (day of cycleDays(); track day.offset) {
                <label
                  class="rotation-choice"
                  [class.is-worked]="day.worked"
                >
                  <input
                    type="checkbox"
                    class="schedule-choice"
                    data-testid="rotation-day"
                    aria-describedby="rotation-days-error"
                    [attr.aria-invalid]="wrong('working')"
                    [appHeldChoice]="busy()"
                    [checked]="day.worked"
                    (change)="toggle(day.offset)"
                  />
                  {{ day.offset + 1 }}
                </label>
              }
            </div>
            @if (wrong('working')) {
              <app-field-error class="mt-1" id="rotation-days-error" key="rotation.issue" />
            }
            @if (leavesNoDay()) {
              <p class="mt-2 text-xs text-warning" data-testid="rotation-no-day">
                {{ 'rotation.noWorkingDay' | t }}
              </p>
            }
            <p id="rotation-days-hint" class="mt-2 text-xs text-muted">{{ 'rotation.hint' | t }}</p>
          </div>
        </div>

        <label class="mt-4 block text-muted" for="rotation-reason">{{
          'salon.edit.reason' | t
        }}</label>
        <input
          pInputText
          id="rotation-reason"
          class="mt-1 w-full"
          data-testid="rotation-reason"
          formControlName="reason"
          aria-describedby="rotation-reason-error"
          [readonly]="busy()"
          [invalid]="reasonMarked()"
          [attr.aria-invalid]="reasonMarked()"
        />
        @if (reasonMarked()) {
          <app-field-error
            class="mt-1"
            id="rotation-reason-error"
            key="field.error.optionalText"
            [params]="reasonLimits"
          />
        }

        @if (conflict(); as conflict) {
          <app-appointments-conflict
            class="mt-4"
            testId="rotation"
            message="scheduleChange.conflict"
            confirmLabel="scheduleChange.conflict.confirm"
            [conflict]="conflict"
            [busy]="busy()"
            [held]="!canSave()"
            (confirm)="submit(true)"
          />
        }

        @if (stale()) {
          <app-edit-conflict class="mt-4" testId="rotation" [busy]="busy()" (reload)="fillAnew()" />
        }

        <div class="flex flex-wrap gap-2 pt-4">
          <button
            pButton
            type="submit"
            data-testid="rotation-save"
            [label]="'salon.edit.save' | t"
            [disabled]="!canSave()"
            [loading]="busy() && !stale()"
          ></button>
          @if (filledWith()) {
            <button
              pButton
              type="button"
              severity="danger"
              data-testid="rotation-remove"
              [outlined]="true"
              [label]="'rotation.remove' | t"
              [disabled]="busy() || stale() || reasonMarked()"
              (click)="store(null)"
            ></button>
          }
          <button
            pButton
            type="button"
            severity="secondary"
            data-testid="rotation-cancel"
            [text]="true"
            [label]="'salon.edit.cancel' | t"
            [disabled]="busy()"
            (click)="editing.set(false)"
          ></button>
        </div>
      </form>
    } @else {
      <div
        class="flex flex-wrap max-w-2xl items-center gap-4 rounded-lg border border-divider bg-panel px-6 py-3 text-sm"
      >
        <p class="grow" data-testid="rotation-summary" [class.text-muted]="!pattern()">
          {{ summary() }}
        </p>
        @if (writable()) {
          <button
            pButton
            type="button"
            size="small"
            icon="pi pi-pencil"
            id="rotation-edit"
            data-testid="rotation-edit"
            [label]="(pattern() ? 'rotation.change' : 'rotation.set') | t"
            (click)="open()"
          ></button>
        }
      </div>
      @if (leavesNoDay()) {
        <p class="mt-2 max-w-2xl text-sm text-warning" data-testid="rotation-no-day">
          {{ 'rotation.noWorkingDay' | t }}
        </p>
      }
    }
  `,
})
export class RotationSection {
  private readonly i18n = inject(I18nService);
  private readonly send = sentSaves(listLevel());

  /** The stored Ротація; `null` — a plain weekly week. */
  readonly pattern = input.required<SchedulePattern | null>();
  /** Today on the venue's clock — where a new cycle starts counting. */
  readonly todayDate = input.required<string>();
  /** The stored week the cycle is laid over. */
  readonly weeklyHours = input.required<DayHours[]>();
  /** The week the Майстер is trimmed to for a Клієнт — the Години роботи of his Салон. `null`: none. */
  readonly bounds = input.required<DayHours[] | null>();
  readonly writable = input(true);
  /** Whether a Клієнт could book him here at all: where none could, no lost day is warned about. */
  readonly bookable = input(true);
  /** Stores the Ротація — or clears it — and answers with it as stored. The request takes `context`. */
  readonly save =
    input.required<
      (request: RotationSaveRequest, context: HttpContext) => Observable<SchedulePattern | null>
    >();
  /** Reads the stored Ротація anew. Brings nothing when that is refused, which is already a toast. */
  readonly reload = input.required<() => Observable<SchedulePattern | null>>();

  readonly saved = output<SchedulePattern | null>();

  protected readonly lengthLimits = { min: MIN_CYCLE_LENGTH, max: MAX_CYCLE_LENGTH };
  protected readonly reasonLimits = { max: REASON_MAX_LENGTH };

  protected readonly form = new FormGroup({
    anchorDate: new FormControl('', { nonNullable: true }),
    cycleLength: new FormControl<number | null>(MIN_CYCLE_LENGTH),
    reason: reasonControl(),
  });
  protected readonly reasonMarked = markedIn(this.form.controls.reason);
  /** Longer than any cycle, so a day marked stays marked while the length is being retyped. */
  private readonly working = signal<boolean[]>([]);
  private readonly value = toSignal(this.form.valueChanges, { initialValue: null });
  /** The Ротація the form was filled with: `pattern` may be read anew under it. */
  protected readonly filledWith = signal<SchedulePattern | null>(null);
  /** The fields as that Ротація filled them: without one, on the cycle a new one opens on. */
  private readonly opened = signal<RotationFormValue | null>(null);

  protected readonly editing = signal(false);
  protected readonly busy = signal(false);
  private readonly refused = signal<unknown>(null);

  protected readonly cycleDays = computed(() => {
    this.value();
    const length = Math.min(this.form.controls.cycleLength.value ?? 0, MAX_CYCLE_LENGTH);
    const working = this.working();
    return Array.from({ length }, (_, offset) => ({ offset, worked: working[offset] ?? false }));
  });

  private readonly typed = computed(() => {
    this.value();
    const { anchorDate, cycleLength } = this.form.getRawValue();
    return { anchorDate, cycleLength, working: this.working() };
  });
  private readonly built = computed(() => buildRotation(this.typed()));
  private readonly issues = computed(() => rotationIssues(this.typed()));

  /**
   * Somebody else has changed the Ротація since the form was filled: it is neither stored nor
   * removed until the form is filled anew.
   */
  protected readonly stale = computed(() => isEditConflict(this.refused()));

  protected readonly canSave = computed(
    () => !this.busy() && !this.stale() && this.built() !== null && !this.reasonMarked(),
  );

  /** Only a warning, about the cycle on screen: the save stays open. */
  protected readonly leavesNoDay = computed(() => {
    const pattern = this.editing() ? this.built() : this.pattern();
    return (
      this.writable() &&
      this.bookable() &&
      pattern !== null &&
      rotationLeavesNoDay(pattern, this.weeklyHours(), this.bounds())
    );
  });

  protected readonly conflict = computed(() => appointmentsConflict(this.refused()));

  protected readonly summary = computed(() => {
    const pattern = this.pattern();
    return pattern
      ? this.i18n.t('rotation.summary', {
          length: pattern.cycleLength,
          days: pattern.workingOffsets.map((offset) => offset + 1).join(', '),
          date: formatCalendarDate(pattern.anchorDate, this.i18n.locale()),
        })
      : this.i18n.t('rotation.none');
  });

  constructor() {
    const announcer = inject(Announcer);
    effect(() => {
      if (this.leavesNoDay()) {
        untracked(() => announcer.say(this.i18n.t('rotation.noWorkingDay'), this));
      }
    });
    // Every field but the reason, which is no part of the cycle.
    const { reason, ...cycle } = this.form.controls;
    merge(...Object.values(cycle).map((control) => control.valueChanges)).subscribe(() =>
      this.dropConflict(),
    );
    reportUnsaved(
      computed(() => {
        const opened = this.opened();
        return (
          this.editing() && !this.busy() && opened !== null && changesRotation(opened, this.typed())
        );
      }),
    );
  }

  /** The Записи were named for the cycle that was sent: once it changes, they no longer fit it. */
  private dropConflict(): void {
    if (this.conflict()) {
      this.refused.set(null);
    }
  }

  /** Touched or not: the cycle is always sent whole. */
  protected wrong(field: RotationField): boolean {
    return this.issues().includes(field);
  }

  protected open(): void {
    this.fill(this.pattern());
    this.form.controls.reason.reset();
    this.editing.set(true);
  }

  /** Drops the cycle as typed and fills the form with the one stored now. The reason stays. */
  protected fillAnew(): void {
    this.busy.set(true);
    this.reload()()
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe((stored) => this.fill(stored));
  }

  private fill(pattern: SchedulePattern | null): void {
    const opened = toRotationForm(pattern, this.todayDate());
    const { anchorDate, cycleLength, working } = opened;
    this.filledWith.set(pattern);
    this.opened.set(opened);
    this.form.controls.anchorDate.reset(anchorDate);
    this.form.controls.cycleLength.reset(cycleLength);
    this.working.set(working);
    this.refused.set(null);
  }

  protected toggle(offset: number): void {
    this.dropConflict();
    this.working.update((working) => {
      const next = [...working];
      next[offset] = !next[offset];
      return next;
    });
  }

  /**
   * `confirmed` — the administrator has seen the Записи the cycle leaves standing. Only a cycle is
   * ever refused over them: removing one gives days back to the week and takes none.
   */
  protected submit(confirmed = false): void {
    const pattern = this.built();
    if (pattern && this.canSave()) {
      this.store(pattern, confirmed);
    }
  }

  protected store(pattern: SchedulePattern | null, confirmed = false): void {
    if (this.busy() || this.stale() || this.reasonMarked()) {
      return;
    }
    this.busy.set(true);
    this.refused.set(null);
    const sent = this.send();
    const request = this.save()(
      {
        pattern,
        seenPattern: this.filledWith(),
        reason: this.form.controls.reason.value.trim() || undefined,
        allowExistingAppointments: confirmed,
      },
      sent.context(),
    );
    const tell = (stored: SchedulePattern | null) =>
      sent.tell({ key: stored ? 'rotation.saved' : 'rotation.removed' });
    sent.run(request, {
      next: (stored) => {
        tell(stored);
        this.saved.emit(stored);
        this.editing.set(false);
      },
      late: tell,
      // Записи in the way, and a Ротація changed meanwhile, are named here; any other refusal has
      // already been worded as a toast. Either way the form stays as typed.
      error: (error: unknown) => this.refused.set(error),
      done: () => this.busy.set(false),
    });
  }
}
