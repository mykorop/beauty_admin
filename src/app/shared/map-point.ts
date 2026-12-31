import type { MasterProfilePatch } from '../core/api/masters.client';
import type { Salon, SalonProfilePatch } from '../core/api/salons.client';
import { type DoneToast, SAVED_TOAST } from './done-toast';

/** What the card of a Салон and that of a Незалежний майстер answer alike. */
type MapPoint = Pick<Salon, 'locationAccuracy'>;

/** What the backend looks the point up by: a change of any of them has it looked up anew. */
const ADDRESS_FIELDS = [
  'addressStreet',
  'addressHouseNumber',
  'addressCityCode',
  'addressZipCode',
] as const;

/**
 * The point is only the centre of the locality, not that of the address. One that is not said to be
 * so reads as exact: an older `admin-api` names no accuracy.
 */
export const isLocalityCentre = ({ locationAccuracy }: MapPoint): boolean =>
  locationAccuracy === 'locality';

/**
 * How a save of a Профіль is told, from what was saved and the changes that were sent: whoever
 * changed the address learns at once that it was not found, while a mistyped street is still in
 * mind. Any other edit says nothing of a point that was approximate before it.
 */
export function savedProfileToast(
  saved: MapPoint,
  changes: SalonProfilePatch | MasterProfilePatch | null,
): DoneToast {
  const addressChanged = ADDRESS_FIELDS.some((field) => changes?.[field] !== undefined);
  return addressChanged && isLocalityCentre(saved)
    ? { key: 'salon.edit.savedAddressNotFound', warn: true }
    : SAVED_TOAST;
}
