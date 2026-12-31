import type { HttpContext } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { finalize, type Observable } from 'rxjs';
import { ApiError, HOURS_REFUSAL_CODES } from '../../core/api/api-error';
import type { DayHours } from '../../core/api/master-schedule.model';
import { reportUnsaved } from '../../core/navigation/unsaved-changes';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { AnswerInView } from '../answer-in-view';
import { FieldError } from '../field-error';
import { REASON_MAX_LENGTH } from '../field-limits';
import { reasonControl } from '../field-rules';
import { HeldChoice } from '../held-choice';
import { markedIn } from '../marked-field';
import { listLevel } from '../profile-card/card-lifetime';
import { sentSaves } from '../sent-save';
import { WEEK_ORDER, weekdayName } from '../weekday';
import { appointmentsConflict } from './appointments-conflict';
import { AppointmentsConflictView } from './appointments-conflict.view';
import { EditConflictView, isEditConflict } from './edit-conflict.view';
import { wordHoursRefusals } from './hours-refusal-wording';
import {
  buildHoursWeek,
  type DayFormValue,
  daysOutsideBounds,
  formatSlots,
  toWeekFormValue,
} from './week-hours';

/**
 * The whole resulting week, all seven days, and the optional Журнал reason. `seenHours` is the week
 * the editor was filled with, as it was read: it is saved over no other. With
 * `allowExistingAppointments` it is saved over the Записи it leaves standing, once they were seen.
 */
export type WeekHoursSaveRequest = {
  days: DayHours[];
  seenHours: DayHours[];
  reason?: string;
  allowExistingAppointments?: boolean;
};

const dayGroup = (day: DayFormValue) =>
  new FormGroup({
    isOpen: new FormControl(day.isOpen, { nonNullable: true }),
    start: new FormControl(day.start, { nonNullable: true, validators: [Validators.required] }),
    end: new FormControl(day.end, { nonNullable: true, validators: [Validators.required] }),
  });

type DayGroup = ReturnType<typeof dayGroup>;

/**
 * Editing a stored week — the Години роботи of a Салон or the тижневі години of a Майстер: each day
 * open or closed, with one window. Always sends the whole week, through the `save` it was handed:
 * it knows neither whose week this is nor whether the Майстер works in a Салон. Given `bounds`, it
 * shows them next to each day. The domain stays the judge — a refused week is worded here rule by
 * rule, and the form stays as typed so the administrator can fix exactly that. A week that live
 * Записи would no longer fit — the Майстер's, or for Години роботи anyone's on the Ростер — is
 * refused over them: they are named here, and the same week is saved over them once the
 * administrator confirms. Nothing is cancelled.
 *
 * What is typed is compared with the week the editor was filled with, and saved over that one alone.
 * Once somebody else has changed it, the editor says so and saves nothing more until it is filled
 * anew.
 */
