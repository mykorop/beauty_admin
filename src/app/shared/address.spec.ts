import { addressLines, cityWithRegion } from './address';

describe('cityWithRegion', () => {
  it('names a city with its region, by which it is told from its namesakes', () => {
    expect(cityWithRegion('Nicolaevca', 'Florești')).toBe('Nicolaevca, Florești');
  });

  it('says a region that repeats the name once', () => {
    expect(cityWithRegion('Bălți', 'Bălți')).toBe('Bălți');
  });
});

describe('addressLines', () => {
  const nicolaevca = {
    addressStreet: 'Strada Pușkin',
    addressHouseNumber: '22',
    addressZipCode: 'MD-5031',
    addressCity: 'Nicolaevca',
    addressState: 'Florești',
    addressCountry: 'Moldova',
  };

  it('puts the region before the country, with a comma between the two', () => {
    expect(addressLines(nicolaevca)).toEqual([
      'Strada Pușkin 22',
      'MD-5031 Nicolaevca',
      'Florești, Moldova',
    ]);
  });

  it('does not repeat the name of a city that is its own region', () => {
    for (const city of ['Chișinău', 'Bălți']) {
      expect(addressLines({ ...nicolaevca, addressCity: city, addressState: city })).toEqual([
        'Strada Pușkin 22',
        `MD-5031 ${city}`,
        'Moldova',
      ]);
    }
  });

  it('shows a stored region as it is, and none where there is none', () => {
    expect(addressLines({ ...nicolaevca, addressState: 'raionul Florești' })[2]).toBe(
      'raionul Florești, Moldova',
    );
    expect(addressLines({ ...nicolaevca, addressState: '' })[2]).toBe('Moldova');
  });

  it('leaves out what an old row lacks', () => {
    expect(
      addressLines({
        addressStreet: '',
        addressHouseNumber: '',
        addressZipCode: '',
        addressCity: 'чернівці',
        addressState: '',
        addressCountry: '',
      }),
    ).toEqual(['чернівці']);
  });
});
