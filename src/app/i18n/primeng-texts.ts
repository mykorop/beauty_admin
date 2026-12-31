import { effect, type EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import type { Translation } from 'primeng/api';
import { PrimeNG } from 'primeng/config';
import { I18nService } from './i18n.service';

/** The names in a calendar, capital as in the Календар of a Робочий графік, and the week from Monday. */
function calendarNames(locale: string): Translation {
  const names = (options: Intl.DateTimeFormatOptions, dates: number[]): string[] => {
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    return dates.map((date) => {
      const name = format.format(date);
      return name[0].toLocaleUpperCase(locale) + name.slice(1);
    });
  };
  const months = Array.from({ length: 12 }, (_, month) => Date.UTC(2024, month));
  // From Sunday, as PrimeNG counts them: 7 January 2024 was one.
  const days = Array.from({ length: 7 }, (_, day) => Date.UTC(2024, 0, 7 + day));
  return {
    monthNames: names({ month: 'long' }, months),
    monthNamesShort: names({ month: 'short' }, months),
    dayNames: names({ weekday: 'long' }, days),
    dayNamesShort: names({ weekday: 'short' }, days),
    dayNamesMin: names({ weekday: 'short' }, days),
    firstDayOfWeek: 1,
  };
}

/**
 * The strings PrimeNG brings itself (an empty list, the calendar of a date field, the names a
 * screen reader meets) in the panel's language, also after a switch. PrimeNG keeps them in a plain
 * field, not a signal: what is already on screen reads the new ones when it is next checked. For the
 * paginators that is at once (`e2e/primeng-texts.spec.ts`).
 *
 * Two names are out of its reach: a dialog takes its «×» from `closeAriaLabel` only, and the arrow
 * of a select has a fixed one, hidden in `app.config.ts`.
 */
export function providePrimeNGTexts(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const i18n = inject(I18nService);
    const primeng = inject(PrimeNG);

    effect(() =>
      primeng.setTranslation({
        emptyMessage: i18n.t('list.empty'),
        emptyFilterMessage: i18n.t('list.empty'),
        ...calendarNames(i18n.locale()),
        chooseDate: i18n.t('dateField.choose'),
        chooseMonth: i18n.t('dateField.month'),
        chooseYear: i18n.t('dateField.year'),
        prevMonth: i18n.t('schedule.calendar.prev'),
        nextMonth: i18n.t('schedule.calendar.next'),
        prevYear: i18n.t('dateField.prevYear'),
        nextYear: i18n.t('dateField.nextYear'),
        prevDecade: i18n.t('dateField.prevDecade'),
        nextDecade: i18n.t('dateField.nextDecade'),
        aria: {
          // `setTranslation` replaces `aria` whole: what is not worded here has to be carried over.
          ...primeng.translation.aria,
          listLabel: i18n.t('list.options'),
          firstPageLabel: i18n.t('list.page.first'),
          prevPageLabel: i18n.t('list.page.previous'),
          nextPageLabel: i18n.t('list.page.next'),
          lastPageLabel: i18n.t('list.page.last'),
          rowsPerPageLabel: i18n.t('list.page.size'),
          close: i18n.t('common.close'),
        },
      }),
    );
  });
}
