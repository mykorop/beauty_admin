import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationError, Router, RouterOutlet } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Toast } from 'primeng/toast';
import { filter, take } from 'rxjs';
import { ToldRefusals } from './core/api/told-refusals';
import { AuthService } from './core/auth/auth.service';
import { Announcer } from './shared/announcer';
import { ToastMessage } from './shared/toast-message';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Toast, ToastMessage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full' },
  // Bottom right: «Вийти» and the buttons of every page heading stand at the top right.
  template: `
    <p-toast position="bottom-right" data-testid="toast">
      <ng-template #headless let-message let-closeFn="closeFn">
        <app-toast-message [message]="message" (closed)="closeFn($event)" />
      </ng-template>
    </p-toast>
    <router-outlet />
    <!-- Last in the reading order, yet pinned to the top: there it cannot make the page longer. -->
    <span class="sr-only top-0 left-0" role="status" data-testid="announcements">{{
      announcer.said()
    }}</span>
  `,
})
export class App {
  protected readonly announcer = inject(Announcer);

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

    // What is still on screen may name a profile, and the sign-in form is anybody's to see.
    const messages = inject(MessageService);
    const refusals = inject(ToldRefusals);
    inject(AuthService)
      .signingOut.pipe(takeUntilDestroyed())
      .subscribe(() => {
        messages.clear();
        refusals.forget();
      });
  }
}
