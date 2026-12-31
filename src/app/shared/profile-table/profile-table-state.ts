import { foldText, searchMatcher } from '../text-search';

/**
 * The table of every Салон, of every Незалежний майстер and of every Клієнт is the same table: the
 * backend hands over the whole list, and searching, filtering, sorting and paging happen here with
 * the address owning that state. Only the columns differ, so only the columns live in each page.
 */

export type ProfileStatus = 'active' | 'blocked' | 'deleted';

export const PROFILE_STATUSES: readonly ProfileStatus[] = ['active', 'blocked', 'deleted'];

/**
 * What the state filter can be asked for, which is one more thing than a profile can be: `all` is
 * the census view, Видалені included.
 *
 * It exists because the dashboard's «усього» tile counts them and has to open a list that shows the
 * same number — a tile whose figure the screen behind it contradicts is worse than no tile.
 */
export type ProfileStatusFilter = ProfileStatus | 'all';

export const PROFILE_STATUS_FILTERS: readonly ProfileStatusFilter[] = ['all', ...PROFILE_STATUSES];
export const PAGE_SIZES: readonly number[] = [25, 50, 100];

/**
 * What every profile row carries, whatever the profile is: who it is, how to reach them, what state
 * they are in and since when — which is exactly what the search box and the state filter work on.
 *
 * The locality is optional because a Клієнт has none: he is a person with an account, not a place,
 * and his table shows neither the column nor the filter. Rating, review count and everything else a
 * business has live on the page's own row type, not here.
 */
export type ProfileRow = {
  name: string;
  city?: string;
  cityCode?: string;
  email: string;
  phone: string;
  status: ProfileStatus;
  createdAt: string;
};

/** Everything about the table that the address carries, so a copied link reopens the same view. */
export type ProfileTableState<Sort extends string> = {
  q: string;
  /** `null` is the everyday view: every profile except Видалені, which only an explicit filter shows. */
  status: ProfileStatusFilter | null;
  /** The key of a `CityOption`, or a name as an older link spells it, which `cityKeyIn` reads. */
  city: string | null;
  sort: Sort;
  dir: 'asc' | 'desc';
  /** 1-based. */
  page: number;
  size: number;
};

export function defaultTableState<Sort extends string>(sort: Sort): ProfileTableState<Sort> {
  return { q: '', status: null, city: null, sort, dir: 'desc', page: 1, size: PAGE_SIZES[0] };
}

const includes = <T extends string | number>(values: readonly T[], value: unknown): value is T =>
  values.includes(value as T);

/** An address is user input: anything it does not recognise reads as the default, never as an error. */
export function parseProfileTableState<Sort extends string>(
  params: { get(name: string): string | null },
  sortFields: readonly Sort[],
  fallback: ProfileTableState<Sort>,
): ProfileTableState<Sort> {
  const status = params.get('status');
  const sort = params.get('sort');
  const dir = params.get('dir');
  const page = Number(params.get('page'));
  const size = Number(params.get('size'));

  return {
    q: params.get('q') ?? fallback.q,
    status: includes(PROFILE_STATUS_FILTERS, status) ? status : fallback.status,
    city: params.get('city') || fallback.city,
    sort: includes(sortFields, sort) ? sort : fallback.sort,
    dir: dir === 'asc' || dir === 'desc' ? dir : fallback.dir,
    page: Number.isInteger(page) && page >= 1 ? page : fallback.page,
    size: includes(PAGE_SIZES, size) ? size : fallback.size,
  };
}

/** Only what differs from the default, so the everyday view keeps a bare address. */
export function toProfileQueryParams<Sort extends string>(
  state: ProfileTableState<Sort>,
  fallback: ProfileTableState<Sort>,
): Record<string, string | number> {
  const entries = (Object.keys(fallback) as (keyof ProfileTableState<Sort>)[])
    .filter((key) => state[key] !== fallback[key])
    .map((key) => [key, state[key] as string | number]);
  return Object.fromEntries(entries);
}

type CityFields = Pick<ProfileRow, 'city' | 'cityCode'>;

/** The cities of one list, each of them one entry of the filter. */
type Cities = {
  /** The label of each entry, by its key: the CUATM code, or the name where there is no code. */
  labels: ReadonlyMap<string, string>;
  /** The key of the row's entry; empty for a row without a city. */
  keyOf: (item: CityFields) => string;
  /** The key of the entry an address names; what names none of them comes back as it is. */
  find: (city: string) => string;
};

/**
 * Profiles older than the city directory carry a name typed by hand and no code, so a name is
 * compared folded. Such a row belongs to the coded city of its name only when the list has exactly
 * one: namesakes are different places (one Codru is in Chișinău, another in Telenești), and the
 * name alone does not say which.
 */
