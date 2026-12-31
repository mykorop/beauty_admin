import { isLocalityCentre, savedProfileToast } from './map-point';

const CENTRE = { locationAccuracy: 'locality' } as const;
const EXACT = { locationAccuracy: 'address' } as const;
/** An `admin-api` from before it told the two apart. */
const UNSAID = {};

describe('isLocalityCentre', () => {
  it('is a point said to be the centre of the locality, and no other', () => {
    expect(isLocalityCentre(CENTRE)).toBeTrue();
    expect(isLocalityCentre(EXACT)).toBeFalse();
    expect(isLocalityCentre(UNSAID)).toBeFalse();
  });

  it('is nothing to say without coordinates', () => {
    expect(isLocalityCentre({ locationAccuracy: null })).toBeFalse();
  });
});

describe('savedProfileToast', () => {
  const NOT_FOUND = { key: 'salon.edit.savedAddressNotFound', warn: true } as const;
  const SAVED = { key: 'salon.edit.saved' } as const;

  for (const changes of [
    { addressStreet: 'Strada Qazwsxedc' },
    { addressHouseNumber: '99999' },
    { addressCityCode: '0300000' },
    { addressZipCode: 'MD-2001' },
    { name: 'Beauty Lab 2', addressStreet: 'Strada Qazwsxedc' },
  ]) {
    it(`warns of an address that was not found after a change of ${Object.keys(changes)}, and of no other`, () => {
      expect(savedProfileToast(CENTRE, changes)).toEqual(NOT_FOUND);
      expect(savedProfileToast(EXACT, changes)).toEqual(SAVED);
      expect(savedProfileToast(UNSAID, changes)).toEqual(SAVED);
    });
  }

  it('says nothing of the point after an edit that leaves the address alone', () => {
    expect(savedProfileToast(CENTRE, { bufferMinutes: 15 })).toEqual(SAVED);
    expect(savedProfileToast(CENTRE, null)).toEqual(SAVED);
  });
});
