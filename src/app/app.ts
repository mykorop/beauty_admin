import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NavigationEnd, NavigationError, Router, RouterOutlet } from '@angular/router';
import { Toast } from 'primeng/toast';
import { filter, take } from 'rxjs';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Toast],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full' },
  // Bottom right: «Вийти» and the buttons of every page heading stand at the top right.
  template: `
    <p-toast
      position="bottom-right"
      data-testid="toast"
      [pt]="{ closeButton: { autofocus: false } }"
    />
    <router-outlet />
  `,
})
export class App {
  constructor() {
    const loadingSign = inject(DOCUMENT).querySelector('.panel-loading');
    // Not on `NavigationCancel`: every redirect to the sign-in form starts with one, and the window
    // would be empty again until the form comes.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd || event instanceof NavigationError),
        take(1),
      )
      .subscribe(() => loadingSign?.remove());
  }
}
