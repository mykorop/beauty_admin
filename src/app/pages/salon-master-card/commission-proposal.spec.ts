import type { CommissionProposal, SalonMaster } from '../../core/api/salon-masters.client';
import { proposedCommission, waitingProposal } from './commission-proposal';

const PROPOSAL: CommissionProposal = {
  proposalId: 'p1',
  percent: 50,
  proposedBy: 'salon',
  viaAdmin: true,
  proposedAt: '2026-09-20T09:00:00.000Z',
};

describe('waitingProposal', () => {
  const link = (overrides: Partial<SalonMaster>) =>
    ({ isOwner: false, status: 'ACTIVE', ...overrides }) as SalonMaster;

  it('is the proposal of a working Майстер', () => {
    expect(waitingProposal(link({ commissionProposal: PROPOSAL }))).toBe(PROPOSAL);
  });

  it('is none where there is none, or where an older admin-api does not name it', () => {
    expect(waitingProposal(link({ commissionProposal: null }))).toBeNull();
    expect(waitingProposal(link({}))).toBeNull();
  });

  it('is none on an ended link, where an old one may still be stored', () => {
    expect(waitingProposal(link({ status: 'INACTIVE', commissionProposal: PROPOSAL }))).toBeNull();
  });
});

describe('proposedCommission', () => {
  const saved = (commissionPercent: number) => ({ commissionPercent }) as SalonMaster;

  it('is what was sent, beside the Комісія that applies until the Майстер agrees', () => {
    expect(proposedCommission(saved(20), { commissionPercent: 40 })).toEqual({
      percent: 40,
      current: 20,
    });
    expect(
      proposedCommission(saved(20), { commissionPercent: 0, specialization: 'barber' }),
    ).toEqual({ percent: 0, current: 20 });
  });

  it('is none when the Комісія was applied at once', () => {
    expect(proposedCommission(saved(40), { commissionPercent: 40 })).toBeNull();
  });

  it('is none when no Комісія was sent, whatever waits', () => {
    const waits = { ...saved(20), commissionProposal: PROPOSAL };

    expect(proposedCommission(waits, { specialization: 'barber' })).toBeNull();
  });
});
