import type { HttpContext } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { merge, type Observable } from 'rxjs';
import { withAllowedAppointments } from '../../core/api/allow-existing-appointments';
import {
  ApiError,
  BOOKING_DATE_TOO_FAR_CODE,
  MASTER_HOURS_OUTSIDE_SALON_HOURS_CODE,
} from '../../core/api/api-error';
import type { DayHours, TimeOffGroup, TimeOffRequest } from '../../core/api/master-schedule.model';
import { reportUnsaved } from '../../core/navigation/unsaved-changes';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { AnswerInView } from '../answer-in-view';
import { EditFocus, focusFirstField, returnFocus } from '../edit-focus';
import { FieldError } from '../field-error';
import { REASON_MAX_LENGTH, TIME_OFF_REASON_MAX_LENGTH } from '../field-limits';
import { reasonControl } from '../field-rules';
import { HeldChoice } from '../held-choice';
import { markedIn } from '../marked-field';
import { listLevel } from '../profile-card/card-lifetime';
import { sentSaves } from '../sent-save';
import { appointmentsConflict } from './appointments-conflict';
import { AppointmentsConflictView } from './appointments-conflict.view';
import { wordHoursRefusals } from './hours-refusal-wording';
import {
  buildTimeOff,
  formatCalendarDate,
  formatPeriod,
  isTimeOffTyped,
  lastDateAllowed,
  OFFERED_TIME_OFF_TYPES,
  type OfferedTimeOffType,
  TIME_OFF_TYPE_KEYS,
  timeOffHours,
  timeOffIssue,
  timeOffTypeKey,
} from './time-off';
import { type TimeOffOverlap, timeOffOverlap } from './time-off-overlap';

/** The issues of the window still worked; every other one is of the dates. */
const WINDOW_ISSUES: readonly TranslationKey[] = [
  'timeOff.issue.window',
  'timeOff.issue.shortWindow',
];

/** One Відсутність to file, and the optional Журнал reason — not the one the Майстер's apps show. */
export type TimeOffCreateRequest = { timeOff: TimeOffRequest; reason?: string };

/**
 * The Відсутності of a Майстер, one row per period as it was filed — never per date: what kind it
 * is, and why. Filed over a range of dates and removed whole, through the `create` and `remove` it
 * was handed: whether the Майстер works in a Салон only decides who the form says will see the
 * reason. Filing a Відсутність cancels nothing — Записи standing in the range are named, and the
 * administrator confirms over them. An older Відсутність on its dates is named before that, and is
 * replaced on them only after a yes: `admin-api` asks both, one after the other.
 */
