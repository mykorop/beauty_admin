import { inject, Injectable } from '@angular/core';
import { type Params, PRIMARY_OUTLET, Router } from '@angular/router';
import { filter, from, ignoreElements, map, type Observable, of, switchMap } from 'rxjs';
import { masterPath } from '../../core/api/admin-api-url';
import { type Master, MastersClient } from '../../core/api/masters.client';
import type { ProfileReadOptions } from '../../core/api/profile.client';
import type { CardScope } from '../../shared/profile-card/card-scope';
import {
  type CardAdapter,
  type CardHeader,
  cardRoutes,
  type Loaded,
  type ProfileCardKind,
} from '../../shared/profile-card/profile-card.model';
import { profileHeader } from '../../shared/profile-status';
import { shownName } from '../../shared/shown-name';

/**
 * The tabs that his card inside a Салон has as well. «Каталог послуг» is not one of them: there,
 * `services` are his Копії of the Салон's Каталог, not a Каталог of his own.
 */
const TABS_IN_SALON = ['profile', 'schedule', 'appointments', 'reviews', 'history', 'activity'];

/**
 * How a Незалежний майстер's card reads and describes him.
 *
 * A Майстер салону reached by this address is not shown here at all — his card is the one inside
 * his Ростер, and a read the reader waits for that finds him on one leads straight there, to the
 * same tab if that card has it. That is also why Блокування is offered here: only a Незалежний
 * майстер is his own listing, and only his own listing can leave search.
 */
@Injectable({ providedIn: 'root' })
export class MasterCardAdapter implements CardAdapter<string, Master, null> {
  private readonly masters = inject(MastersClient);
  private readonly router = inject(Router);

  read(masterId: string): Observable<Loaded<Master, null>> {
    return this.readUnlessOnRoster(masterId).pipe(
      map((master) => ({ profile: master, context: null })),
    );
  }

  /** In the background a Майстер now on a Ростер answers nothing: the reader is left where he is. */
  reload({ profile }: Loaded<Master, null>, options?: ProfileReadOptions): Observable<Master> {
    return options?.inBackground
      ? this.masters.get(profile.masterId, options).pipe(filter((master) => !master.salon?.current))
      : this.readUnlessOnRoster(profile.masterId);
  }

  header({ profile }: Loaded<Master, null>): CardHeader {
    const salon = profile.salon;
    return {
      ...profileHeader(profile, profile.name),
      context: salon && {
        kind: 'formerSalon',
        name: shownName(salon.name, salon.salonId),
        leftAt: salon.leftAt,
      },
    };
  }

  scope({ profile }: Loaded<Master, null>): CardScope {
    const base = masterPath(profile.masterId);
    return {
      kind: 'master',
      base,
      timezone: profile.timezone,
      writable: profile.status !== 'deleted',
      collaborationEnded: false,
      capabilities: {
        avatar: true,
        roster: null,
        scheduleBounds: null,
        profileEdit: base,
        appointmentsThroughSalon: null,
        block: true,
        bulkCancel: true,
      },
      audit: { type: 'master', id: profile.masterId },
      reviews: { about: { masterId: profile.masterId } },
      // A Незалежний майстер is his own Місце: what he did, and all that happened there.
      activity: {
        subjects: [
          { kind: 'account', id: profile.masterId },
          { kind: 'place', id: profile.masterId },
        ],
        owner: null,
      },
    };
  }

  /**
   * The Майстер, unless he is on a Ростер now: that card is the one inside the Салон, and its
   * address is the real one. A read that lands after the card moved on is dropped before it gets
   * here, so it sends nobody anywhere.
   */
  private readUnlessOnRoster(masterId: string): Observable<Master> {
    return this.masters
      .get(masterId)
      .pipe(
        switchMap((master) =>
          master.salon?.current
            ? this.openInSalon(master.salon.salonId, master.masterId)
            : of(master),
        ),
      );
  }

  /** Answers nothing, and fails when that card does not open: this one then stops loading. */
  private openInSalon(salonId: string, masterId: string): Observable<never> {
    const { tab, queryParams } = this.tabInSalon();
    return from(
      this.router.navigate(['/salons', salonId, 'masters', masterId, tab], {
        replaceUrl: true,
        queryParams,
      }),
    ).pipe(ignoreElements());
  }

  /** The tab in the address, with its filters; «Профіль» for one that card does not have. */
  private tabInSalon(): { tab: string; queryParams: Params } {
    const { root, queryParams } = this.router.parseUrl(this.router.url);
    // `/independent-masters/<id>/<tab>`
    const tab = root.children[PRIMARY_OUTLET]?.segments[2]?.path;
    return TABS_IN_SALON.includes(tab) ? { tab, queryParams } : { tab: 'profile', queryParams: {} };
  }
}

/** The card of one Незалежний майстер, opened by his id. */
export const MASTER_CARD: ProfileCardKind<string, Master, null> = {
  adapter: MasterCardAdapter,
  tabs: [
    {
      path: 'profile',
      labelKey: 'salon.tab.profile',
      load: () => import('./master-profile.tab').then((m) => m.MasterProfileTab),
    },
    {
      path: 'schedule',
      labelKey: 'salonMaster.tab.schedule',
      load: () =>
        import('../../shared/working-schedule/working-schedule.tab').then(
          (m) => m.WorkingScheduleTab,
        ),
    },
    {
      path: 'services',
      labelKey: 'salon.tab.services',
      load: () =>
        import('../../shared/service-catalog/service-catalog.tab').then((m) => m.ServiceCatalogTab),
    },
    {
      path: 'appointments',
      labelKey: 'salon.tab.appointments',
      load: () =>
        import('../../shared/appointments/appointments.tab').then((m) => m.AppointmentsTab),
    },
    {
      path: 'reviews',
      labelKey: 'salon.tab.reviews',
      load: () => import('../../shared/reviews/reviews.tab').then((m) => m.ReviewsTab),
    },
    {
      path: 'media',
      labelKey: 'salon.tab.media',
      load: () => import('../../shared/media/media.tab').then((m) => m.MediaTab),
    },
    {
      path: 'history',
      labelKey: 'salon.tab.history',
      load: () => import('../../shared/audit/audit-history').then((m) => m.AuditHistory),
    },
    {
      path: 'activity',
      labelKey: 'salon.tab.activity',
      load: () => import('../../shared/activity/activity.tab').then((m) => m.ActivityTab),
    },
  ],
  back: { link: () => '/independent-masters', labelKey: 'master.backToList' },
  copy: {
    notFound: 'master.notFound',
    deletedBanner: 'master.deletedBanner',
    deletedBannerNoDate: 'master.deletedBannerNoDate',
    blockedBanner: 'master.blockedBanner',
    blockMessages: { block: 'block.message.master', unblock: 'unblock.message.master' },
    historyEmpty: 'master.history.empty',
  },
};

export const MASTER_CARD_ROUTES = cardRoutes(MASTER_CARD.tabs);
