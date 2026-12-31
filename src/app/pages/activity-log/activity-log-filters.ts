import {
  ACTIVITY_OUTCOMES,
  ACTIVITY_ROLE_FILTERS,
  ACTIVITY_SERVICES,
  type ActivityLogQuery,
  type ActivityOutcome,
  type ActivityRoleFilter,
  type ActivityService,
} from '../../core/api/activity.client';
import { addCalendarDays, calendarDaysBetween } from '../../shared/calendar-day';
import { oneOf } from '../../shared/one-of';
import { askedPeriod, isReversed, type PeriodNote } from '../../shared/period';
import { PLATFORM_TIME_ZONE, zonedDayStart } from '../../shared/platform-clock';

/**
 * The filters of the Журнал активності screen, as the address holds them: the period, its days
 * `YYYY-MM-DD` on the platform's calendar, both inclusive; the account (its id or its email), the
 * Місце (the id of a Салон or a Незалежний майстер), the role, the outcome, the service and the
 * action (a `routeKey`). Nothing set — today, as the backend serves it when it is asked for nothing.
 */
export type ActivityLogFilters = {
  from: string | null;
  to: string | null;
  account: string | null;
  place: string | null;
  role: ActivityRoleFilter | null;
  outcome: ActivityOutcome | null;
  service: ActivityService | null;
  route: string | null;
};

export const NO_ACTIVITY_LOG_FILTERS: ActivityLogFilters = {
  from: null,
  to: null,
  account: null,
  place: null,
  role: null,
  outcome: null,
  service: null,
  route: null,
};

type ParamReader = { get(name: string): string | null };

/** One word, trimmed — an id or an email has no space in it. */
function parseWord(raw: string | null, maxLength: number): string | null {
  const value = raw?.trim() ?? '';
  return value.length <= maxLength && /^\S+$/.test(value) ? value : null;
}

/** An account asked for by its email when it is one — the backend looks the address up — else by its id. */
const isEmail = (account: string): boolean => account.includes('@');

/** The longest id the backend takes; an email may run to the 254 characters an address can have. */
const MAX_ID_LENGTH = 128;
const MAX_EMAIL_LENGTH = 254;

/** An account: its email, or its id. */
function parseAccount(raw: string | null): string | null {
  const value = parseWord(raw, MAX_EMAIL_LENGTH);
  return value && (isEmail(value) || value.length <= MAX_ID_LENGTH) ? value : null;
}

/** API Gateway's `routeKey` (`PATCH /client/appointments/{appointmentId}/cancel`), or a Cognito action (`auth.code-sent`). */
const ROUTE_KEY = /^(?:[A-Z]+ \/\S{0,190}|[a-z]+(?:\.[a-z-]+)+)$/;

function parseRoute(raw: string | null): string | null {
  const value = raw?.trim() ?? '';
  return ROUTE_KEY.test(value) ? value : null;
}

/**
 * Anything a hand-edited address got wrong reads as "not set" rather than as a refusal: an end that
 * is not a day, a period that ends before it starts, which names no period at all, and a value no
 * filter has.
 */
export function parseActivityLogFilters(params: ParamReader): ActivityLogFilters {
  const asked = askedPeriod(params);
  return {
    ...(isReversed(asked) ? { from: null, to: null } : asked),
    account: parseAccount(params.get('account')),
    place: parseWord(params.get('place'), MAX_ID_LENGTH),
    role: oneOf(ACTIVITY_ROLE_FILTERS, params.get('role')),
    outcome: oneOf(ACTIVITY_OUTCOMES, params.get('outcome')),
    service: oneOf(ACTIVITY_SERVICES, params.get('service')),
    route: parseRoute(params.get('route')),
  };
}

/** What `parseActivityLogFilters` left out of the period, for the screen to say. */
export function activityPeriodNote(params: ParamReader): PeriodNote | null {
  const asked = askedPeriod(params);
  return isReversed(asked) ? { kind: 'bothLeftOut', ...asked } : null;
}

/** What an input hands over: a value, `''` for a cleared one, `null` for a cleared select. */
export type ActivityLogFilterChange = Partial<Record<keyof ActivityLogFilters, string | null>>;

/**
 * The filters with some set or cleared, as the address will read them back — trimmed, or not set
 * when the value is not one the filter has. An end typed past the other one wins and the other end
 * is dropped, so the address never holds a period that would read back as none.
 */
export function changeFilters(filters: ActivityLogFilters, change: ActivityLogFilterChange): ActivityLogFilters {
  return applyChange(filters, change).filters;
}

