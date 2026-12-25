import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import { distinctUntilChanged } from 'rxjs';
import {
  type AppointmentDetails,
  type AppointmentsDay,
  AppointmentsClient,
  type AppointmentsDayState,
  type AppointmentStatus,
} from '../../core/api/appointments.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { announceLoads } from '../../shared/announcer';
import { formatBuiltAt } from '../../shared/built-at';
import { TableRunFollower } from '../../shared/table-run';
import { TableRunProgress } from '../../shared/table-run-progress';
import { TableRunRecheck } from '../../shared/table-run-recheck';
import { gatheredRows } from './gathered-rows';
import { PlatformAppointmentsTable } from './platform-appointments.table';

/**
 * Every Запис of one day of the platform.
 *
 * No index files Записи by day, so the backend answers «every Запис on the 23rd» only by reading the
 * whole table — never on a request, always in a worker, the Детальна статистика's own machinery
 * (ADR-0003). So this is that dashboard section's shape rather than a table's: a button that starts
 * the gathering, a bar that follows it, and the last list the day was gathered into, dated by when
 * the table was read. A day gathered before opens at once; one never gathered says so and waits for
 * the button.
 *
 * The status filter cuts the gathered day in the browser — the whole day is already here, and a
 * second full read of the table to drop the rows this one has would be the costliest filter there is.
 * What the table has taken in is kept here, so that every cut has it, until a gathering has read it.
 */
@Component({
  selector: 'app-appointments-day',
  imports: [
    Button,
    Message,
    PlatformAppointmentsTable,
    TableRunProgress,
    TableRunRecheck,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      #section
      tabindex="-1"
      [attr.aria-label]="'platformAppointments.filter.day' | t"
      data-testid="appointments-day"
    >
      <div class="mb-3 flex flex-wrap items-center gap-3">
        <p class="max-w-3xl text-sm text-muted">{{ 'platformAppointments.day.hint' | t }}</p>
        <span class="flex-1"></span>
        @if (builtAt(); as builtAt) {
          <span class="text-sm text-muted" data-testid="appointments-day-built-at">{{
            'platformAppointments.day.builtAt' | t: { time: builtAt }
          }}</span>
        }
        <p-button
          data-testid="appointments-day-run"
          icon="pi pi-refresh"
          size="small"
          [label]="
            (result() ? 'platformAppointments.day.rerun' : 'platformAppointments.day.run') | t
          "
          [disabled]="runs.loading()"
          [loading]="runs.busy()"
          (onClick)="runs.start()"
        />
      </div>

      <app-table-run-progress
        testId="appointments-day"
        wording="platformAppointments.day"
        [runs]="runs"
      />

      @if (failureKey(); as failureKey) {
        <p-message class="mb-4 block" severity="warn" data-testid="appointments-day-failed">
          {{ failureKey | t }}
          @if (result()) {
            {{ 'platformAppointments.day.previousResult' | t }}
          }
        </p-message>
      }

      <app-table-run-recheck
        testId="appointments-day"
        loadFailedKey="platformAppointments.day.loadFailed"
        followFailedKey="platformAppointments.day.followFailed"
        [runs]="runs"
        [focusAfter]="section"
      />

      @if (runs.loading()) {
        <p class="text-muted" data-testid="appointments-day-loading">
          {{ 'common.loading' | t }}
        </p>
      }

      @if (neverGathered()) {
        <p class="text-muted" data-testid="appointments-day-never">
          {{ 'platformAppointments.day.never' | t }}
        </p>
      }

      @if (rows(); as rows) {
        <div class="transition-opacity" [class.opacity-60]="runs.running()">
          <app-platform-appointments-table
            [appointments]="rows"
            [cutBy]="status()"
            [emptyKey]="status() ? 'appointments.emptyFiltered' : 'platformAppointments.day.empty'"
            (takenIn)="keep($event)"
          />
        </div>
      }
    </section>
  `,
})
export class AppointmentsDaySection {
  /** The day of the platform's calendar, `YYYY-MM-DD`. */
  readonly date = input.required<string>();
  readonly status = input<AppointmentStatus | null>(null);

  private readonly client = inject(AppointmentsClient);
  private readonly i18n = inject(I18nService);

  /** The day's last gathering and its last list, read for each day and followed while it reads. */
  protected readonly runs = new TableRunFollower<AppointmentsDayState>({
    read: () => this.client.day(this.date()),
    start: () => this.client.startDay(this.date()),
  });

  /**
   * The list as the last gathering left it — the same list for as long as it is the same
   * gathering. Every poll of a new one answers with the previous list again, and a list that
   * changed identity each time would have the Запис open in it read again every two seconds.
   */
  protected readonly result = computed<AppointmentsDay | null>(
    () => this.runs.state()?.result ?? null,
    { equal: (left, right) => left?.runId === right?.runId },
  );
  protected readonly neverGathered = computed(
    () => this.runs.state() !== null && !this.runs.run() && !this.result(),
  );

  /** The Записи the table has read or had answered since the section was opened, as they came. */
  private readonly changes = signal<readonly AppointmentDetails[]>([]);

  /**
   * Untracked: the table has drawn a change by itself. A list handed in for it would have the open
   * Запис read again, or drop a Запис just cancelled from under its card.
   */
  protected readonly rows = computed(() => {
    const result = this.result();
    const status = this.status();
    return result
      ? gatheredRows(result, untracked(this.changes)).filter(
          (row) => !status || row.status === status,
        )
      : null;
  });

  protected readonly failureKey = computed(() => {
    const run = this.runs.run();
    return run?.status === 'failed'
      ? (`platformAppointments.day.failed.${run.errorCode ?? 'FAILED'}` as TranslationKey)
      : null;
  });

  protected readonly builtAt = computed(() =>
    formatBuiltAt(this.result()?.builtAt, this.i18n.locale()),
  );

  constructor() {
    announceLoads(() => (this.runs.loaded() ? 'announce.loaded' : null));
    // Another day is another question: whatever was read or followed for the last one is dropped
    // with its answer.
    toObservable(this.date)
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(() => this.runs.load());
  }

  protected keep(change: AppointmentDetails): void {
    this.changes.update((changes) => [...changes, change]);
  }
}
