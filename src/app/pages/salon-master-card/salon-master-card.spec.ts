import { provideHttpClient } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SalonMaster } from '../../core/api/salon-masters.client';
import type { Salon } from '../../core/api/salons.client';
import { canRemoveFromRoster, hasLeftSalon, SalonMasterCardAdapter } from './salon-master-card';

describe('canRemoveFromRoster', () => {
  it('is true of a Майстер whose collaboration has not ended', () => {
    expect(canRemoveFromRoster({ isOwner: false, status: 'ACTIVE' })).toBeTrue();
    expect(canRemoveFromRoster({ isOwner: false, status: 'PENDING' })).toBeTrue();
  });

  it('is false once the collaboration has ended', () => {
    expect(canRemoveFromRoster({ isOwner: false, status: 'INACTIVE' })).toBeFalse();
  });

  it('is false of the Власник-майстер, whatever his link says', () => {
    expect(canRemoveFromRoster({ isOwner: true, status: 'ACTIVE' })).toBeFalse();
    expect(canRemoveFromRoster({ isOwner: true, status: 'INACTIVE' })).toBeFalse();
  });
});

describe('hasLeftSalon', () => {
  it('is true of a Майстер whose collaboration has ended, and only then', () => {
    expect(hasLeftSalon({ isOwner: false, status: 'INACTIVE' })).toBeTrue();
    expect(hasLeftSalon({ isOwner: false, status: 'ACTIVE' })).toBeFalse();
    expect(hasLeftSalon({ isOwner: false, status: 'PENDING' })).toBeFalse();
  });

  it('is false of the Власник-майстер: off booking he is still his Салон’s', () => {
    expect(hasLeftSalon({ isOwner: true, status: 'INACTIVE' })).toBeFalse();
  });
});

describe('SalonMasterCardAdapter', () => {
  const SALON = { salonId: 's1', name: 'Beauty Lab', status: 'active' } as Salon;
  const card = (link: Pick<SalonMaster, 'isOwner' | 'status'>) => {
    const adapter = TestBed.inject(SalonMasterCardAdapter);
    const loaded = { profile: { masterId: 'm2', ...link } as SalonMaster, context: SALON };
    return { context: adapter.header(loaded).context, scope: adapter.scope(loaded) };
  };
  const inSalon = (presentCard: string[] | null) => ({
    kind: 'salon' as const,
    salonId: 's1',
    name: 'Beauty Lab',
    presentCard,
  });

  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient()],
    }),
  );

  it('leads a Майстер who has left to the card he has today', () => {
    const { context, scope } = card({ isOwner: false, status: 'INACTIVE' });

    expect(context).toEqual(inSalon(['/independent-masters', 'm2']));
    expect(scope.collaborationEnded).toBeTrue();
  });

  it('names no other card while he is on the Ростер', () => {
    const { context, scope } = card({ isOwner: false, status: 'ACTIVE' });

    expect(context).toEqual(inSalon(null));
    expect(scope.collaborationEnded).toBeFalse();
  });

  it('does not take an ended link of the Власник-майстер for a departure', () => {
    const { context, scope } = card({ isOwner: true, status: 'INACTIVE' });

    expect(context).toEqual(inSalon(null));
    expect(scope.collaborationEnded).toBeTrue();
  });
});
