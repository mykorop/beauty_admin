import { computed, inject, type Signal } from '@angular/core';
import { tap } from 'rxjs';
import {
  COMMISSION_PROPOSAL_CHANGED_CODE,
  EDIT_CONFLICT_CODE,
  refusedWith,
} from '../../core/api/api-error';
import type { SalonMaster } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { formatPercent } from '../../shared/percent';
import { actionLevel } from '../../shared/profile-card/card-lifetime';
import { loadedCard } from '../../shared/profile-card/loaded-card';
import { sentActions } from '../../shared/sent-action';
import { waitingProposal } from './commission-proposal';
import { SALON_MASTER_CARD } from './salon-master-card';

/** «Відкликати» of a new Комісія that waits for the Майстер, as its button draws it. */
export type CommissionWithdrawal = {
  /** The proposal that waits was made from the panel, and the card may still be changed. */
  readonly offered: Signal<boolean>;
  /** On its way: it is not sent twice. */
  readonly busy: Signal<boolean>;
  withdraw(): void;
};

/**
 * Takes back the new Комісія proposed from the panel that the Майстер has not agreed to yet: the one
 * in force goes on applying, and nobody is told. Only the author may do it, so a proposal of the
 * Салон or a request of the Майстер is never offered.
 *
 * It goes under the `updatedAt` of the card, which every answer to a proposal and every new one
 * moves: what is no longer there to take back is refused, and the card reads the link again. Once the
 * card has been left, only the outcome is told, with the name of the Майстер (`sentActions`).
 *
 * Made in an injection context of the card of a Майстер салону.
 */
export function commissionWithdrawal(): CommissionWithdrawal {
  const card = loadedCard(SALON_MASTER_CARD);
  const i18n = inject(I18nService);
  const level = actionLevel();
  const send = sentActions(level);
  const busy = level.state(false);

  const offered = computed(
    () => card.scope().writable && waitingProposal(card.profile())?.viaAdmin === true,
  );

  return {
    offered,
    busy: busy.asReadonly(),
    withdraw: () => {
      if (busy() || !offered()) {
        return;
      }
      busy.set(true);
      const sent = send(card.subject());
      const request = card.update({ patch: { commissionProposal: null } }, sent.context()).pipe(
        tap({
          error: (error: unknown) => {
            if (refusedWith(error, EDIT_CONFLICT_CODE)) {
              // Left unsaid by `update`, which has the card read again. Its own words speak of a form.
              sent.refuse(COMMISSION_PROPOSAL_CHANGED_CODE);
            }
          },
        }),
      );
      const tell = ({ commissionPercent }: SalonMaster): void =>
        sent.tell({
          key: 'salonMaster.commission.withdrawn',
          params: { current: formatPercent(i18n.locale(), commissionPercent) },
        });
      sent.run(request, {
        next: tell,
        late: tell,
        error: (error) => {
          if (refusedWith(error, COMMISSION_PROPOSAL_CHANGED_CODE)) {
            card.refresh();
          }
        },
        done: () => busy.set(false),
      });
    },
  };
}
