import { inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, type Params, PRIMARY_OUTLET, Router } from '@angular/router';
import { filter } from 'rxjs';

/**
 * The address a list of profiles was left at, for the «До списку …» of the cards opened from it.
 *
 * The search, the filters, the sorting and the page of a list live in its address alone
 * (`ProfileTablePage`), and a card has an address of its own. So the list's is kept here while the
 * administrator stays in its section — on a card, between its tabs, on the Список майстрів and the
 * Майстри салону inside `/salons` — and forgotten with the first address outside it: a card opened
 * from another section leads to the whole list, not to a search made an hour ago, and the login
 * screen is outside as well, so nothing of it is left to whoever signs in next.
 *
 * It sees nothing of what happened before it was made, so it is the list that makes it.
 */
@Injectable({ providedIn: 'root' })
export class ListAddress {
  private readonly router = inject(Router);
  private readonly leftAt = signal<{ path: string; queryParams: Params } | null>(null);

  constructor() {
    this.follow();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.follow());
  }

  /** The parameters the list at `path` was left with; `null` if the way here did not start there. */
  queryParamsOf(path: string): Params | null {
    const address = this.leftAt();
    return address?.path === path ? address.queryParams : null;
  }

  /** A section's own address is its list; everything under it is a card. */
  private follow(): void {
    const { root, queryParams } = this.router.parseUrl(this.router.url);
    const [section, ...card] = root.children[PRIMARY_OUTLET]?.segments ?? [];
    const path = `/${section?.path ?? ''}`;
    if (card.length === 0) {
      this.leftAt.set({ path, queryParams });
    } else if (this.leftAt()?.path !== path) {
      this.leftAt.set(null);
    }
  }
}
