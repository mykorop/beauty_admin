/** The list the forms of an address look a city code up in. The mock answers it to every spec. */
export const CITIES_ROUTE = 'GET /admin/locations/moldova/cities';

/** Some of its cities as `admin-api` answers them. The last two differ only in the code. */
export const CITIES = [
  { code: '0100000', name: 'Chișinău', region: 'Chișinău', postalCodes: ['MD-2001', 'MD-2012'] },
  { code: '0300000', name: 'Bălți', region: 'Bălți', postalCodes: ['MD-3100', 'MD-3101'] },
  ...['4519001', '4532000'].map((code) => ({
    code,
    name: 'Nicolaevca',
    region: 'Florești',
    postalCodes: ['MD-5031', 'MD-6642'],
    nameRu: 'Николаевка',
    nameUk: 'Ніколаєвка',
  })),
];

/** What the form says under 4519001, by the name of the language. */
export const NICOLAEVCA_HINTS = [
  [
    'Русский',
    '4519001: Nicolaevca, Florești. Индекс должен принадлежать этому населённому пункту.',
  ],
  ['Română', '4519001: Nicolaevca, Florești. Codul poștal trebuie să aparțină acestei localități.'],
  ['Українська', '4519001: Nicolaevca, Florești. Індекс має належати цьому населеному пункту.'],
] as const;
