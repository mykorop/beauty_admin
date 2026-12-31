import type { Review } from '../../core/api/reviews.client';
import { ratedProfiles } from './rated-profiles';

type Rated = Pick<Review, 'salonId' | 'masterId' | 'salonName' | 'masterName'>;

const review = (overrides: Partial<Rated> = {}): Rated => ({
  salonId: 's1',
  masterId: 'm1',
  salonName: 'Beauty Lab',
  masterName: 'Ion Popa',
  ...overrides,
});
const shown = (rated: Rated) => ratedProfiles(rated).map(({ kind, name }) => [kind, name]);
const links = (rated: Rated) => ratedProfiles(rated).map(({ link }) => link.join('/'));

describe('ratedProfiles', () => {
  it('names the Салон and then the Майстер, whose card is the one inside that Салон', () => {
    expect(shown(review())).toEqual([
      ['salon', 'Beauty Lab'],
      ['master', 'Ion Popa'],
    ]);
    expect(links(review())).toEqual(['/salons/s1', '/salons/s1/masters/m1']);
  });

  it('leads to a Власник-майстер inside his Салон, whose id is his', () => {
    expect(links(review({ masterId: 's1' }))).toEqual(['/salons/s1', '/salons/s1/masters/s1']);
  });

  it('names the Майстер alone for a visit to a Незалежний майстер', () => {
    const own = review({ salonId: null, salonName: null });

    expect(shown(own)).toEqual([['master', 'Ion Popa']]);
    expect(links(own)).toEqual(['/independent-masters/m1']);
  });

  it('shows the id in place of a name that is missing or of spaces only', () => {
    for (const missing of [null, '', '  ']) {
      expect(shown(review({ salonName: missing, masterName: missing }))).toEqual([
        ['salon', 's1'],
        ['master', 'm1'],
      ]);
    }
  });

  it('shows nothing for the names an older admin-api does not answer', () => {
    expect(ratedProfiles({ salonId: 's1', masterId: 'm1' })).toEqual([]);
    expect(ratedProfiles({ salonId: null, masterId: 'm1' })).toEqual([]);
  });
});
