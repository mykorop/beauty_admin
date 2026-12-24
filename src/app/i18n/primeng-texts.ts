import { effect, type EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import { PrimeNG } from 'primeng/config';
import { I18nService } from './i18n.service';

/**
 * The strings PrimeNG brings itself (an empty list, the names a screen reader meets) in the panel's
 * language, also after a switch. PrimeNG keeps them in a plain field, not a signal: what is already
 * on screen reads the new ones when it is next checked. For the paginators that is at once
 * (`e2e/primeng-texts.spec.ts`).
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
