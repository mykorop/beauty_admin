import { MASTER_SPECIALIZATIONS } from '../core/api/salon-masters.client';
import type { I18nService } from '../i18n/i18n.service';

/**
 * A specialization in the panel's language; a value the panel does not know yet stays as stored.
 *
 * Looked up by the value as the platform's list spells it — `nail_specialist` — so the English title
 * the backend hands out beside it (`Nail Specialist`) and older rows stored under it read the same,
 * as the business app reads them.
 */
export function specializationLabel(i18n: I18nService, specialization: string): string {
  return specialization
    ? (i18n.optional(`specialization.${specializationKey(specialization)}`) ?? specialization)
    : '—';
}

/**
 * The options of a Майстер's specialization in an edit form: the platform's list, worded; a stored
 * value outside it stays selectable so the form opens valid, and reads as it was stored — worded, an
 * English title would pose as the list's value beside it.
 */
export function specializationOptions(
  i18n: I18nService,
  stored: string,
): { value: string; label: string }[] {
  const options = MASTER_SPECIALIZATIONS.map((value) => ({
    value,
    label: specializationLabel(i18n, value),
  }));
  return stored && !MASTER_SPECIALIZATIONS.some((value) => value === stored)
    ? [...options, { value: stored, label: stored }]
    : options;
}

// Mirrors the business app's `normalizeMasterSpecializationKey` (beauty_salon_mobile_app
// projects/salon/src/app/shared/utils/master-specialization-label.util.ts).
const specializationKey = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
