import type { CommissionProposal, SalonMaster } from '../../core/api/salon-masters.client';
import { buildSalonMasterPatch, toSalonMasterFormValue } from './salon-master-patch';

const MASTER: SalonMaster = {
  masterId: 'm2',
  isOwner: false,
  masterName: 'Ion Popa',
  masterAvatar: '',
  email: 'ion@bookme.md',
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 7,
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
};

describe('buildSalonMasterPatch', () => {
  it('is empty for an untouched form', () => {
    expect(buildSalonMasterPatch(MASTER, toSalonMasterFormValue(MASTER))).toEqual({});
  });

  it('carries only what changed', () => {
    const value = {
      ...toSalonMasterFormValue(MASTER),
      commissionPercent: 50,
      specialization: 'cosmetologist',
    };

    expect(buildSalonMasterPatch(MASTER, value)).toEqual({
      commissionPercent: 50,
      specialization: 'cosmetologist',
    });
  });

  it('treats an emptied number as untouched — the form refuses to save it anyway', () => {
    const value = { ...toSalonMasterFormValue(MASTER), commissionPercent: null };

    expect(buildSalonMasterPatch(MASTER, value)).toEqual({});
  });

  it('never carries the Комісія of a Майстер who has left, whatever was typed before he did', () => {
    const left: SalonMaster = { ...MASTER, status: 'INACTIVE' };
    const value = { specialization: 'cosmetologist', commissionPercent: 50 };

    expect(buildSalonMasterPatch(left, value)).toEqual({ specialization: 'cosmetologist' });
  });

  it('carries the Комісія of the Власник-майстер who is off booking', () => {
    const owner: SalonMaster = { ...MASTER, isOwner: true, status: 'INACTIVE' };
    const value = { ...toSalonMasterFormValue(owner), commissionPercent: 50 };

    expect(buildSalonMasterPatch(owner, value)).toEqual({ commissionPercent: 50 });
  });

  describe('while a new Комісія waits for an answer', () => {
    const waiting = (proposal: Partial<CommissionProposal>): SalonMaster => ({
      ...MASTER,
      commissionProposal: {
        proposalId: 'p1',
        percent: 50,
        proposedBy: 'salon',
        proposedAt: '2026-09-20T09:00:00.000Z',
        ...proposal,
      },
    });
    const typed = { ...toSalonMasterFormValue(MASTER), commissionPercent: 50 };

    it('does not propose the figure the Салон’s side already waits with', () => {
      expect(buildSalonMasterPatch(waiting({ viaAdmin: true }), typed)).toEqual({});
      expect(buildSalonMasterPatch(waiting({}), typed)).toEqual({});
    });

    it('carries the спеціалізація alone when that figure is typed beside it', () => {
      const value = { ...typed, specialization: 'cosmetologist' };

      expect(buildSalonMasterPatch(waiting({ viaAdmin: true }), value)).toEqual({
        specialization: 'cosmetologist',
      });
    });

    it('carries another figure, which replaces the one that waits', () => {
      const value = { ...typed, commissionPercent: 45 };

      expect(buildSalonMasterPatch(waiting({ viaAdmin: true }), value)).toEqual({
        commissionPercent: 45,
      });
    });

    it('carries the figure the Майстер himself asks for', () => {
      expect(buildSalonMasterPatch(waiting({ proposedBy: 'master' }), typed)).toEqual({
        commissionPercent: 50,
      });
    });

    it('is empty for an untouched form', () => {
      const master = waiting({});

      expect(buildSalonMasterPatch(master, toSalonMasterFormValue(master))).toEqual({});
    });
  });

  it('never carries the horizon, whatever the form value holds: it is the Салон’s', () => {
    const value = { ...toSalonMasterFormValue(MASTER), bookingForwardDays: 60 } as never;

    expect(buildSalonMasterPatch(MASTER, value)).toEqual({});
  });

  it('never carries the link status, whatever the form value holds', () => {
    const value = { ...toSalonMasterFormValue(MASTER), status: 'INACTIVE' } as never;

    expect(buildSalonMasterPatch(MASTER, value)).toEqual({});
  });
});
