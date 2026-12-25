import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { CommissionProposal } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { formatPercent } from '../../shared/percent';
import { cardDates } from '../../shared/profile-card/loaded-card';

/**
 * A new Комісія that waits for an answer, in one line: who asks for it, how much and since when, and
 * who has to answer. The same on the card of a Майстер салону and in the form that may replace it.
 */
@Component({
  selector: 'app-commission-proposal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block text-sm' },
  template: `{{ text() }}`,
})
export class CommissionProposalLine {
  private readonly i18n = inject(I18nService);
  private readonly dates = cardDates();

  readonly proposal = input.required<CommissionProposal>();

  protected readonly text = computed(() => {
    const { percent, proposedBy, viaAdmin, proposedAt } = this.proposal();
    return this.i18n.t(`salonMaster.commission.waiting.${viaAdmin ? 'admin' : proposedBy}`, {
      percent: formatPercent(this.i18n.locale(), percent),
      date: this.dates.day(proposedAt),
    });
  });
}
