import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Tag } from 'primeng/tag';
import {
  SALON_INVITE_STATUS_SEVERITY,
  SalonMastersClient,
} from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { announceLoads } from '../../shared/announcer';
import { feed } from '../../shared/feed';
import { FocusAddedRow } from '../../shared/focus-added-row';
import { formatPercent } from '../../shared/percent';
import { cardDates, loadedCard } from '../../shared/profile-card/loaded-card';
import { LoadFailed } from '../../shared/load-failed';
import { specializationLabel } from '../../shared/specialization';
import { SALON_CARD } from './salon-card';

/**
 * «Інвайти»: what the Салон has sent, newest first — to answer «the master never got the
 * invitation». Read-only: the panel neither sends nor revokes one. A row expires 7 days after
 * it was sent, whatever the answer (`CODE_INVITE_TTL_DAYS` in salon-api), and DynamoDB removes it
 * usually within two days more, so an empty list does not mean that none was ever sent.
 */
@Component({
  selector: 'app-salon-invites-tab',
  imports: [ButtonDirective, FocusAddedRow, LoadFailed, Tag, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows(); as rows) {
      <div
        class="profile-table-scroll"
        tabindex="0"
        role="region"
        [attr.aria-label]="'salon.tab.invites' | t"
      >
        <table class="profile-data-table">
          <thead class="text-xs text-muted">
            <tr class="border-b border-divider">
              <th class="px-4 py-3 font-normal">{{ 'invites.column.email' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'master.field.specialization' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'master.field.commissionPercent' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'invites.column.status' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'invites.column.createdAt' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'invites.column.expiresAt' | t }}</th>
            </tr>
          </thead>
          <tbody #list>
            @for (row of rows; track row.invite.inviteId) {
              <tr class="border-b border-divider align-top last:border-0" data-testid="invite-row">
                <td class="px-4 py-3">{{ row.invite.email }}</td>
                <td class="px-4 py-3">{{ row.specialization }}</td>
                <td class="px-4 py-3" data-testid="invite-commission">{{ row.commission }}</td>
                <td class="px-4 py-3">
                  <p-tag
                    data-testid="invite-status"
                    [severity]="row.statusSeverity"
                    [value]="row.statusKey | t"
                  />
                  @if (row.invite.deliveryFailed) {
                    <div class="mt-1 text-xs text-danger" data-testid="invite-delivery-failed">
                      {{ 'invites.deliveryFailed' | t }}
                    </div>
                  }
                  @if (row.invite.respondedAt) {
                    <div class="mt-1 text-xs text-muted">
                      {{
                        'invites.respondedAt' | t: { date: dates.dateTime(row.invite.respondedAt) }
                      }}
                    </div>
                  }
                </td>
                <td class="px-4 py-3">{{ dates.dateTime(row.invite.createdAt) }}</td>
                <td class="px-4 py-3" data-testid="invite-expiresAt">
                  {{ dates.dateTime(row.invite.expiresAt) }}
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="py-8 text-center text-muted" data-testid="invites-empty">
                  {{ 'invites.empty' | t }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="mt-2 text-xs text-muted" data-testid="invites-note">
        {{ 'invites.readonly' | t }}
      </p>
      @if (invites.hasMore()) {
        <div class="mt-3">
          <button
            pButton
            type="button"
            severity="secondary"
            size="small"
            data-testid="invites-more"
            [appFocusAddedRow]="list"
            [feed]="invites"
            [label]="'history.more' | t"
            [loading]="invites.loading()"
            (click)="invites.loadMore()"
          ></button>
        </div>
      }
    } @else if (invites.failed()) {
      <app-load-failed testId="invites-failed" (retry)="invites.reload()" />
    } @else {
      <p class="content-state text-muted" role="status" data-testid="invites-loading">
        {{ 'common.loading' | t }}
      </p>
    }
  `,
})
export class SalonInvitesTab {
  private readonly i18n = inject(I18nService);
  private readonly client = inject(SalonMastersClient);
  protected readonly dates = cardDates();
  private readonly salonId = loadedCard(SALON_CARD).profile().salonId;

  protected readonly invites = feed({
    query: () => this.salonId,
    read: (salonId, cursor) => this.client.invites(salonId, cursor),
  });

  protected readonly rows = computed(
    () =>
      this.invites.items()?.map((invite) => ({
        invite,
        specialization: specializationLabel(this.i18n, invite.specialization),
        commission: formatPercent(this.i18n.locale(), invite.commissionPercent),
        statusKey: `invites.status.${invite.status}` satisfies TranslationKey,
        statusSeverity: SALON_INVITE_STATUS_SEVERITY[invite.status] ?? 'secondary',
      })) ?? null,
  );

  constructor() {
    announceLoads(() =>
      this.invites.failed() ? 'card.failed' : this.invites.items() && 'announce.loaded',
    );
  }
}
