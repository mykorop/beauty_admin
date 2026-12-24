import { canRemoveFromRoster } from './salon-master-card';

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
