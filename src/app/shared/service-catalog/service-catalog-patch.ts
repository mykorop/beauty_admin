import type { CatalogService, CatalogServiceFields, CatalogServicePatch } from './service-catalog.model';

/** The only currency a new service may be priced in — the same rule as for the business. */
export const NEW_SERVICE_CURRENCY = 'MDL';

/** The service form as typed: numbers may be emptied. */
export type CatalogServiceFormValue = {
  name: string;
  description: string;
  category: string;
  durationMinutes: number | null;
  price: number | null;
  currency: string;
  isActive: boolean;
};

export const EMPTY_CATALOG_SERVICE_FORM_VALUE: CatalogServiceFormValue = {
  name: '',
  description: '',
  category: '',
  durationMinutes: null,
  price: null,
  currency: NEW_SERVICE_CURRENCY,
  isActive: true,
};

export function toCatalogServiceFormValue(service: CatalogService): CatalogServiceFormValue {
  return {
    name: service.name,
    description: service.description,
    category: service.category,
    durationMinutes: service.durationMinutes,
    price: service.price,
    currency: service.currency,
    isActive: service.isActive,
  };
}

/** The body of the POST, or `null` while a required number is still empty. */
export function toCatalogServiceFields(value: CatalogServiceFormValue): CatalogServiceFields | null {
  if (value.durationMinutes === null || value.price === null) {
    return null;
  }
  return {
    ...value,
    name: value.name.trim(),
    description: value.description.trim(),
    durationMinutes: value.durationMinutes,
    price: value.price,
  };
}

function toFields(value: CatalogServiceFormValue, fallback: CatalogService): CatalogServiceFields {
  return {
    name: value.name.trim() || fallback.name,
    description: value.description.trim(),
    category: value.category || fallback.category,
    durationMinutes: value.durationMinutes ?? fallback.durationMinutes,
    price: value.price ?? fallback.price,
    currency: value.currency || fallback.currency,
    isActive: value.isActive,
  };
}

/**
 * What the form changed against the service it was opened with — the body of the PATCH. A field
 * typed over and put back is not a change, nor are the outer spaces a service was stored with.
 */
export function buildCatalogServicePatch(service: CatalogService, value: CatalogServiceFormValue): CatalogServicePatch {
  const before = toFields(toCatalogServiceFormValue(service), service);
  const after = toFields(value, service);
  return Object.fromEntries(
    Object.entries(after).filter(
      ([field, next]) => next !== before[field as keyof CatalogServiceFields],
    ),
  );
}

/**
 * Ціна й тривалість belong to each Копія майстра: changing them in the Каталог Салону changes what
 * a new Копія starts from and nothing else. The form says so the moment either is touched — but only
 * when a Майстер has a Копія of the service: without one the change misses nobody. A Незалежний
 * майстер has no Ростер under him and his services carry no count, so his form never says it.
 */
export function leavesCopiesBehind(service: CatalogService, patch: CatalogServicePatch): boolean {
  const touched = patch.price !== undefined || patch.durationMinutes !== undefined;
  return touched && (service.masterCopyCount ?? 0) > 0;
}
