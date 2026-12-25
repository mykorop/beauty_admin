import type { OwnerSalon } from '../../core/api/salons.client';
import { ownerBlockNotes } from './owner-block-notes';

const added: OwnerSalon = { salonId: 's2', name: 'Nail Studio', isPrimary: false, blocked: false };
const primary: OwnerSalon = {
  salonId: 'owner-1',
  name: 'Atelier Ana',
  isPrimary: true,
  blocked: false,
};

describe('ownerBlockNotes', () => {
  it('counts every other Салон the Блокування of the Основний reaches, a Заблокований one too', () => {
    const others = [added, { ...added, salonId: 's3', blocked: true }];

    expect(ownerBlockNotes({ isPrimary: true, otherSalons: others })).toEqual({
      block: { key: 'block.message.salon.primary', params: { count: 2 } },
      unblock: null,
    });
  });

  it('names the Заблокований Основний to whoever lifts the Блокування of an added Салон', () => {
    const others = [{ ...primary, blocked: true }, added];

    expect(ownerBlockNotes({ isPrimary: false, otherSalons: others })).toEqual({
      block: null,
      unblock: { key: 'unblock.message.salon.primaryBlocked', params: { name: 'Atelier Ana' } },
    });
  });

  it('writes «—» for an Основний without a name', () => {
    for (const name of ['', '   ']) {
      const others = [{ ...primary, name, blocked: true }];

      expect(ownerBlockNotes({ isPrimary: false, otherSalons: others }).unblock?.params).toEqual({
        name: '—',
      });
    }
  });

  it('says nothing where no other Салон changes anything for the Власник', () => {
    const nothing = { block: null, unblock: null };

    expect(ownerBlockNotes({ isPrimary: true, otherSalons: [] })).toEqual(nothing);
    expect(
      ownerBlockNotes({ isPrimary: false, otherSalons: [primary, { ...added, blocked: true }] }),
    ).toEqual(nothing);
  });

  it('says nothing when admin-api does not say which Салон is the Основний, or name the others', () => {
    const nothing = { block: null, unblock: null };

    expect(ownerBlockNotes({})).toEqual(nothing);
    expect(ownerBlockNotes({ isPrimary: true })).toEqual(nothing);
    expect(ownerBlockNotes({ isPrimary: false })).toEqual(nothing);
    expect(ownerBlockNotes({ otherSalons: [{ ...primary, blocked: true }] })).toEqual(nothing);
  });
});
