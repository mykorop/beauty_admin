import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Button } from 'primeng/button';
import { distinctUntilChanged, filter, firstValueFrom, fromEvent, map, merge } from 'rxjs';
import { environment } from '../../environments/environment';
import { AdminSession } from '../core/auth/admin-session';
import { AuthService } from '../core/auth/auth.service';
import { LOGIN_PATH } from '../core/auth/session-expiry';
import { SessionWatch } from '../core/auth/session-watch';
import { PageOpener } from '../core/navigation/page-opener';
import { UnsavedChanges } from '../core/navigation/unsaved-changes';
import type { TranslationKey } from '../i18n/translations';
import { TranslatePipe } from '../i18n/translate.pipe';
import { KeptScroll, SCROLL_TO } from '../shared/kept-scroll';
import { LanguageSwitcher } from '../shared/language-switcher';
import { NAV_SECTIONS } from './nav-sections';
import { UnsavedChangesDialog } from './unsaved-changes.dialog';

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Button,
    TranslatePipe,
    LanguageSwitcher,
    KeptScroll,
    UnsavedChangesDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  host: { '(keydown.escape)': 'closeNavigation()' },
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly session = inject(AdminSession);
  private readonly router = inject(Router);
  private readonly pages = inject(PageOpener);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly document = inject(DOCUMENT);

  protected readonly sections = NAV_SECTIONS;
  protected readonly scrollTo = SCROLL_TO;
  protected readonly stage = environment.stage;
  protected readonly stageLabelKey: TranslationKey = `env.${environment.stage}`;
  /** Read once, as the shell opens: whoever signs in next gets a shell of their own. */
  private readonly tokenEmail = signal<string | null>(null);
  /** The guard opens the shell also when `GET /admin/me` fails; the ID token then names the admin. */
  protected readonly adminEmail = computed(() => this.session.admin()?.email ?? this.tokenEmail());
  protected readonly signingOut = signal(false);
  protected readonly navigationOpen = signal(false);
  private readonly menuToggle = viewChild<ElementRef<HTMLButtonElement>>('menuToggle');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  constructor() {
    inject(SessionWatch).watch(inject(DestroyRef));

    // The search of a list reaches the address after a pause. The page is still the same, so a menu
    // opened meanwhile stays open; Back and Forward from one search to another do close it.
    const pageChanges = this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(({ urlAfterRedirects }) => ({
        path: urlAfterRedirects.split('?')[0],
        byBackOrForward: this.router.currentNavigation()?.trigger === 'popstate',
      })),
      distinctUntilChanged((last, next) => last.path === next.path && !next.byBackOrForward),
    );
    // The width at which styles.css puts the menu beside the page and takes its button away.
    const widthChanges = fromEvent(window.matchMedia('(min-width: 64rem)'), 'change');
    merge(pageChanges, widthChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        // The focus goes to the button only from inside the menu. A wide window hides the button,
        // so there the focus stays on its link.
        if (this.menu()?.nativeElement.contains(this.document.activeElement)) {
          this.closeNavigation();
        } else {
          this.navigationOpen.set(false);
        }
      });

    void this.readTokenEmail();
    // A tab opened over a live session has not loaded the sign-in page. Without it, on a line that
    // answers nothing, «Вийти» would end the session and leave people's data on the screen.
    import('../pages/login/login.page').catch(() => undefined);
  }

  protected closeNavigation(): void {
    if (!this.navigationOpen()) return;
    this.navigationOpen.set(false);
    this.menuToggle()?.nativeElement.focus();
  }

  protected async signOut(): Promise<void> {
    // Before the session ends: whoever stays goes on with it.
    if (!(await firstValueFrom(this.unsaved.mayLeave()))) return;
    this.signingOut.set(true);
    await this.auth.signOut();
    this.session.clear();
    await this.pages.leaveFor(LOGIN_PATH);
  }

  private async readTokenEmail(): Promise<void> {
    const email = (await this.auth.storedIdTokenClaims())?.['email'];
    this.tokenEmail.set(typeof email === 'string' ? email : null);
  }
}
