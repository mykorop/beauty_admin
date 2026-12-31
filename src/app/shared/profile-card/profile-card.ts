import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../announcer';
import { SCROLL_TO } from '../kept-scroll';
import { LoadFailed } from '../load-failed';
import { ListAddress } from '../profile-table/list-address';
import { CardLifetime } from './card-lifetime';
import { CardStore } from './card-store';
import { LoadedProfileCard } from './loaded-profile-card';
import type { ProfileCardKind, Versioned } from './profile-card.model';

/**
 * A profile card, of whichever kind: opens on the profile its ids name, and opens anew on every
 * other id the router hands it. While the profile is read it says so; then either the loaded card
 * (`LoadedProfileCard`) or why there is none — a profile that is not there, or a read that failed,
 * which the interceptor has already worded as a toast. The way back stands above all of them: a card
 * without a profile has no other way onward of its own, and a profile that arrives leaves the link,
 * and the focus on it, where they are.
 *
 * A Видалений profile opens like any other, under a banner that says it is read-only.
 */
@Component({
  selector: 'app-profile-card',
  imports: [LoadedProfileCard, LoadFailed, RouterLink, TranslatePipe],
  providers: [CardLifetime, CardStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    <a
      class="profile-back"
      data-testid="card-back"
      [routerLink]="backLink()"
      [queryParams]="backParams()"
      [info]="scrollTo.placeLeft"
    >
      <i class="pi pi-arrow-left" aria-hidden="true"></i>
      {{ kind().back.labelKey | t }}
    </a>
    <!-- Keyed by the opening: the card and every tab in it are built anew for each one, however
    soon its profile lands. -->
    @for (shown of shown(); track shown.opening) {
      <app-loaded-profile-card [kind]="kind()" [adapter]="adapter()" [loaded]="shown.loaded" />
    } @empty {
      @if (store.failure() === 'notFound') {
        <p class="text-muted" data-testid="card-not-found">{{ kind().copy.notFound | t }}</p>
      } @else if (store.failure() === 'failed') {
        <app-load-failed testId="card-failed" (retry)="store.open(adapter(), ids())" />
      } @else {
        <p class="text-muted" role="status" data-testid="card-loading">
          {{ 'common.loading' | t }}
        </p>
      }
    }
  `,
})
export class ProfileCard<I, P extends Versioned, C> {
  private readonly injector = inject(Injector);
  private readonly listAddress = inject(ListAddress);
  protected readonly store = inject(CardStore);

  readonly kind = input.required<ProfileCardKind<I, P, C>>();
  /** Whose card: one id, or a pair — as the kind's adapter reads them. */
  readonly ids = input.required<I>();

  protected readonly adapter = computed(() => this.injector.get(this.kind().adapter));

  protected readonly backLink = computed(() => this.kind().back.link(this.ids()));
  /** The search, filters, sorting and page of the list this card was opened from. */
  protected readonly backParams = computed(() => this.listAddress.queryParamsOf(this.backLink()));
  protected readonly scrollTo = SCROLL_TO;

  protected readonly shown = computed(() => {
    const loaded = this.store.loaded();
    return loaded ? [{ opening: this.store.opening(), loaded }] : [];
  });

  constructor() {
    announceLoads(() => {
      switch (this.store.failure()) {
        case 'notFound':
          return this.kind().copy.notFound;
        case 'failed':
          return 'card.failed';
        default:
          return this.store.loaded() && 'announce.loaded';
      }
    });
    // The router reuses a card between two profiles, and between two visits to one: every id it is
    // handed opens the card anew.
    effect(() => {
      const adapter = this.adapter();
      const ids = this.ids();
      untracked(() => this.store.open(adapter, ids));
    });
  }
}
