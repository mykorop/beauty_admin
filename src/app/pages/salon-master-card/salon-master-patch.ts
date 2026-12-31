import type { SalonMaster, SalonMasterFields, SalonMasterPatch } from '../../core/api/salon-masters.client';
import { waitingProposal } from './commission-proposal';
import { hasLeftSalon } from './salon-master-card';

/** The edit form as typed: the Комісія may be emptied. */
export type SalonMasterFormValue = {
  specialization: string;
  commissionPercent: number | null;
};

export function toSalonMasterFormValue(master: SalonMaster): SalonMasterFormValue {
  return {
    specialization: master.specialization,
    commissionPercent: master.commissionPercent,
  };
}

/**
 * What the form changed against the link it was opened with — the body of the PATCH. A field typed
 * over and put back is not a change. The link's status is not a field of this form at all, and the
 * Комісія of a Майстер who has left is none any more, even one typed before the card knew of it.
 * Nor is the figure the Салон's side already waits with: sent again, it would ask him a second time.
 * The one he asks for himself is a change, for the Салон has not agreed to it.
 */
export function buildSalonMasterPatch(master: SalonMaster, value: SalonMasterFormValue): SalonMasterPatch {
  const waiting = waitingProposal(master);
  const typed = value.commissionPercent ?? master.commissionPercent;
  const alreadyProposed = waiting?.proposedBy === 'salon' && waiting.percent === typed;
  const after: SalonMasterFields = {
    specialization: value.specialization || master.specialization,
    commissionPercent: hasLeftSalon(master) || alreadyProposed ? master.commissionPercent : typed,
  };
  return Object.fromEntries(
    Object.entries(after).filter(([field, next]) => next !== master[field as keyof SalonMasterFields]),
  );
}
