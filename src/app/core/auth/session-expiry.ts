import { inject, Injectable } from '@angular/core';
import { type Params, Router, type UrlTree } from '@angular/router';
import { PageOpener } from '../navigation/page-opener';
import { UnsavedChanges } from '../navigation/unsaved-changes';
import { AuthService } from './auth.service';

export const LOGIN_PATH = '/login';

/** Whether `url` is the login screen itself — and not merely a path that begins the same way. */
export function isLoginUrl(url: string): boolean {
  return /^\/login(?:[/?#]|$)/.test(url);
}

/**
 * What happens when the session cannot be renewed any more: sign out and show the login screen,
 * remembering the address so that signing in again lands on the same page. If an action was refused
 * for it, the screen also says that the action was not done.
 */
@Injectable({ providedIn: 'root' })
export class SessionExpiry {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly pages = inject(PageOpener);
  private readonly unsaved = inject(UnsavedChanges);

  // Shared, so a burst of refused requests produces one sign-out and one navigation.
  private inFlight: Promise<void> | null = null;
  /** Of the same burst: an action is among the refused requests, the first or a later one. */
  private undone = false;

  /** `undone`: the refused request was an action, and it is certain that nothing of it was done. */
  async expire({ undone }: { undone: boolean }): Promise<void> {
    this.inFlight ??= this.signOutAndRedirect().finally(() => {
      this.inFlight = null;
      this.undone = false;
    });
    await this.refusedLate({ undone });
  }

  /**
   * The same for a request whose session had ended before it was refused. Nobody is signed out for
   * it: somebody else may be signed in by then. After «Вийти» there is no reason to correct.
   */
  async refusedLate({ undone }: { undone: boolean }): Promise<void> {
    this.undone ||= undone && this.inFlight !== null;
    await Promise.all([this.inFlight, undone && this.correctReason()]);
  }

  private async signOutAndRedirect(): Promise<void> {
    // Mid-navigation (a guard's request was refused) the address to come back to is the one being
    // navigated to; `router.url` is still the page being left. While that page asks about what is
    // typed on it, nobody has left it yet, and it is the one to come back to.
    const returnUrl = this.unsaved.asked() ? this.router.url : this.address();
    await this.auth.signOut();

    if (isLoginUrl(returnUrl)) {
      return;
    }
    const reason = this.undone ? 'sessionExpiredUndone' : 'sessionExpired';
    await this.pages.leaveFor(this.loginUrl({ returnUrl, reason }));
  }

  /**
   * A read may have been refused before the action: then the login screen is open, or on its way,
   * with a reason that says nothing of the action. Not to be put off until it is open: if its file
   * does not come, the panel is loaded anew at the address it was to open at.
   */
  private async correctReason(): Promise<void> {
    const { queryParams } = this.router.parseUrl(this.address());
    if (queryParams['reason'] !== 'sessionExpired') {
      return;
    }
    const url = this.loginUrl({ ...queryParams, reason: 'sessionExpiredUndone' });
    // An open screen changes its words in place, in the history too.
    await (isLoginUrl(this.router.url)
      ? this.pages.open(this.router.serializeUrl(url))
      : this.pages.leaveFor(url));
  }

  /** The address being navigated to, or else the one that is open. */
  private address(): string {
    const navigation = this.router.getCurrentNavigation();
    return navigation ? this.router.serializeUrl(navigation.extractedUrl) : this.router.url;
  }

  private loginUrl(queryParams: Params): UrlTree {
    return this.router.createUrlTree([LOGIN_PATH], { queryParams });
  }
}
