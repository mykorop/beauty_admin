import type {
  CommissionProposal,
  SalonMaster,
  SalonMasterPatch,
} from '../../core/api/salon-masters.client';

/**
 * The new Комісія that waits for an answer on a working link. An ended one may still hold an old
 * proposal, and nobody can answer it there.
 */
export function waitingProposal(
  master: Pick<SalonMaster, 'status' | 'commissionProposal'>,
): CommissionProposal | null {
  return master.status === 'ACTIVE' ? (master.commissionProposal ?? null) : null;
}

/**
 * The Комісія a save has only proposed, and the one that applies until the Майстер agrees; `null`
 * when none was sent, or when it was applied at once, there being nobody to ask: of the
 * Власник-майстер, or on an old link that no account stands behind.
 */
export function proposedCommission(
  saved: Pick<SalonMaster, 'commissionPercent'>,
  changes: SalonMasterPatch | null,
): { percent: number; current: number } | null {
  const percent = changes?.commissionPercent;
  const current = saved.commissionPercent;
  return percent === undefined || percent === current ? null : { percent, current };
}
