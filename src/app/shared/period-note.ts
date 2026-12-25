import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Router } from '@angular/router';
import { I18nService } from '../i18n/i18n.service';
import type { PeriodNote } from './period';
import { formatCalendarDate } from './working-schedule/time-off';

/** The note in words, its days written out. */
export function periodNoteText(i18n: I18nService, { kind, ...days }: PeriodNote): string {
  const locale = i18n.locale();
  return i18n.t(
    `periodNote.${kind}`,
    Object.fromEntries(
      Object.entries(days).map(([end, day]) => [end, formatCalendarDate(day, locale)]),
    ),
  );
}

/**
 * The note given to `router.navigate` as `info` by the navigation now under way, for an address
 * that no longer shows that anything was wrong with the period. It belongs to that navigation only:
 * the next filter, Back and a reload bring none.
 */
export const handedOverNote = (router: Router): PeriodNote | null => {
  const info = router.currentNavigation()?.extras.info;
  // A link of the menu asks something of the scroll instead (`SCROLL_TO`), and that is a string.
  return typeof info === 'object' ? (info as PeriodNote | null) : null;
};

/**
 * The line under the filters that says a period is not shown as it was asked for. It stays in the
 * page while there is nothing to say, since a screen reader only tells what changes in a region it
 * already knows.
 */
@Component({
  selector: 'app-period-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'status',
    class: 'block text-sm text-warning',
    '[class.mb-4]': 'text()',
    'data-testid': 'period-note',
  },
  template: `{{ text() }}`,
})
export class PeriodNoteLine {
  readonly note = input.required<PeriodNote | null>();

  private readonly i18n = inject(I18nService);

  protected readonly text = computed(() => {
    const note = this.note();
    return note && periodNoteText(this.i18n, note);
  });
}
