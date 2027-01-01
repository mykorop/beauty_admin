import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import {
  provideRouter,
  TitleStrategy,
  withComponentInputBinding,
  withNavigationErrorHandler,
  withRouterConfig,
} from '@angular/router';
import { FilterService, MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { Select } from 'primeng/select';
import { routes } from './app.routes';
import { adminApiInterceptor } from './core/api/admin-api.interceptor';
import { provideSentry, sentryHttpInterceptor } from './core/monitoring/sentry';
import { tellPageNotLoaded } from './core/navigation/page-not-loaded';
import { PageTitleStrategy } from './i18n/page-title.strategy';
import { providePrimeNGTexts } from './i18n/primeng-texts';
import { KeptFocus } from './shared/kept-focus';
import { renderOnEscape } from './shared/list-escape';
import { matchesSearch } from './shared/text-search';
import { BookMePreset } from './theme/bookme-preset';

// PrimeNG finds a component's entry in `pt` by its class name, which a minified build shortens, or by
// `componentName`, which its `Select` does not set (20.4). Without this `pt.select` works in
// development and does nothing on prod.
Object.assign(Select.prototype, { componentName: 'Select' });

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withNavigationErrorHandler(tellPageNotLoaded),
      // «Залишитися» after Back returns to the entry of the card. By default the router would write
      // the card over the entry it had gone back to, and the next Back would miss that page.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    { provide: TitleStrategy, useClass: PageTitleStrategy },
    // Sentry's first: it reports the `ApiError` the `admin-api` interceptor hands the caller.
    provideHttpClient(withInterceptors([sentryHttpInterceptor, adminApiInterceptor])),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: BookMePreset,
        options: {
          darkModeSelector: '.bookme-dark',
          cssLayer: { name: 'primeng', order: 'theme, base, primeng, components, utilities' },
        },
      },
      // PrimeNG names the arrow of every select «dropdown trigger», in English whatever the language.
      // The combobox beside it already says and does everything, so a screen reader skips the arrow.
      pt: { select: { dropdown: { 'aria-hidden': 'true' } } },
    }),
    providePrimeNGTexts(),
    // `contains` is what the filter of every `p-select` asks, one option and one field at a time.
    // PrimeNG's own knows neither ș and ț nor two words in another order.
    provideAppInitializer(() => inject(FilterService).register('contains', matchesSearch)),
    // Nothing injects it, so it is made here.
    provideAppInitializer(() => void inject(KeptFocus)),
    provideAppInitializer(renderOnEscape),
    // One app-wide instance: the interceptor adds to it, the root `<p-toast>` renders it.
    MessageService,
    provideSentry(),
  ],
};
