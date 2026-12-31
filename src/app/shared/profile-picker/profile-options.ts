import type { ProfileStatus } from '../profile-status';

/**
 * Whom a picker can offer: a row of the Салони, Незалежні майстри or Клієнти list, or, by name
 * alone, a Майстер of a Ростер and the chosen one no list holds.
 */
export type PickableProfile = {
  id: string;
  name: string;
  city?: string;
  email?: string;
  phone?: string;
  status?: ProfileStatus;
};

export type ProfileOption = {
  value: string;
  /** The first line of the option: whom it offers. */
  title: string;
  /** The line under it: what tells namesakes apart. */
  details: string;
  /** Both lines as one: the closed field, and the name a screen reader says. */
  label: string;
  /** What the search looks in, a field at a time, as the search of the lists does. */
  name: string;
  email: string;
  phone: string;
};

/**
 * The options of a picker: living profiles in name order, and the chosen one whatever its state, so
 * that a link to a Видалений still shows whose Записи or Відгуки these are.
 */
export function profileOptions(
  profiles: readonly PickableProfile[],
  wording: {
    chosen: string | null;
    locale: string;
    stateLabel: (status: ProfileStatus) => string;
    /** What a Видалений is called whatever name came for him; without it, by that name. */
    deletedName?: string;
  },
): ProfileOption[] {
  const { compare } = new Intl.Collator(wording.locale, { sensitivity: 'base' });
  return profiles
    .filter(({ id, status }) => status !== 'deleted' || id === wording.chosen)
    .map((profile) => {
      const name = (profile.status === 'deleted' && wording.deletedName) || profile.name;
      return profileOption({ ...profile, name }, wording.stateLabel);
    })
    .sort((a, b) => compare(a.title, b.title) || compare(a.details, b.details));
}

/**
 * `profiles` and, after them, the chosen one when they do not hold it: an id of the address that is
 * not on the Ростер, or anybody at all when the list failed to load. What is shown is narrowed to
 * that profile, and an option is what lets the field say so. `name` is all there is to call it by;
 * while it is empty, there is nothing to say yet.
 */
export function withChosen(
  profiles: readonly PickableProfile[],
  chosen: string | null,
  name: string,
): PickableProfile[] {
  const missing = chosen && name && !profiles.some(({ id }) => id === chosen);
  return missing ? [...profiles, { id: chosen, name }] : [...profiles];
}

function profileOption(
  { id, status, ...profile }: PickableProfile,
  stateLabel: (status: ProfileStatus) => string,
): ProfileOption {
  const [name, city, email, phone] = [profile.name, profile.city, profile.email, profile.phone].map(
    (value) => value?.trim() ?? '',
  );
  // Not every profile has a name: a Клієнт may never have given one, a Видалений Майстер lost his.
  const [title = id, ...contacts] = [name, email, phone].filter(Boolean);
  // The state goes first, where a narrow field still shows it.
  const state = status && status !== 'active' ? stateLabel(status) : '';
  const details = joined(state, city, ...contacts);
  return { value: id, title, details, label: joined(title, details), name, email, phone };
}

const joined = (...parts: string[]): string => parts.filter(Boolean).join(' · ');
