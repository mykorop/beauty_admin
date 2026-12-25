import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, fromEvent, merge, startWith, switchMap } from 'rxjs';
import { PageOpener } from '../navigation/page-opener';
import { AuthService } from './auth.service';

/**
 * Takes the panel off the screen once the session it was opened with has left this browser, whoever
 * ended it: the page is full of people's data and goes on working from memory. The same address is
 * loaded anew, and `adminGuard` leads it to the sign-in form, or opens it to whoever is signed in
 * by then.
 */
@Injectable({ providedIn: 'root' })
export class SessionWatch {
  private readonly auth = inject(AuthService);
  private readonly pages = inject(PageOpener);
  private readonly document = inject(DOCUMENT);
  /** Whom the shell opens to, by the `sub` of the token. */
  private admin: string | null = null;

  /**
   * For the guard, before it asks anybody whether the session is good: what happens to the session
   * in the meantime is then seen as soon as the shell opens.
   */
  async rememberAdmin(): Promise<void> {
    this.admin = await this.auth.storedSub();
  }

  /**
   * For the shell: looks at once, and again until the shell is gone, so the sign-in form is never
   * touched. An event only says when to look. A tab that slept hears of a sign-out after somebody
   * has signed in again: the same administrator, whose page stays, or another one. For the same
   * reason nobody is signed out here.
   */
  watch(shell: DestroyRef): void {
    merge(
      this.auth.endedElsewhere,
      // A page the browser kept in its memory may have heard nothing: Back shows it as it was.
      fromEvent(this.document.defaultView!, 'pageshow'),
      fromEvent(this.document, 'visibilitychange').pipe(
        filter(() => this.document.visibilityState === 'visible'),
      ),
    )
      .pipe(
        startWith(null),
        switchMap(() => this.auth.storedSub()),
        filter((sub) => sub === null || sub !== this.admin),
        takeUntilDestroyed(shell),
      )
      .subscribe(() => this.pages.openAnew());
  }
}
