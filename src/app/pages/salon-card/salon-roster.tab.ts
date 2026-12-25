import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Tag } from 'primeng/tag';
import { Subject } from 'rxjs';
import { type RosterMaster, SalonMastersClient } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { announceLoads } from '../../shared/announcer';
import { type NameListItem, NameList } from '../../shared/name-list/name-list';
import { formatPercent } from '../../shared/percent';
import { PersonAvatar } from '../../shared/person-avatar';
import { cardDates, loadedCard } from '../../shared/profile-card/loaded-card';
import { LoadFailed, retriedOn } from '../../shared/load-failed';
import { ROSTER_STATUS_SEVERITY } from '../../shared/profile-status';
import { formatRating } from '../../shared/rating';
import { shownName, ShownNamePipe } from '../../shared/shown-name';
import { specializationLabel } from '../../shared/specialization';
import { SALON_CARD } from './salon-card';

/**
 * Ростер: everyone linked to the Салон, ended collaborations included, each with the Копії he holds
 * here — counted, and named behind the count. Read-only by design — a master gets here by accepting
 * an Інвайт and by nothing else, so there is no «add» on this tab.
 */
@Component({
  selector: 'app-salon-roster-tab',
  imports: [LoadFailed, NameList, PersonAvatar, RouterLink, ShownNamePipe, Tag, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows(); as rows) {
      <div
        class="profile-table-scroll"
        tabindex="0"
        role="region"
        [attr.aria-label]="'salon.tab.roster' | t"
      >
        <table class="profile-data-table">
          <thead class="text-xs text-muted">
            <tr class="border-b border-divider">
              <th class="px-4 py-3 font-normal">{{ 'roster.column.master' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'master.field.specialization' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'roster.column.status' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'roster.column.services' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'master.field.commissionPercent' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'salon.field.rating' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'master.field.joinedAt' | t }}</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows; track row.master.masterId) {
              <tr class="border-b border-divider last:border-0" data-testid="roster-row">
                <td class="px-4 py-3">
                  <div class="flex items-center gap-3">
                    <app-person-avatar
                      class="size-9"
                      data-testid="roster-avatar"
                      [url]="row.master.masterAvatar"
                    />
                    <div>
                      <a
                        class="font-medium hover:underline"
                        data-testid="roster-name"
                        [routerLink]="['/salons', salonId, 'masters', row.master.masterId]"
                        >{{ row.master.masterName | shownName }}</a
                      >
                      @if (row.master.isOwner) {
                        <p-tag
                          class="ml-2"
                          severity="info"
                          data-testid="roster-owner"
                          [value]="'roster.ownerMaster' | t"
                        />
                      }
                      <div class="text-xs text-muted">{{ row.master.email }}</div>
                    </div>
                  </div>
                </td>
                <td class="px-4 py-3">{{ row.specialization }}</td>
                <td class="px-4 py-3">
                  <p-tag
                    data-testid="roster-status"
                    [severity]="row.statusSeverity"
                    [value]="row.statusKey | t"
                  />
                </td>
                <td class="px-4 py-3" data-testid="roster-services">
                  <app-name-list
                    testId="roster-services"
                    [count]="row.services.length"
                    [items]="row.services"
                    [label]="'roster.column.services' | t"
                  />
                </td>
                <td class="px-4 py-3" data-testid="roster-commission">{{ row.commission }}</td>
                <td class="px-4 py-3">
                  <span data-testid="roster-rating">{{ row.rating }}</span>
                  @if (row.master.reviewCount > 0) {
                    <span class="text-muted">
                      · {{ 'salon.value.reviews' | t: { count: row.master.reviewCount } }}</span
                    >
                  }
                </td>
                <td class="px-4 py-3">{{ row.joinedAt }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="py-8 text-center text-muted" data-testid="roster-empty">
                  {{ 'roster.empty' | t }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="mt-2 text-xs text-muted" data-testid="roster-invite-only">
        {{ 'roster.inviteOnly' | t }}
      </p>
    } @else if (failed()) {
      <app-load-failed testId="roster-failed" (retry)="retries.next()" />
    } @else {
      <p class="content-state text-muted" role="status" data-testid="roster-loading">
        {{ 'common.loading' | t }}
      </p>
    }
  `,
})
export class SalonRosterTab {
  private readonly i18n = inject(I18nService);
  private readonly dates = cardDates();

  protected readonly salonId = loadedCard(SALON_CARD).profile().salonId;
  private readonly masters = signal<RosterMaster[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly retries = new Subject<void>();

  protected readonly rows = computed(() => {
    const locale = this.i18n.locale();
    return (
      this.masters()?.map((master) => ({
        master,
        specialization: specializationLabel(this.i18n, master.specialization),
        statusKey: `roster.status.${master.status}` satisfies TranslationKey,
        statusSeverity: ROSTER_STATUS_SEVERITY[master.status] ?? 'secondary',
        commission: formatPercent(locale, master.commissionPercent),
        rating: formatRating(locale, master.rating, master.reviewCount),
        joinedAt: this.dates.day(master.joinedAt),
        services: (master.services ?? []).map((service): NameListItem => ({
          id: service.serviceId,
          label: shownName(service.name),
          note: service.isOffered === false ? this.i18n.t('roster.services.notOffered') : undefined,
          link: ['/salons', this.salonId, 'masters', master.masterId, 'services'],
        })),
      })) ?? null
    );
  });

  constructor() {
    announceLoads(() => (this.failed() ? 'card.failed' : this.masters() && 'announce.loaded'));
    inject(SalonMastersClient)
      .roster(this.salonId)
      .pipe(retriedOn(this.retries, this.failed), takeUntilDestroyed())
      .subscribe((roster) => this.masters.set(roster.items));
  }
}
