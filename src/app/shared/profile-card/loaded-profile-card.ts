import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  type IsActiveMatchOptions,
  NavigationEnd,
  type Params,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { Message } from 'primeng/message';
import { Tag } from 'primeng/tag';
import { filter } from 'rxjs';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { UpcomingAppointments } from '../appointments/upcoming-appointments';
import { BlockAction } from '../block-action/block-action';
import { ListAddress } from '../profile-table/list-address';
import { reasonAction } from '../reason-dialog/reason-action';
import { CardStore } from './card-store';
import { cardDates, LOADED_CARD, type LoadedCardOfKind } from './loaded-card';
import type { CardAdapter, Loaded, ProfileCardKind, Versioned } from './profile-card.model';

/** A tab is open whatever its filters are: the parameters its link carries do not decide it. */
const TAB_MATCH: IsActiveMatchOptions = {
  paths: 'subset',
  queryParams: 'ignored',
  matrixParams: 'ignored',
  fragment: 'ignored',
};

/**
 * A profile card whose profile has loaded: the way back, the title and the state tag, the banners
 * that explain a state that is not active, Блокування, the tab strip and the tab in it. The kind
 * only says what its profile is called and how it reads (`ProfileCardKind`); everything else is
 * the same on every card.
 *
 * Блокування is offered here rather than on a tab — it is about the whole profile, and the banner
 * that explains the state sits right under the button. So is «N майбутніх Записів»: it is the
 * Клієнти of this profile that Блокування leaves standing, and the number belongs next to the
 * decision that created them, not inside the Записи tab.
 *
 * It is the one place the loaded profile is handed to the tabs (`LOADED_CARD`), and it exists only
 * while there is one: built anew for each opening of the card (`ProfileCard`), with every tab in it.
 */
@Component({
  selector: 'app-loaded-profile-card',
  imports: [
    BlockAction,
    Message,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    Tag,
    TranslatePipe,
    UpcomingAppointments,
  ],
  providers: [{ provide: LOADED_CARD, useFactory: () => inject(LoadedProfileCard).handOver() }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'profile-card' },
  template: `
    @let header = view();
    <a
      class="profile-back"
      data-testid="card-back"
      [routerLink]="backLink()"
      [queryParams]="backParams()"
    >
      <i class="pi pi-arrow-left" aria-hidden="true"></i>
      {{ kind().back.labelKey | t }}
    </a>
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <h1 class="min-w-0 text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="card-title">
        {{ header.title || '—' }}
      </h1>
      <p-tag
        data-testid="card-status"
        [severity]="header.tag.severity"
        [value]="header.tag.labelKey | t"
      />
      @if (header.owner) {
        <p-tag severity="info" data-testid="card-owner" [value]="'roster.ownerMaster' | t" />
      }
      <div class="ml-auto flex flex-wrap items-center gap-2">
        @if (blockable()) {
          <app-block-action
            [blocked]="!!header.blocked"
            [subject]="header.subject"
            [action]="block"
            [upcomingCount]="upcomingCount()"
            (cancelUpcoming)="offerUpcomingCancel()"
          />
        }
      </div>
    </div>
    @if (header.context; as context) {
      @if (context.kind === 'salon') {
        <p class="profile-context -mt-2 mb-4 text-sm text-muted" data-testid="card-context">
          {{ (context.presentCard ? 'salonMaster.formerInSalon' : 'salonMaster.inSalon') | t }}
          <a class="font-medium hover:underline" [routerLink]="['/salons', context.salonId]">{{
            context.name || '—'
          }}</a>
          @if (context.presentCard; as presentCard) {
            ·
            <a
              class="font-medium hover:underline"
              data-testid="card-present"
              [routerLink]="presentCard"
              >{{ 'salonMaster.presentCard' | t }}</a
            >
          }
        </p>
      } @else {
        <p class="profile-context -mt-2 mb-4 text-sm text-muted" data-testid="card-former-salon">
          {{ 'master.formerSalon' | t: { salon: context.name, date: dates.day(context.leftAt) } }}
        </p>
      }
    }
    @if (header.deleted; as deleted) {
      <p-message
        class="mb-4 block"
        severity="error"
        icon="pi pi-trash"
        data-testid="card-deleted-banner"
      >
        {{
          deleted.bannerKey ??
            (deleted.at ? kind().copy.deletedBanner : kind().copy.deletedBannerNoDate)
            | t: { date: dates.dateTime(deleted.at) }
        }}
      </p-message>
    }
    @if (header.blocked; as blocked) {
      @if (kind().copy.blockedBanner; as banner) {
        <p-message
          class="mb-4 block"
          severity="warn"
          icon="pi pi-ban"
          data-testid="card-blocked-banner"
        >
          <span class="whitespace-pre-line">{{
            banner | t: { date: dates.dateTime(blocked.at), reason: blocked.reason || '—' }
          }}</span>
        </p-message>
      }
    }
    @if (scope().capabilities.bulkCancel) {
      <app-upcoming-appointments
        [subject]="header.subject"
        [warn]="!header.active"
        [asked]="block.open()"
        [(count)]="upcomingCount"
      />
    }
    <nav class="profile-tabs">
      @for (tab of kind().tabs; track tab.path) {
        <a
          class="profile-tab"
          data-testid="card-tab"
          [routerLink]="[tab.path]"
          [queryParams]="tabParams()[tab.path]"
          routerLinkActive="is-active"
          [routerLinkActiveOptions]="tabMatch"
          ariaCurrentWhenActive="page"
          >{{ tab.labelKey | t }}</a
        >
      }
    </nav>
    <section class="profile-content">
      <router-outlet />
    </section>
  `,
})
export class LoadedProfileCard {
  private readonly store = inject(CardStore);
  private readonly route = inject(ActivatedRoute);
  private readonly listAddress = inject(ListAddress);

