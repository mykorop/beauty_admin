/** The card of a Салон or of a Незалежний майстер — where every row naming one leads. */
export function profileCardLink(kind: 'salon' | 'independentMaster', id: string): string[] {
  return kind === 'salon' ? ['/salons', id] : ['/independent-masters', id];
}

/** The card of a Майстер inside `salonId` — a Власник-майстер's only one — or, without it, his own. */
export const masterCardLink = (id: string, salonId: string | null): string[] =>
  salonId ? ['/salons', salonId, 'masters', id] : profileCardLink('independentMaster', id);

/** The card of a Клієнт. */
export const clientCardLink = (id: string): string[] => ['/clients', id];