@Component({
  selector: 'app-week-hours-editor',
  imports: [
    ReactiveFormsModule,
    AnswerInView,
    AppointmentsConflictView,
    ButtonDirective,
    EditConflictView,
    FieldError,
    HeldChoice,
    InputText,
    Message,
    RouterLink,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './week-hours.editor.html',
})
export class WeekHoursEditor implements OnInit {
  private readonly i18n = inject(I18nService);
  /** Of the refusals the editor words, the first sentence is enough once it has been left. */
  private readonly send = sentSaves(
    listLevel(),
    (refusal) => wordHoursRefusals(this.i18n, refusal)[0].text,
  );

  /** The stored week the editor opens on. */
  readonly stored = input.required<DayHours[]>();
  /** The week this one has to stay inside — the Години роботи of the Майстер's Салон. `null`: none. */
  readonly bounds = input<DayHours[] | null>(null);
  /**
   * The address of a Майстер's Робочий графік, for the Години роботи his own week may stand in the
   * way of: the refusal links to it, in a new tab, so that the week typed here stays.
   */
  readonly masterScheduleLink = input<((masterId: string) => string[]) | null>(null);
  /** Writes the week and answers with it as stored. The request takes `context`. */
  readonly save =
    input.required<
      (request: WeekHoursSaveRequest, context: HttpContext) => Observable<DayHours[]>
    >();
  /** Reads the stored week anew. Brings nothing when that is refused, which is already a toast. */
  readonly reload = input.required<() => Observable<DayHours[]>>();
  readonly savedMessage = input<TranslationKey>('hours.edit.saved');

  readonly saved = output<DayHours[]>();
  /** Saved or cancelled — either way the tab goes back to reading. */
  readonly closed = output<void>();

  /** Indexed by `dayOfWeek`; the template walks it Monday first. */
  protected readonly week = new FormArray<DayGroup>([]);
  protected readonly reason = reasonControl();
  protected readonly reasonLimits = { max: REASON_MAX_LENGTH };
  protected readonly reasonMarked = markedIn(this.reason);
  protected readonly form = new FormGroup({ week: this.week, reason: this.reason });
  protected readonly busy = signal(false);
  private readonly refused = signal<unknown>(null);

  private readonly value = toSignal(this.week.valueChanges, { initialValue: null });
  /** What the form was filled with: `stored` may be read anew under it. */
  private readonly opened = signal<DayHours[]>([]);

  protected readonly rows = computed(() => {
    const locale = this.i18n.locale();
    const stored = this.opened();
    return WEEK_ORDER.map((dayOfWeek) => {
      const slots = stored.find((day) => day.dayOfWeek === dayOfWeek && day.isOpen)?.slots ?? [];
      return {
        dayOfWeek,
        name: weekdayName(locale, dayOfWeek),
        // More windows than this editor can hold.
        split: slots.length > 1 ? formatSlots(slots) : null,
        bounds: this.boundsOf(dayOfWeek),
      };
    });
  });

  private readonly days = computed(() => {
    this.value();
    if (this.week.controls.some((day) => this.missesHour(day))) {
      return null;
    }
    return this.changes();
  });

  /** Only a hint: the save stays open, and the domain answers for the rule. */
  protected readonly outside = computed(() => {
    this.value();
    return new Set(daysOutsideBounds(this.week.getRawValue(), this.bounds()));
  });

  /** Somebody else has changed the week since the form was filled; only filling it anew helps. */
  protected readonly stale = computed(() => isEditConflict(this.refused()));

  protected readonly canSave = computed(
    () => !this.busy() && !this.stale() && this.days() !== null && !this.reasonMarked(),
  );

  protected readonly conflict = computed(() => appointmentsConflict(this.refused()));

  /** The rules a refused week broke — not the Записи in its way, which the conflict names. */
  protected readonly refusals = computed(() => {
    const error = this.refused();
    if (!(error instanceof ApiError) || this.conflict() || this.stale()) {
      return [];
    }
    const linkOf = this.masterScheduleLink();
    return wordHoursRefusals(this.i18n, error).map(({ text, master }) => ({
      text,
      schedule: master && linkOf ? { link: linkOf(master.id), masterName: master.name } : null,
    }));
  });

  constructor() {
    // The Записи were named for the week that was sent: once it changes, they no longer fit it. A
    // broken rule stays in sight while it is being fixed.
    this.week.valueChanges.subscribe(() => {
      if (this.conflict()) {
        this.refused.set(null);
      }
    });
    reportUnsaved(
      computed(() => {
        this.value();
        return !this.busy() && this.changes() !== null;
      }),
    );
  }

  ngOnInit(): void {
    this.opened.set(this.stored());
    for (const day of toWeekFormValue(this.stored())) {
      this.week.push(dayGroup(day), { emitEvent: false });
    }
  }

  /**
   * A closed day goes with no hours, so whatever stands in its fields holds nothing back; opened
   * again, it shows them as they were left.
   */
  protected missesHour(day: DayGroup): boolean {
    return day.controls.isOpen.value && day.invalid;
  }

  /**
   * A touched split day is one window from here on, also typed back to the span it was opened with:
   * the note under it says from then on what saving will do.
   */
  protected touched(dayOfWeek: number): boolean {
    this.value();
    return this.week.at(dayOfWeek).dirty;
  }

  /** The week as typed, or `null` when it is the one the form was filled with. */
  private changes(): DayHours[] | null {
    const touched = this.week.controls.flatMap((day, dayOfWeek) => (day.dirty ? [dayOfWeek] : []));
    return buildHoursWeek(this.opened(), this.week.getRawValue(), new Set(touched));
  }

  /** What a day has to fit in, as the row shows it; `null` when nothing bounds this week. */
  private boundsOf(dayOfWeek: number): string | null {
    const bounds = this.bounds();
    if (!bounds?.length) {
      return null;
    }
    const day = bounds.find((candidate) => candidate.dayOfWeek === dayOfWeek);
    return day?.isOpen && day.slots.length > 0 ? formatSlots(day.slots) : this.i18n.t('hours.closed');
  }

  /** `confirmed` — the administrator has seen the Записи the week leaves standing. */
  protected submit(confirmed = false): void {
    const days = this.days();
    if (!days || !this.canSave()) {
      return;
    }
    this.busy.set(true);
    this.refused.set(null);
    const sent = this.send();
    const request = this.save()(
      {
        days,
        seenHours: this.opened(),
        reason: this.reason.value.trim() || undefined,
        allowExistingAppointments: confirmed,
      },
      sent.context(),
    );
    const tell = () => sent.tell({ key: this.savedMessage() });
    sent.run(request, {
      next: (stored) => {
        tell();
        this.saved.emit(stored);
        this.closed.emit();
      },
      late: tell,
      // Any other refusal has already been worded as a toast; the form stays as typed.
      error: (error: unknown) =>
        this.refused.set(
          error instanceof ApiError && HOURS_REFUSAL_CODES.includes(error.code) ? error : null,
        ),
      done: () => this.busy.set(false),
    });
  }

  /** Drops the week as typed and fills the form with the one stored now. The reason stays. */
  protected fillAnew(): void {
    this.busy.set(true);
    this.reload()()
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe((stored) => {
        this.opened.set(stored);
        this.week.reset(toWeekFormValue(stored));
        this.refused.set(null);
      });
  }
}