  readonly kind = input.required<ProfileCardKind<unknown, Versioned, unknown>>();
  /** The kind's own adapter — resolved once, by the card. */
  readonly adapter = input.required<CardAdapter<unknown, Versioned, unknown>>();
  readonly loaded = input.required<Loaded<Versioned, unknown>>();

  protected readonly view = computed(() => this.adapter().header(this.loaded()));
  protected readonly scope = computed(() => this.adapter().scope(this.loaded()));
  protected readonly backLink = computed(() => this.kind().back.link(this.loaded()));
  /** The search, filters, sorting and page of the list this card was opened from. */
  protected readonly backParams = computed(() => this.listAddress.queryParamsOf(this.backLink()));
  protected readonly dates = cardDates(this.scope);

  /** Where the kind offers it, and never on a Видалений profile — every write action refuses there. */
  protected readonly blockable = computed(
    () => this.scope().capabilities.block && this.scope().writable,
  );

  /** Блокування, or its lifting — which way is the profile's state as the reason is confirmed. */
  protected readonly block = reasonAction({
    run: (reason) => this.store.toggleBlock(reason),
    toast: (header) => (header.blocked ? 'block.done' : 'unblock.done'),
  });

  /** Filled by `app-upcoming-appointments`; the Блокування dialog states it before it asks. */
  protected readonly upcomingCount = signal<number | null>(null);

  private readonly upcoming = viewChild(UpcomingAppointments);

  /**
   * The filters each tab was left with, by its path, so that its link opens it that way again. They
   * live in the address, which names one tab at a time, and are kept for this opening of the card.
   */
  protected readonly tabParams = signal<Record<string, Params>>({});
  protected readonly tabMatch = TAB_MATCH;

  constructor() {
    this.keepTabParams();
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.keepTabParams());
  }

  private keepTabParams(): void {
    const tab = this.route.snapshot.firstChild;
    const path = tab?.routeConfig?.path;
    if (path) {
      this.tabParams.update((kept) => ({ ...kept, [path]: tab.queryParams }));
    }
  }

  /**
   * The Блокування dialog offered the масове скасування and the administrator took it. Блокування
   * itself is left alone: the two decisions each keep their own confirmation and their own reason.
   */
  protected offerUpcomingCancel(): void {
    this.block.dismiss();
    this.upcoming()?.ask();
  }

  /** What the tabs are given (`LOADED_CARD`): made once, for whichever asks for it first. */
  handOver(): LoadedCardOfKind {
    return {
      kind: this.kind(),
      profile: computed(() => this.loaded().profile),
      context: computed(() => this.loaded().context),
      scope: this.scope,
      update: (change) => this.store.update(change),
      reload: () => this.store.reload(),
      change: (request, fold) => this.store.change(request, fold),
    };
  }
}
