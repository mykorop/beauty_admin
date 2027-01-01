/**
 * The limits `admin-api` holds a typed value to, by the names the backend has for them where it has
 * one (`packages/shared`: `utils/validators.ts`, `constants/booking.ts`, `schemas/`). The repos share
 * no code, so they are written down here and nowhere else in the panel: the rule of a field and the
 * text under it both read them from here.
 */

export const SALON_NAME_MAX_LENGTH = 80;
export const MASTER_NAME_MAX_LENGTH = 60;
export const SERVICE_NAME_MAX_LENGTH = 100;
/** Of a Салон, a Майстер or a service. */
export const BUSINESS_DESCRIPTION_MAX_LENGTH = 2000;
export const ADDRESS_STREET_MAX_LENGTH = 200;
export const ADDRESS_HOUSE_NUMBER_MAX_LENGTH = 30;

/** The reason the Журнал дій keeps. */
export const REASON_MAX_LENGTH = 500;
/** The reason of a Відсутність, the one the Майстер's apps show. */
export const TIME_OFF_REASON_MAX_LENGTH = 200;

/** Minutes between two Записи. */
export const BUFFER_MINUTES = { min: 0, max: 120 };
/** Days a Клієнт may book ahead. */
export const BOOKING_FORWARD_DAYS = { min: 0, max: 365 };
/** Minutes a service may take. */
export const SERVICE_DURATION_MINUTES = { min: 1, max: 720 };
/** The backend holds the same limit: `SERVICE_PRICE_MAX` in `constants/service-limits.ts`. */
export const SERVICE_PRICE = { min: 0, max: 10_000_000 };
export const COMMISSION_PERCENT = { min: 0, max: 100 };

/** The bounds of the cycle of a Ротація, in days. */
export const MIN_CYCLE_LENGTH = 2;
export const MAX_CYCLE_LENGTH = 14;
/** The ceiling of one Відсутність, in dates covered. */
export const MAX_TIME_OFF_DAYS = 90;
/** The shortest window a day may be worked in. */
export const MIN_WORKING_SLOT_MINUTES = 60;
