import type {
  ActivityActor,
  ActivityAuditEffect,
  ActivityEntry,
  ActivityPlace,
  ActivityRecipient,
} from '../../core/api/activity.client';
import { ENTRY_PARAM } from '../audit/asked-entry';
import { addCalendarDays } from '../calendar-day';
import { PLATFORM_TIME_ZONE } from '../platform-clock';
import { masterCardLink, profileCardLink } from '../profile-card-link';
import { venueDate } from '../venue-date';

/**
 * Where the card of whoever an entry names lives. Shared, like `ActivityEntryDetails`, so the
 * «Активність» tab of a card links an entry as the screen does.
 */

const clientCardLink = (id: string): string[] => ['/clients', id];

/**
 * By role or by profile, named alike. An Адміністратор has no card of his own, nor does the
 * Адміністратор платформи.
 */
const ACTOR_CARD: Partial<Record<string, (id: string) => string[]>> = {
  client: clientCardLink,
  // A Власник is shown by his Основний салон, whose id is his.
  salon: (id) => profileCardLink('salon', id),
  // The card of a Незалежний майстер sends a Майстер салону on to his card inside the Салон.
  master: (id) => profileCardLink('independentMaster', id),
};

/**
 * The card of the profile an account has now. A `null` `profile` — it has none, so no card; one that
 * `admin-api` left out is not known, and the `role` the entry keeps stands in for it.
 */
function accountCardLink({
  id,
  role,
  profile,
}: ActivityRecipient & Pick<ActivityActor, 'profile'>): string[] | null {
  const kind = profile === undefined ? role : profile;
  return (kind && ACTOR_CARD[kind]?.(id)) || null;
}

export const actorCardLink = (actor: ActivityActor): string[] | null => accountCardLink(actor);

/**
 * The card of the account a push, an SMS or an email went to, by the role it was addressed to —
 * `null` where its sender did not know the role, or the role has no card. The entry's own `actor`
 * goes by his profile instead, where it is known: told a code while he registers, he is addressed
 * as a `client`.
 */
export const recipientCardLink = (
  recipient: ActivityRecipient,
  actor: ActivityActor | null,
): string[] | null =>
  accountCardLink({
    ...recipient,
    profile: actor?.id === recipient.id ? actor.profile : undefined,
  });

/**
 * Where a Журнал дій row is read: the «Історія» of its card (`history`), or the Журнал дій itself,
 * narrowed to it (`audit-log`) — the screen's `path`, and what its address asks for: the row
 * itself, and the filters the Журнал дій opens on.
 */
export type AuditRowLink = {
  to: 'history' | 'audit-log';
  path: string[];
  queryParams: Record<string, string>;
};

/** The card whose «Історія» lists a Журнал дій row, by the row's target. */
const HISTORY_CARD: Partial<Record<string, (id: string, salonId: string | null) => string[]>> = {
  salon: (id) => profileCardLink('salon', id),
  master: masterCardLink,
  client: clientCardLink,
};

/**
 * Where the Журнал дій row an entry links to is read, with its old and new values: the «Історія» of
 * the card it is about — a Салон's, a Майстер's of either kind, a Клієнт's. The platform's settings
 * have no card: the row is then found in the Журнал дій, by its day on the platform's clock — the
 * day the request came in `createdAt`, or the next, should it have crossed midnight — its target
 * and its action. Either screen shows that very row and marks it (`askedEntry`).
 */
export function auditRowLink(effect: ActivityAuditEffect, createdAt: string): AuditRowLink {
  const card = HISTORY_CARD[effect.target.type]?.(effect.target.id, effect.salonId);
  if (card) {
    return {
      to: 'history',
      path: [...card, 'history'],
      queryParams: { [ENTRY_PARAM]: effect.auditId },
    };
  }
  const day = venueDate(createdAt, PLATFORM_TIME_ZONE) ?? createdAt.slice(0, 10);
  return {
    to: 'audit-log',
    path: ['/audit-log'],
    queryParams: {
      from: day,
      to: addCalendarDays(day, 1),
      targetType: effect.target.type,
      action: effect.action,
      [ENTRY_PARAM]: effect.auditId,
    },
  };
}

/** A Салон's card, or a Майстер's — the one a Незалежний майстер is his own Місце in. */
export const placeCardLink = (place: ActivityPlace): string[] =>
  profileCardLink(place.type === 'salon' ? 'salon' : 'independentMaster', place.id);

/** What an id of a request's address names, where the panel words it. */
export type PathIdKind = 'appointment' | 'service' | 'master' | 'salon' | 'client';

/**
 * One id of a request's address: the parameter it stood in, what it names (`null` — something the
 * panel does not word, shown by its parameter), and the screen of the panel that shows it — `null`
 * where there is none.
 */
export type PathId = { param: string; kind: PathIdKind | null; id: string; link: string[] | null };

/** The Місце an entry names by its ids — what the link of a Майстер or a service is built from. */
type EntryPlaceIds = Pick<ActivityEntry, 'salonId' | 'masterId'>;

/** What an entry tells of where its ids live: its Місце, and how the request was answered. */
type EntryWhereabouts = EntryPlaceIds & Pick<ActivityEntry, 'status'>;

/** The path parameters the panel knows, by name: what each names, and where its screen is. */
const KNOWN_PATH_PARAMS = new Map<
  string,
  { kind: PathIdKind; link: (id: string, entry: EntryWhereabouts) => string[] | null }
>([
  // A Запис is opened inside a list of Записи, and the Записи of its Місце show a window of days
  // that need not hold it: the panel has no screen of one Запис to lead to.
  ['appointmentId', { kind: 'appointment', link: () => null }],
  // A service lives in the Каталог послуг of its Місце — of a Майстер салону, among his Копії.
  ['serviceId', { kind: 'service', link: (_id, entry) => serviceCatalogLink(entry) }],
  // A 404 may say that he is not of this Салон, where a link would be dead: his own card instead.
  [
    'masterId',
    {
      kind: 'master',
      link: (id, { salonId, status }) => masterCardLink(id, status === 404 ? null : salonId),
    },
  ],
  ['salonId', { kind: 'salon', link: (id) => profileCardLink('salon', id) }],
  ['clientId', { kind: 'client', link: clientCardLink }],
]);

/** The Каталог послуг of the Місце an entry happened in; `null` without one. */
function serviceCatalogLink({ salonId, masterId }: EntryPlaceIds): string[] | null {
  if (salonId) {
    return masterId
      ? ['/salons', salonId, 'masters', masterId, 'services']
      : ['/salons', salonId, 'services'];
  }
  return masterId ? ['/independent-masters', masterId, 'services'] : null;
}

/**
 * The ids of an entry's request address, in the order the entry keeps them: each the panel knows
 * worded and, where the panel has a screen for it, leading there; any other kept as it came.
 */
export function pathIdsOf(entry: Pick<ActivityEntry, 'pathParams'> & EntryWhereabouts): PathId[] {
  return Object.entries(entry.pathParams).map(([param, id]) => {
    const known = KNOWN_PATH_PARAMS.get(param);
    return { param, kind: known?.kind ?? null, id, link: known?.link(id, entry) ?? null };
  });
}