@Component({
  selector: 'app-time-off-section',
  imports: [
    ReactiveFormsModule,
    AnswerInView,
    AppointmentsConflictView,
    ButtonDirective,
    EditFocus,
    FieldError,
    HeldChoice,
    InputText,
    Message,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (adding()) {
      <form
        class="schedule-form mb-4 max-w-xl text-sm"
        data-testid="time-off-form"
        appEditFocus="time-off-add"
        [formGroup]="form"
        (ngSubmit)="submit()"
      >
        <div class="flex flex-col gap-4 rounded-lg border border-divider bg-panel px-6 py-4">
          <div
            class="flex flex-wrap gap-4"
            role="radiogroup"
            [attr.aria-label]="'timeOff.type' | t"
          >
            @for (type of types; track type.value) {
              <label class="flex items-center gap-2">
                <input
                  type="radio"
                  class="schedule-choice"
                  formControlName="type"
                  [value]="type.value"
                  [appHeldChoice]="filing()"
                  [attr.data-testid]="'time-off-type-' + type.value"
                />
                {{ type.key | t }}
              </label>
            }
          </div>
          <div>
            <div class="flex flex-wrap gap-6">
              <label class="flex flex-col gap-1 text-muted">
                {{ 'timeOff.from' | t }}
                <input
                  pInputText
                  type="date"
                  data-testid="time-off-from"
                  formControlName="fromDate"
                  aria-describedby="time-off-dates-error"
                  [readonly]="filing()"
                  [invalid]="dateMarked('fromDate')"
                  [attr.aria-invalid]="dateMarked('fromDate')"
                />
              </label>
              <label class="flex flex-col gap-1 text-muted">
                {{ 'timeOff.to' | t }}
                <input
                  pInputText
                  type="date"
                  data-testid="time-off-to"
                  formControlName="toDate"
                  aria-describedby="time-off-dates-error"
                  [readonly]="filing()"
                  [invalid]="dateMarked('toDate')"
                  [attr.aria-invalid]="dateMarked('toDate')"
                />
              </label>
            </div>
            @if (datesIssue(); as issue) {
              <app-field-error
                class="mt-1"
                id="time-off-dates-error"
                data-testid="time-off-issue"
                [key]="issue"
              />
            }
          </div>
          @if (form.controls.type.value === 'CUSTOM_HOURS') {
            <div>
              <p class="text-muted">{{ 'timeOff.window' | t }}</p>
              <div class="mt-1 flex flex-wrap items-center gap-4">
                <input
                  pInputText
                  type="time"
                  data-testid="time-off-start"
                  formControlName="start"
                  [attr.aria-label]="('timeOff.window' | t) + ': ' + ('timeOff.window.from' | t)"
                  aria-describedby="time-off-window-error time-off-window-hint"
                  [readonly]="filing()"
                  [invalid]="windowIssue() !== null"
                  [attr.aria-invalid]="windowIssue() !== null"
                />
                <span aria-hidden="true">–</span>
                <input
                  pInputText
                  type="time"
                  data-testid="time-off-end"
                  formControlName="end"
                  [attr.aria-label]="('timeOff.window' | t) + ': ' + ('timeOff.window.to' | t)"
                  aria-describedby="time-off-window-error time-off-window-hint"
                  [readonly]="filing()"
                  [invalid]="windowIssue() !== null"
                  [attr.aria-invalid]="windowIssue() !== null"
                />
              </div>
              @if (windowIssue(); as issue) {
                <app-field-error
                  class="mt-1"
                  id="time-off-window-error"
                  data-testid="time-off-issue"
                  [key]="issue"
                />
              }
              <p id="time-off-window-hint" class="mt-2 text-xs text-muted">
                {{ 'timeOff.window.hint' | t }}
              </p>
            </div>
          }
          <div>
            <label class="flex flex-col gap-1 text-muted">
              {{ (inSalon() ? 'timeOff.reason' : 'timeOff.reason.independent') | t }}
              <input
                pInputText
                data-testid="time-off-reason"
                formControlName="reason"
                aria-describedby="time-off-reason-error"
                [readonly]="filing()"
                [invalid]="reasonMarked()"
                [attr.aria-invalid]="reasonMarked()"
              />
            </label>
            @if (reasonMarked()) {
              <app-field-error
                class="mt-1"
                id="time-off-reason-error"
                key="field.error.optionalText"
                [params]="limits.reason"
              />
            }
          </div>
        </div>

        <label class="mt-4 block text-muted" for="time-off-audit-reason">{{
          'salon.edit.reason' | t
        }}</label>
        <input
          pInputText
          id="time-off-audit-reason"
          class="mt-1 w-full"
          data-testid="time-off-audit-reason"
          formControlName="auditReason"
          aria-describedby="time-off-audit-reason-error"
          [readonly]="filing()"
          [invalid]="auditReasonMarked()"
          [attr.aria-invalid]="auditReasonMarked()"
        />
        @if (auditReasonMarked()) {
          <app-field-error
            class="mt-1"
            id="time-off-audit-reason-error"
            key="field.error.optionalText"
            [params]="limits.auditReason"
          />
        }

        @if (overlap(); as overlap) {
          <app-appointments-conflict
            class="mt-4"
            testId="time-off-overlap"
            message="timeOff.overlap"
            confirmLabel="timeOff.overlap.confirm"
            [conflict]="overlap"
            [busy]="filing()"
            [held]="!canSave()"
            (confirm)="replace(overlap)"
          />
        }
        @if (conflict(); as conflict) {
          <app-appointments-conflict
            class="mt-4"
            testId="time-off"
            [message]="
              form.controls.type.value === 'CUSTOM_HOURS'
                ? 'timeOff.conflict.hours'
                : 'timeOff.conflict'
            "
            confirmLabel="timeOff.conflict.confirm"
            [conflict]="conflict"
            [busy]="filing()"
            [held]="!canSave()"
            (confirm)="submit(true)"
          />
        }
        @if (refusals().length > 0) {
          <p-message appAnswerInView class="mt-4 block" severity="error" icon="pi pi-times-circle">
            <ul>
              @for (refusal of refusals(); track $index) {
                <li data-testid="time-off-refusal">{{ refusal }}</li>
              }
            </ul>
          </p-message>
        }

        <div class="flex flex-wrap gap-2 pt-4">
          <button
            pButton
            type="submit"
            data-testid="time-off-save"
            [label]="'timeOff.create' | t"
            [disabled]="!canSave()"
            [loading]="filing()"
          ></button>
          <button
            pButton
            type="button"
            severity="secondary"
            data-testid="time-off-cancel"
            [text]="true"
            [label]="'salon.edit.cancel' | t"
            [disabled]="filing()"
            (click)="adding.set(false)"
          ></button>
        </div>
      </form>
    } @else if (writable()) {
      <div class="mb-3 flex max-w-4xl justify-end">
        <button
          pButton
          type="button"
          size="small"
          icon="pi pi-plus"
          id="time-off-add"
          data-testid="time-off-add"
          [label]="'timeOff.add' | t"
          [disabled]="busy()"
          (click)="open()"
        ></button>
      </div>
    }

    @if (rows().length > 0) {
      <div id="time-off-list" class="profile-table-scroll max-w-4xl" tabindex="0" role="region" [attr.aria-label]="'timeOff.title' | t"><table class="profile-data-table time-off-table">
        <thead class="text-xs text-muted">
          <tr class="border-b border-divider">
            <th class="px-6 py-3 font-normal">{{ 'timeOff.period' | t }}</th>
            <th class="px-6 py-3 font-normal">{{ 'timeOff.type' | t }}</th>
            <th class="px-6 py-3 font-normal">{{ 'timeOff.reason.column' | t }}</th>
            <th class="px-6 py-3 font-normal"></th>
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.groupId) {
            <tr
              class="border-b border-divider align-top last:border-0"
              data-testid="time-off-row"
            >
              <td class="px-6 py-3" data-testid="time-off-period">
                {{ row.period }}
                @if (row.skipped) {
                  <div class="text-xs text-muted" data-testid="time-off-skipped">
                    {{ 'timeOff.skipped' | t: { dates: row.skipped } }}
                  </div>
                }
              </td>
              <td class="px-6 py-3" data-testid="time-off-type">
                {{ row.typeKey | t }}
                @if (row.slots) {
                  <div class="text-xs text-muted">{{ row.slots }}</div>
                }
              </td>
              <td
                class="px-6 py-3 break-words"
                data-testid="time-off-row-reason"
                [class.text-muted]="!row.reason"
              >
                {{ row.reason ?? '—' }}
              </td>
              <td class="px-6 py-3 time-off-actions">
                @if (removing() === row.groupId) {
                  <p class="text-xs text-muted">{{ 'timeOff.remove.confirmText' | t }}</p>
                  <label class="block text-xs text-muted" for="time-off-remove-reason">{{
                    'salon.edit.reason' | t
                  }}</label>
                  <input
                    pInputText
                    id="time-off-remove-reason"
                    class="w-full"
                    data-testid="time-off-remove-reason"
                    [appEditFocus]="'time-off-remove-' + row.groupId"
                    aria-describedby="time-off-remove-reason-error"
                    [formControl]="removeReason"
                    [readonly]="dropping() === row.groupId"
                    [invalid]="removeReasonMarked()"
                    [attr.aria-invalid]="removeReasonMarked()"
                  />
                  @if (removeReasonMarked()) {
                    <app-field-error
                      id="time-off-remove-reason-error"
                      key="field.error.optionalText"
                      [params]="limits.auditReason"
                    />
                  }
                  <button
                    pButton
                    type="button"
                    size="small"
                    severity="danger"
                    data-testid="time-off-remove-confirm"
                    [label]="'timeOff.remove' | t"
                    [disabled]="filing() || removeReasonMarked()"
                    [loading]="dropping() === row.groupId"
                    (click)="drop(row.groupId)"
                  ></button>
                  <button
                    pButton
                    type="button"
                    size="small"
                    severity="secondary"
                    data-testid="time-off-remove-cancel"
                    [text]="true"
                    [label]="'salon.edit.cancel' | t"
                    [disabled]="dropping() === row.groupId"
                    (click)="removing.set(null)"
                  ></button>
                } @else if (writable()) {
                  <button
                    pButton
                    type="button"
                    size="small"
                    severity="danger"
                    icon="pi pi-trash"
                    data-testid="time-off-remove"
                    [id]="'time-off-remove-' + row.groupId"
                    [text]="true"
                    [label]="'timeOff.remove' | t"
                    [disabled]="busy()"
                    (click)="askToRemove(row.groupId)"
                  ></button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table></div>
    } @else {
      <p class="text-sm text-muted" data-testid="time-off-empty">{{ 'timeOff.empty' | t }}</p>
    }
  `,
})
export class TimeOffSection {
  private readonly i18n = inject(I18nService);
  private readonly send = sentSaves(
    listLevel(),
    (refusal) => this.wordRefusal(refusal)[0] ?? null,
  );

  /** The Відсутності to list — the host decides over which dates. */
  readonly groups = input.required<TimeOffGroup[]>();
  /** Today on the venue's clock: a Відсутність may start before it, but not end there. */
  readonly todayDate = input.required<string>();
  /** The stored week of the Майстер: особливі години need a day he works. */
  readonly weeklyHours = input.required<DayHours[]>();
  readonly writable = input(true);
  /** A Майстер салону: his Салон sees the reason too. A Незалежний майстер has none to see it. */
  readonly inSalon = input.required<boolean>();
  /** Files a Відсутність. The request takes `context`, and so does that of `remove`. */
  readonly create =
    input.required<(request: TimeOffCreateRequest, context: HttpContext) => Observable<unknown>>();
  readonly remove =
    input.required<
      (groupId: string, reason: string | undefined, context: HttpContext) => Observable<unknown>
    >();

  /**
   * Something was filed or removed. A new Відсутність replaces older ones on the days they share,
   * so the host reads the list again rather than patching it. A filed one names its first date —
   * the host shows the month it landed in, which need not be the one on screen.
   */
  readonly changed = output<string | null>();

  /** A DAY_OFF filed for several days in a row is listed as a Відпустка, so its choice says both. */
  protected readonly types = OFFERED_TIME_OFF_TYPES.map((value) => ({
    value,
    key: value === 'DAY_OFF' ? ('timeOff.type.DAY_OFF.choice' as const) : TIME_OFF_TYPE_KEYS[value],
  }));

  protected readonly form = new FormGroup({
    type: new FormControl<OfferedTimeOffType>('DAY_OFF', { nonNullable: true }),
    fromDate: new FormControl('', { nonNullable: true }),
    toDate: new FormControl('', { nonNullable: true }),
    start: new FormControl('09:00', { nonNullable: true }),
    end: new FormControl('13:00', { nonNullable: true }),
    reason: reasonControl(TIME_OFF_REASON_MAX_LENGTH),
    auditReason: reasonControl(),
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: null });

  /** The optional Журнал reason of a removal; blank on every asking. */
  protected readonly removeReason = reasonControl();

  protected readonly limits = {
    reason: { max: TIME_OFF_REASON_MAX_LENGTH },
    auditReason: { max: REASON_MAX_LENGTH },
  };
  protected readonly reasonMarked = markedIn(this.form.controls.reason);
  protected readonly auditReasonMarked = markedIn(this.form.controls.auditReason);
  protected readonly removeReasonMarked = markedIn(this.removeReason);

  protected readonly adding = signal(false);
  /** The Відсутність whose removal is asked about, by its `groupId`. */
  protected readonly removing = signal<string | null>(null);
  /** The Відсутність of the form is on its way. */
  protected readonly filing = signal(false);
  /** The Відсутність whose removal is on its way, by its `groupId`. */
  protected readonly dropping = signal<string | null>(null);
  /** A filing or a removal is on its way: no other is begun, and only its own place shows it. */
  protected readonly busy = computed(() => this.filing() || this.dropping() !== null);
  private readonly refused = signal<unknown>(null);
  /** The older Відсутності agreed to be replaced, by `groupId`, until the one typed changes. */
  private replacing: string[] = [];
  /** The last request went over the Записи in the range. */
  private lastConfirmed = false;

  protected readonly rows = computed(() => {
    const locale = this.i18n.locale();
    return this.groups().map((group) => ({
      groupId: group.groupId,
      period: formatPeriod(group.fromDate, group.toDate, locale),
      skipped:
        group.skippedDates?.map((date) => formatCalendarDate(date, locale)).join(', ') || null,
      typeKey: timeOffTypeKey(group),
      slots: timeOffHours(group),
      reason: group.reason ?? null,
    }));
  });

  private readonly issue = computed(() => {
    this.value();
    return timeOffIssue(this.form.getRawValue(), this.todayDate(), this.weeklyHours());
  });

  /** Nothing is told until a date is in: an empty form is not a mistake yet. */
  private readonly toldIssue = computed(() => {
    // One missing date and two are the same issue, so its signal alone says nothing of the first.
    this.value();
    const issue = this.issue();
    const { fromDate, toDate } = this.form.getRawValue();
    return fromDate || toDate ? issue : null;
  });
  protected readonly windowIssue = computed(() => {
    const issue = this.toldIssue();
    return issue && WINDOW_ISSUES.includes(issue) ? issue : null;
  });
  protected readonly datesIssue = computed(() => (this.windowIssue() ? null : this.toldIssue()));

  protected readonly canSave = computed(
    () =>
      !this.busy() && this.issue() === null && !this.reasonMarked() && !this.auditReasonMarked(),
  );

  protected readonly overlap = computed(() => timeOffOverlap(this.refused()));
  protected readonly conflict = computed(() => appointmentsConflict(this.refused()));

  protected readonly refusals = computed(() => {
    const error = this.refused();
    return error instanceof ApiError ? this.wordRefusal(error) : [];
  });

  constructor() {
    this.keepFocusOnRemoval();
    // What was refused was another Відсутність: once it changes, the refusal no longer describes it,
    // and what was agreed to was agreed for that one. Neither reason has a part in what is refused.
    const { reason, auditReason, ...absence } = this.form.controls;
    merge(...Object.values(absence).map((control) => control.valueChanges)).subscribe(() => {
      this.refused.set(null);
      this.replacing = [];
    });
    reportUnsaved(
      computed(() => {
        this.value();
        return this.adding() && !this.filing() && isTimeOffTyped(this.form.getRawValue());
      }),
    );
  }

  /**
   * Once a Відсутність is removed, its row stays, and has the focus again, until the list is read
   * anew: then the focus goes from the row to the list. Without one it goes to «Додати Відсутність»,
   * or to the form open in its place.
   */
  private keepFocusOnRemoval(): void {
    const section = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const injector = inject(Injector);
    effect(() => {
      const listed = this.rows().length > 0;
      // The rows are drawn after this effect: the one that goes is still there.
      if (section.contains(section.ownerDocument.activeElement)) {
        const move = () => {
          const form = listed ? null : section.querySelector('form');
          if (form) {
            focusFirstField(form);
          } else {
            returnFocus(section, listed ? 'time-off-list' : 'time-off-add');
          }
        };
        afterNextRender(move, { injector });
      }
    });
  }

  /** With one of the dates missing, only that one is marked. */
  protected dateMarked(date: 'fromDate' | 'toDate'): boolean {
    const issue = this.datesIssue();
    return issue !== null && (issue !== 'timeOff.issue.dates' || !this.form.controls[date].value);
  }

  protected open(): void {
    this.form.reset();
    this.refused.set(null);
    this.removing.set(null);
    this.adding.set(true);
  }

  /** `confirmed` — the administrator has seen the Записи standing in the range. */
  protected submit(confirmed = false): void {
    if (!this.canSave()) {
      return;
    }
    const { auditReason, ...value } = this.form.getRawValue();
    this.filing.set(true);
    this.refused.set(null);
    this.lastConfirmed = confirmed;
    const sent = this.send();
    const request = this.create()(
      {
        timeOff: {
          ...buildTimeOff(value),
          ...(this.replacing.length > 0 ? { replaceGroupIds: this.replacing } : {}),
          ...withAllowedAppointments(confirmed),
        },
        reason: auditReason.trim() || undefined,
      },
      sent.context(),
    );
    const tell = () => sent.tell({ key: 'timeOff.created' });
    sent.run(request, {
      next: () => {
        tell();
        this.adding.set(false);
        this.changed.emit(value.fromDate);
      },
      late: tell,
      // Any other refusal has already been worded as a toast; the form stays as typed.
      error: (error: unknown) => this.refused.set(error),
      done: () => this.filing.set(false),
    });
  }

  /**
   * The same request again, over the older Відсутності the administrator has seen. One that somebody
   * files after the question about the Записи is asked about too, and that answer stays given.
   */
  protected replace({ timeOff }: TimeOffOverlap): void {
    this.replacing = timeOff.map(({ groupId }) => groupId);
    this.submit(this.lastConfirmed);
  }

  /** What the form says of a refusal that asks nothing; `[]` for any other. */
  private wordRefusal(refusal: ApiError): string[] {
    switch (refusal.code) {
      case MASTER_HOURS_OUTSIDE_SALON_HOURS_CODE:
        return wordHoursRefusals(this.i18n, refusal).map(({ text }) => text);
      case BOOKING_DATE_TOO_FAR_CODE:
        return [this.wordTooFar(refusal)];
      default:
        return [];
    }
  }

  private wordTooFar(refusal: ApiError): string {
    const last = lastDateAllowed(refusal);
    return last
      ? this.i18n.t('timeOff.refusal.tooFar', {
          date: formatCalendarDate(last, this.i18n.locale()),
        })
      : this.i18n.errorMessage(refusal.code);
  }

  protected askToRemove(groupId: string): void {
    this.removeReason.reset();
    this.removing.set(groupId);
  }

  protected drop(groupId: string): void {
    if (this.busy() || this.removeReasonMarked()) {
      return;
    }
    this.dropping.set(groupId);
    const sent = this.send();
    const reason = this.removeReason.value.trim() || undefined;
    const tell = () => sent.tell({ key: 'timeOff.removed' });
    sent.run(this.remove()(groupId, reason, sent.context()), {
      next: () => {
        tell();
        this.closeQuestion(groupId);
        this.changed.emit(null);
      },
      late: tell,
      // Already a toast. `NOT_FOUND` means somebody removed it first — then it is gone here too.
      error: (error: unknown) => {
        this.closeQuestion(groupId);
        if (error instanceof ApiError && error.code === 'NOT_FOUND') {
          this.changed.emit(null);
        }
      },
      done: () => this.dropping.set(null),
    });
  }

  /**
   * The question about this Відсутність only. A press on another row may come before its button is
   * drawn disabled, and what is asked there is not answered by this removal.
   */
  private closeQuestion(groupId: string): void {
    this.removing.update((asked) => (asked === groupId ? null : asked));
  }
}