function citiesOf(items: readonly CityFields[]): Cities {
  const labels = new Map<string, string>();
  const codesByName = new Map<string, Set<string>>();
  const spellingsByName = new Map<string, string[]>();
  for (const { city = '', cityCode } of items) {
    const name = foldText(city);
    if (cityCode) {
      if (!labels.has(cityCode)) {
        labels.set(cityCode, city || cityCode);
      }
      codesByName.set(name, (codesByName.get(name) ?? new Set()).add(cityCode));
    } else {
      const spellings = spellingsByName.get(name) ?? [];
      spellings.push(city);
      spellingsByName.set(name, spellings);
    }
  }
  // A row that names no city is in none.
  codesByName.delete('');
  spellingsByName.delete('');

  const keyByName = new Map<string, string>();
  for (const [name, codes] of codesByName) {
    if (codes.size === 1) {
      keyByName.set(name, [...codes][0]);
    }
  }
  for (const [name, spellings] of spellingsByName) {
    if (!keyByName.has(name)) {
      const spelling = mostFrequent(spellings);
      keyByName.set(name, spelling);
      labels.set(spelling, spelling);
    }
  }

  return {
    labels,
    keyOf: ({ city = '', cityCode }) => cityCode || keyByName.get(foldText(city)) || '',
    find: (city) => (labels.has(city) ? city : (keyByName.get(foldText(city)) ?? city)),
  };
}

/** The first of them on a tie. */
function mostFrequent(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

export type CityOption = { key: string; label: string };

/** One option per city present in the list, labelled by name and ordered for the locale. */
export function cityOptionsOf(items: readonly CityFields[], locale: string): CityOption[] {
  const collator = new Intl.Collator(locale);
  return [...citiesOf(items).labels]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/**
 * The key of the option that a city from the address opens. A link keeps the spelling it was saved
 * with, also after its rows have joined the entry of another. A name that no city of the list bears,
 * or that only coded namesakes share, stays as it is.
 */
export const cityKeyIn = (items: readonly CityFields[], city: string): string =>
  citiesOf(items).find(city);

export type ProfileTableView<Row> = {
  rows: Row[];
  /** Rows that passed the search and filters, across all pages. */
  total: number;
  /** The page actually shown: the requested one, pulled back if it lies past the end. */
  page: number;
};

export type ProfileTableAccessors<Row, Sort extends string> = {
  idOf: (item: Row) => string;
  /**
   * What a column sorts by, when that is not the stored value. A cell showing a translated label
   * must sort by the label the reader sees, not by the code behind it.
   */
  sortValueOf?: (item: Row, field: Sort) => unknown;
};

export function applyProfileTableState<Row extends ProfileRow, Sort extends keyof Row & string>(
  items: readonly Row[],
  state: ProfileTableState<Sort>,
  locale: string,
  { idOf, sortValueOf }: ProfileTableAccessors<Row, Sort>,
): ProfileTableView<Row> {
  const matchesSearch = searchMatcher(state.q);
  const matchesStatus = statusMatcher(state.status);
  const matchesCity = cityMatcher(items, state.city);
  const filtered = items.filter(
    (item) =>
      matchesStatus(item.status) &&
      matchesCity(item) &&
      [item.name, item.email, item.phone].some(matchesSearch),
  );

  const compare = comparator<Row, Sort>(state.sort, locale, sortValueOf);
  const direction = state.dir === 'asc' ? 1 : -1;
  // The id settles ties, so equal rows do not trade places between two renders.
  filtered.sort((a, b) => direction * compare(a, b) || idOf(a).localeCompare(idOf(b)));

  const page = Math.min(state.page, Math.max(1, Math.ceil(filtered.length / state.size)));
  const first = (page - 1) * state.size;
  return { rows: filtered.slice(first, first + state.size), total: filtered.length, page };
}

/** `null` hides Видалені, `all` is the only view that shows them beside everyone else. */
function statusMatcher(filter: ProfileStatusFilter | null): (status: ProfileStatus) => boolean {
  if (filter === null) {
    return (status) => status !== 'deleted';
  }
  if (filter === 'all') {
    return () => true;
  }
  return (status) => status === filter;
}

function cityMatcher(
  items: readonly CityFields[],
  city: string | null,
): (item: CityFields) => boolean {
  if (city === null) {
    return () => true;
  }
  const { keyOf, find } = citiesOf(items);
  const key = find(city);
  return (item) => keyOf(item) === key;
}

function comparator<Row extends ProfileRow, Sort extends keyof Row & string>(
  field: Sort,
  locale: string,
  sortValueOf: ((item: Row, field: Sort) => unknown) | undefined,
): (a: Row, b: Row) => number {
  if (field === 'status') {
    return (a, b) => PROFILE_STATUSES.indexOf(a.status) - PROFILE_STATUSES.indexOf(b.status);
  }
  if (field === 'createdAt') {
    // ISO-8601 in UTC: string order is time order.
    return (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
  }
  const collator = new Intl.Collator(locale, { sensitivity: 'base' });
  const valueOf = (item: Row): unknown => (sortValueOf ? sortValueOf(item, field) : item[field]);
  return (a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    // Numbers sort numerically wherever a column holds them — `rating`, `reviewCount`, a commission.
    return typeof left === 'number' && typeof right === 'number'
      ? left - right
      : collator.compare(String(left ?? ''), String(right ?? ''));
  };
}