/** The end `changeFilters` drops from the period, for the screen to say: no address holds it. */
export function changeNote(
  filters: ActivityLogFilters,
  change: ActivityLogFilterChange,
): PeriodNote | null {
  return applyChange(filters, change).note;
}

function applyChange(
  filters: ActivityLogFilters,
  change: ActivityLogFilterChange,
): { filters: ActivityLogFilters; note: PeriodNote | null } {
  const next: Record<string, string | null> = { ...toQueryParams(filters), ...change };
  const params: ParamReader = { get: (name) => next[name] ?? null };
  const asked = askedPeriod(params);
  if (!isReversed(asked)) {
    return { filters: parseActivityLogFilters(params), note: null };
  }
  const note: PeriodNote =
    change.to === undefined
      ? { kind: 'endLeftOut', to: asked.to }
      : { kind: 'startLeftOut', from: asked.from };
  next[change.to === undefined ? 'to' : 'from'] = null;
  return { filters: parseActivityLogFilters(params), note };
}

/** The filters typed by hand, with no list to choose from. */
export type TypedFilter = 'account' | 'place';

/**
 * What every id of an account or a Місце looks like: a Cognito `sub` or a `randomUUID()`. Only the
 * shape is checked, since a `sub` has it without keeping to the rules of a UUID.
 */
const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * Whether what was typed into the field of a filter can be applied: an id, for an account an email
 * too, what is applied already, or nothing at all. The address is read more freely, so that a link
 * with an id of any shape opens; but another word typed by hand is a name, and asked for as an id
 * it would be answered as somebody who did nothing.
 */
export function takesTyped(filters: ActivityLogFilters, name: TypedFilter, typed: string): boolean {
  const value = typed.trim();
  return (
    value === '' ||
    value === filters[name] ||
    ID.test(value) ||
    (name === 'account' && isEmail(value) && parseAccount(value) !== null)
  );
}

/**
 * What the log shows while no end of a period is set: today — or, for an account or a Місце, whose
 * log the backend reads whole, all it keeps. `null` once a period is set.
 */
export function openPeriod(filters: ActivityLogFilters): 'today' | 'kept' | null {
  if (filters.from || filters.to) {
    return null;
  }
  return filters.account || filters.place ? 'kept' : 'today';
}

/** The most days `admin-api` reads of the whole platform's log (`ACTIVITY_DAY_FEED_MAX_DAYS`). */
const MAX_PLATFORM_LOG_DAYS = 31;
/** How many days `admin-api` keeps an entry (`ACTIVITY_RETENTION_DAYS`). */
const RETENTION_DAYS = 90;

/**
 * Whether the backend would refuse the period as too long (`ACTIVITY_PERIOD_TOO_LONG`). Its days are
 * counted as the backend counts them: from the oldest day kept when the start is older or not set,
 * and up to `today`, a day on the platform's clock, when the end is later or not set. The log of an
 * account or a Місце is read for any period.
 */
export function isPeriodTooLong(filters: ActivityLogFilters, today: string): boolean {
  const { from, to, account, place } = filters;
  if (account || place || !(from || to)) {
    return false;
  }
  const oldestKept = addCalendarDays(today, -RETENTION_DAYS);
  const first = from && from > oldestKept ? from : oldestKept;
  const last = to && to < today ? to : today;
  return calendarDaysBetween(first, last) + 1 > MAX_PLATFORM_LOG_DAYS;
}

/** `null` makes the router drop the parameter, so a cleared filter leaves the address too. */
export function toQueryParams(filters: ActivityLogFilters): Record<string, string | null> {
  return { ...filters };
}

/**
 * What the backend is asked: `from` inclusive and `to` exclusive, as instants on the platform's
 * clock; the account as `account` (an email) or `actorId`; the Місце as `placeId`.
 */
export function toApiFilters(filters: ActivityLogFilters): ActivityLogQuery {
  const { from, to, account, place, role, outcome, service, route } = filters;
  return {
    ...(from ? { from: zonedDayStart(from, PLATFORM_TIME_ZONE) } : {}),
    ...(to ? { to: zonedDayStart(addCalendarDays(to, 1), PLATFORM_TIME_ZONE) } : {}),
    ...(account ? (isEmail(account) ? { account } : { actorId: account }) : {}),
    ...(place ? { placeId: place } : {}),
    ...(role ? { role } : {}),
    ...(outcome ? { outcome } : {}),
    ...(service ? { service } : {}),
    ...(route ? { route } : {}),
  };
}
