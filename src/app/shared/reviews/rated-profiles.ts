import type { Review } from '../../core/api/reviews.client';
import type { TranslationKey } from '../../i18n/translations';
import { masterCardLink, profileCardLink } from '../profile-card-link';
import { shownName } from '../shown-name';

/** A profile a відгук scores, as its row names it. */
export type RatedProfile = {
  kind: 'salon' | 'master';
  labelKey: TranslationKey;
  /** Its id where there is no name. */
  name: string;
  link: string[];
};

/**
 * Whom the scores of a відгук are for, the Салон first: a visit to a Незалежний майстер has none. A
 * name the answer does not carry at all, as an older admin-api's, leaves its profile out.
 */
export function ratedProfiles({
  salonId,
  masterId,
  salonName,
  masterName,
}: Pick<Review, 'salonId' | 'masterId' | 'salonName' | 'masterName'>): RatedProfile[] {
  const rated: RatedProfile[] = [];
  if (salonId && salonName !== undefined) {
    rated.push({
      kind: 'salon',
      labelKey: 'appointments.details.salon',
      name: shownName(salonName, salonId),
      link: profileCardLink('salon', salonId),
    });
  }
  if (masterName !== undefined) {
    rated.push({
      kind: 'master',
      labelKey: 'appointments.details.master',
      name: shownName(masterName, masterId),
      link: masterCardLink(masterId, salonId),
    });
  }
  return rated;
}
