import { Location } from '@angular/common';
import { ErrorHandler, inject } from '@angular/core';
import { NavigationError, Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { filter, take } from 'rxjs';
import { I18nService } from '../../i18n/i18n.service';
import { refusalMessage } from '../api/admin-api.interceptor';

/**
 * What the panel says when a navigation fails, wherever it started: nearly always the file of a
 * page, of a card's tab or of the panel's frame did not come. The router stays on the old page and
 * says nothing by itself.
 *
 * With no page open yet there is no old page either: the message is then all the window shows, so
 * it stays until it is closed.
 */
export function tellPageNotLoaded({ error, url }: NavigationError): void {
  const router = inject(Router);
  const location = inject(Location);
  const nothingOpened = router.lastSuccessfulNavigation === null;

  // Here and not where the navigation started, because some of those catch the failure. Sentry takes
  // one error object once, so a click is not reported a second time.
  inject(ErrorHandler).handleError(error);
  inject(MessageService).add({
    ...refusalMessage(inject(I18nService), 'PAGE_NOT_LOADED'),
    sticky: nothingOpened,
  });

  if (nothingOpened) {
    // The router is about to put its last good address back, and with none that is `/`: the reload
    // the message speaks of would open «Дашборд». The event comes once it has done so.
    router.events
      .pipe(
        filter((event) => event instanceof NavigationError),
        take(1),
      )
      .subscribe(() => location.replaceState(url));
  }
}
