import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ProgressBar } from 'primeng/progressbar';
import { I18nService } from '../i18n/i18n.service';
import type { TableRunFollower, TableRunState } from './table-run';

/**
 * How far a run over the whole table has got: the bar, and the rows read so far under it. A screen
 * reader hears once that the run is under way and once that it has succeeded; how far it is, it
 * reads on the bar. A run that failed and a read that failed have messages of their own; when a
 * check after a failed read finds the run still reading, it hears again that it is under way.
 */
@Component({
  selector: 'app-table-run-progress',
  imports: [ProgressBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The hidden status is placed absolutely: `relative` keeps it inside what scrolls.
  host: { class: 'relative block' },
  template: `
    @if (runs().running()) {
      <div class="mb-4 max-w-xl" [attr.data-testid]="testId() + '-progress'">
        <!-- p-progressbar has no role and always states a value: without an estimate there is none. -->
        <div
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          [attr.aria-label]="name()"
          [attr.aria-valuenow]="runs().progress()"
          [attr.aria-valuetext]="text()"
        >
          <p-progressbar
            aria-hidden="true"
            styleClass="h-2"
            [mode]="runs().progress() === null ? 'indeterminate' : 'determinate'"
            [value]="runs().progress() ?? 0"
            [showValue]="false"
          />
        </div>
        <p class="mt-1 text-sm text-muted" [attr.data-testid]="testId() + '-progress-text'">
          {{ text() }}
        </p>
      </div>
    }
    <!-- Always here: a live region that comes together with its text is not announced. -->
    <span class="sr-only" role="status">{{ news() }}</span>
  `,
})
export class TableRunProgress {
  private readonly i18n = inject(I18nService);

  readonly runs = input.required<TableRunFollower<TableRunState>>();
  /** The prefix of the copy keys that word this run: `<wording>.running`, `<wording>.succeeded`… */
  readonly wording = input.required<'stats.detailed' | 'platformAppointments.day'>();
  /** `<testId>-progress` on the bar with its text, `<testId>-progress-text` on the text. */
  readonly testId = input.required<string>();

  protected readonly name = computed(() => this.i18n.t(`${this.wording()}.progressName`));

  protected readonly text = computed(() => {
    const run = this.runs().run();
    if (!run) {
      return '';
    }
    const count = new Intl.NumberFormat(this.i18n.locale());
    return run.estimatedItems
      ? this.i18n.t(`${this.wording()}.progress`, {
          scanned: count.format(run.scannedItems),
          estimated: count.format(run.estimatedItems),
        })
      : this.i18n.t(`${this.wording()}.progressCount`, {
          scanned: count.format(run.scannedItems),
        });
  });

  protected readonly news = computed(() => {
    // After a failed read nobody knows whether the run still reads, and the message says so.
    if (this.runs().running() && !this.runs().followFailed()) {
      return this.i18n.t(`${this.wording()}.running`);
    }
    return this.runs().justSucceeded() ? this.i18n.t(`${this.wording()}.succeeded`) : '';
  });
}
