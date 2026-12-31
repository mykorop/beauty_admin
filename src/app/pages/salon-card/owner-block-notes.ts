import type { Salon } from '../../core/api/salons.client';
import type { BlockNotes } from '../../shared/profile-card/profile-card.model';
import { shownName } from '../../shared/shown-name';

/**
 * What the dialog of a Блокування adds for a Власник with more than one Салон. The profile of his
 * Основний салон is the row of his account: while it is Заблокований, the changes a Блокування
 * stops are refused him in every Салон of his. A Блокування of an added Салон reaches no other.
 *
 * Nothing is added where `admin-api` does not say which Салон is the Основний, or name the others.
 */
export function ownerBlockNotes({
  isPrimary,
  otherSalons = [],
}: Pick<Salon, 'isPrimary' | 'otherSalons'>): BlockNotes {
  const blockedPrimary = otherSalons.find((other) => other.isPrimary && other.blocked);
  return {
    block:
      isPrimary && otherSalons.length
        ? { key: 'block.message.salon.primary', params: { count: otherSalons.length } }
        : null,
    unblock:
      isPrimary === false && blockedPrimary
        ? {
            key: 'unblock.message.salon.primaryBlocked',
            params: { name: shownName(blockedPrimary.name) },
          }
        : null,
  };
}
