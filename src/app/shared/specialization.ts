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

const specializationKey = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
