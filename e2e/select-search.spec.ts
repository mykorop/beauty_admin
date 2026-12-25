import { apiOk } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { choose, openSelect, optionsOf, searchOf } from './fixtures/select';

/**
 * Every select with a search field, wherever it stands: each search starts empty. PrimeNG keeps
 * what was typed for the last one, and the next name is then added to it and found nowhere.
 */

const DATE = '2026-09-20T10:00:00.000Z';
const CITY = { city: 'Chișinău', cityCode: '0100000' };
const listOf = (...items: unknown[]) => apiOk({ builtAt: DATE, items });

const profile = (id: string, name: string, place: object = CITY) => ({
  salonId: id,
  masterId: id,
  clientId: id,
  name,
  ...place,
  ownerName: '',
  specialization: 'barber',
  email: '',
  phone: '',
  rating: 0,
  reviewCount: 0,
  status: 'active',
  createdAt: DATE,
});
const PROFILES = listOf(
  profile('p1', 'Ana Rusu'),
  profile('p2', 'Ion Popa', { city: 'Bălți', cityCode: '0300000' }),
);

const SALON_CARD = {
  ...profile('s1', 'Beauty Lab'),
  description: '',
  addressCity: 'Chișinău',
  timezone: 'Europe/Chisinau',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  updatedAt: DATE,
};
const service = (serviceId: string, name: string) => ({
  serviceId,
  name,
  description: '',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 0,
  createdAt: DATE,
  updatedAt: DATE,
});

const ROUTES = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons': PROFILES,
  'GET /admin/masters': PROFILES,
  'GET /admin/clients': PROFILES,
  'GET /admin/reviews': apiOk({ items: [], nextCursor: null }),
  'GET /admin/activity': apiOk({ items: [], nextCursor: null }),
  'GET /admin/appointments': apiOk({ items: [] }),
  'GET /admin/appointments/day': apiOk({ run: null, result: null }),
  'GET /admin/salons/p1/masters': apiOk({ items: [] }),
  'GET /admin/salons/s1': apiOk(SALON_CARD),
  'GET /admin/salons/s1/masters/m1': apiOk({ ...SALON_CARD, masterId: 'm1', masterName: 'Ion' }),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut', 'beard_and_mustache'],
    specializations: [],
    serviceCurrencies: ['MDL'],
  }),
  'GET /admin/salons/s1/services': apiOk({
    items: [service('svc1', 'Haircut'), service('svc2', 'Beard trim')],
    bookingCounts: {},
  }),
  'GET /admin/salons/s1/masters/m1/services': apiOk({ items: [], bookingCounts: {} }),
};

const ANA = { typed: 'ana', option: 'Ana Rusu · Chișinău' };
const CHISINAU = { typed: 'chisinau', option: 'Chișinău' };

for (const { path, select, typed, option, shown = option, opener } of [
  { path: '/appointments', select: 'appointments-scope-salon', ...ANA },
  { path: '/appointments', select: 'appointments-scope-master', ...ANA },
  { path: '/appointments', select: 'appointments-scope-client', ...ANA },
  { path: '/reviews', select: 'reviews-scope-salon', ...ANA },
  { path: '/reviews', select: 'reviews-scope-master', ...ANA },
  { path: '/salons', select: 'salons-city-filter', ...CHISINAU },
  { path: '/independent-masters', select: 'masters-city-filter', ...CHISINAU },
  {
    path: '/activity-log',
    select: 'activity-filter-route',
    typed: 'скасування запису клієнтом',
    option: 'Скасування Запису Клієнтом',
  },
  {
    path: '/salons/s1/services',
    select: 'service-category',
    typed: 'барбер',
    option: 'Барберинг',
    opener: 'service-new',
  },
  {
    path: '/salons/s1/masters/m1/services',
    select: 'copy-service',
    typed: 'beard',
    option: 'Beard trim · Стрижки · 30 хв · 500 MDL',
    shown: 'Beard trim',
    opener: 'copy-new',
  },
] as {
  path: string;
  select: string;
  typed: string;
  option: string;
  shown?: string;
  opener?: string;
}[]) {
  test(`${select} of ${path} starts each search empty`, async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, path);
    if (opener) {
      await page.getByTestId(opener).click();
    }
    const field = page.getByTestId(select);
    await openSelect(field);
    const all = await optionsOf(field).count();
    await page.keyboard.press('Escape');

    await choose(field, option, typed, shown);

    for (const leave of [
      () => page.keyboard.press('Escape'),
      () => page.locator('.shell-header').click({ position: { x: 5, y: 5 } }),
    ]) {
      await openSelect(field);
      await expect(searchOf(field)).toHaveValue('');
      await expect(optionsOf(field)).toHaveCount(all);
      await searchOf(field).fill('zzzz');
      // A list is closed by a click outside it only once it has finished opening.
      await expect(async () => {
        await leave();
        await expect(page.getByRole('listbox')).toBeHidden({ timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      await expect(field.getByRole('combobox')).toHaveText(shown);
    }
    await openSelect(field);
    await expect(searchOf(field)).toHaveValue('');
  });
}
