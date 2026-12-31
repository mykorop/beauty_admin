import { Injectable } from '@angular/core';
import { catchError, type Observable, of, switchMap } from 'rxjs';

/**
 * How old the Базові показники shown last on the dashboard are, so that a list opened after them
 * does not contradict them.
 *
 * Each route of `admin-api` keeps the listings in a memory of its own, for a few minutes: «Оновити»
 * on the dashboard rebuilds the copy its figures are counted from, and the list behind a tile may
 * still be the one from before. A list older than the figures is therefore asked for once more,
 * rebuilt. Only a list is measured by the dashboard, never the dashboard by a list: each would find
 * the other newer, and going back and forth would read the whole table every time.
 */
@Injectable({ providedIn: 'root' })
export class ShownDashboard {
  private builtAt: string | null = null;

  /** The dashboard shows the figures built at `builtAt`. */
  record(builtAt: string): void {
    this.builtAt = builtAt;
  }

  /**
   * The list for an opening of its screen, in two requests at most. The older list is not handed
   * over while the rebuilt one is on its way, only when that one is refused. A rebuilt list may be
   * older too, as the two times come from the clocks of two containers: it is taken as it is.
   */
  rebuiltIfOlder<List extends { builtAt: string }>(
    fetch: (options: { refresh: boolean }) => Observable<List>,
  ): Observable<List> {
    return fetch({ refresh: false }).pipe(
      switchMap((list) =>
        this.isNewerThan(list)
          ? fetch({ refresh: true }).pipe(catchError(() => of(list)))
          : of(list),
      ),
    );
  }

  private isNewerThan(list: { builtAt: string }): boolean {
    return this.builtAt !== null && Date.parse(this.builtAt) > Date.parse(list.builtAt);
  }
}
