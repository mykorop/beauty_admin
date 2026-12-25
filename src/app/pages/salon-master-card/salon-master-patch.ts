import type { SalonMaster, SalonMasterFields, SalonMasterPatch } from '../../core/api/salon-masters.client';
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
 */
export function buildSalonMasterPatch(master: SalonMaster, value: SalonMasterFormValue): SalonMasterPatch {
  const after: SalonMasterFields = {
    specialization: value.specialization || master.specialization,
    commissionPercent: hasLeftSalon(master)
      ? master.commissionPercent
      : (value.commissionPercent ?? master.commissionPercent),
  };
  return Object.fromEntries(
    Object.entries(after).filter(([field, next]) => next !== master[field as keyof SalonMasterFields]),
  );
}
