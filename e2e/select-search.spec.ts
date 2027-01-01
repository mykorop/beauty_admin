import type { Locator } from '@playwright/test';
import { apiOk } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { choose, openSelect, optionsOf, searchOf } from './fixtures/select';

/**
 * Every select with a search field, wherever it stands: it is called by its field, its search by
 * what it looks for, and each search starts empty. PrimeNG keeps what was typed for the last one,
 * and the next name is then added to it and found nowhere.
 *
 * And the selects of the forms, with a search or without: PrimeNG draws a `span`, which no
 * `<label for>` reaches, and left to itself calls it by its value.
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
const MASTER_CARD = {
  ...SALON_CARD,
  masterId: 'm1',
  salon: null,
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressZipCode: 'MD-2012',
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '',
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
  'GET /admin/masters/m1': apiOk(MASTER_CARD),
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
  'GET /admin/masters/m1/services': apiOk({ items: [service('svc1', 'Haircut')] }),
  'GET /admin/salons/s1/masters/m1/services': apiOk({ items: [], bookingCounts: {} }),
};

/** What the search of the list is called; opened again when the list closed meanwhile. */
const expectSearchNamed = (select: Locator, name: string): Promise<void> =>
  expect(async () => {
    await openSelect(select);
    await expect(select.getByRole('searchbox')).toHaveAccessibleName(name, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

const ANA = { typed: 'ana', option: 'Ana Rusu · Chișinău' };
const CHISINAU = { name: 'Місто', typed: 'chisinau', option: 'Chișinău' };

for (const { path, select, name, typed, option, opener } of [
  { path: '/appointments', select: 'appointments-scope-salon', name: 'Салон', ...ANA },
  { path: '/appointments', select: 'appointments-scope-master', name: 'Майстер', ...ANA },
  { path: '/appointments', select: 'appointments-scope-client', name: 'Клієнт', ...ANA },
  { path: '/reviews', select: 'reviews-scope-salon', name: 'Салон', ...ANA },
  { path: '/reviews', select: 'reviews-scope-master', name: 'Незалежний майстер', ...ANA },
  { path: '/salons', select: 'salons-city-filter', ...CHISINAU },
  { path: '/independent-masters', select: 'masters-city-filter', ...CHISINAU },
  {
    path: '/activity-log',
    select: 'activity-filter-route',
    name: 'Дія',
    typed: 'скасування запису клієнтом',
    option: 'Скасування Запису Клієнтом',
  },
  {
    path: '/salons/s1/services',
    select: 'service-category',
    name: 'Категорія послуги',
    typed: 'барбер',
    option: 'Барберинг',
    opener: 'service-new',
  },
  {
    path: '/salons/s1/masters/m1/services',
    select: 'copy-service',
    name: 'Послуга Каталогу',
    typed: 'beard',
    option: 'Beard trim · Стрижки · 30 хв · 500 MDL',
    opener: 'copy-new',
  },
] as {
  path: string;
  select: string;
  name: string;
  typed: string;
  option: string;
  opener?: string;
}[]) {
  test(`${select} of ${path} is named, as its search is, and starts each search empty`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, path);
    if (opener) {
      await page.getByTestId(opener).click();
    }
    const field = page.getByTestId(select);
    await expectSearchNamed(field, `Пошук: ${name}`);
    await expect(field.getByRole('combobox')).toHaveAccessibleName(name);
    const all = await optionsOf(field).count();
    await page.keyboard.press('Escape');

    await choose(field, option, typed);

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
      await expect(field.getByRole('combobox')).toHaveText(option);
    }
    await openSelect(field);
    await expect(searchOf(field)).toHaveValue('');
  });
}

test('an Escape pressed just as a list finishes opening closes it for good', async ({
  page,
  mockBackend,
}) => {
  // The press that opened the list again came less than a frame before the end of its opening. No test
  // hits that from outside, so the opening itself presses, ahead of what PrimeNG does at its end.
  await page.addInitScript(() => {
    const { animate } = Element.prototype;
    const presses: string[] = [];
    Object.assign(window, { presses });
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (this.matches('.p-overlay-content') && this.querySelector('[role="listbox"]')) {
        animation.addEventListener('finish', () => {
          const field = document.activeElement!;
          presses.push(field.role ?? field.tagName);
          field.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Escape',
              code: 'Escape',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
      }
      return animation;
    };
  });
  await mockBackend(ADMIN, ROUTES);
  await signIn(page, ADMIN, '/salons');

  // One with a search, which has the focus while the list is open, and one without.
  for (const [testId, focused] of [
    ['salons-city-filter', 'searchbox'],
    ['language-switcher', 'combobox'],
  ]) {
    const field = page.getByTestId(testId);
    await page.evaluate(() => void (window as unknown as { presses: string[] }).presses.splice(0));
    await field.locator('.p-select-dropdown').click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { presses: string[] }).presses[0]))
      .toBe(focused);
    await expect(field.getByRole('listbox')).toHaveCount(0);
    await expect(field.getByRole('combobox')).toBeFocused();
  }
});

test('a search is named in the language just switched to', async ({ page, mockBackend }) => {
  await mockBackend(ADMIN, ROUTES);
  await signIn(page, ADMIN, '/salons');

  const names = { uk: 'Пошук: Місто', ru: 'Поиск: Город', ro: 'Căutare: Oraș' };
  for (const language of LANGUAGES) {
    await switchLanguage(page, language.name);
    await expectSearchNamed(page.getByTestId('salons-city-filter'), names[language.code]);
  }
});

const CATEGORY = {
  select: 'service-category',
  opener: 'service-edit',
  uk: { name: 'Категорія послуги', value: 'Стрижки' },
  ru: { name: 'Категория услуги', value: 'Стрижки' },
  ro: { name: 'Categoria serviciului', value: 'Tunsori' },
};
const SPECIALIZATION = {
  select: 'edit-specialization',
  uk: { name: 'Спеціалізація', value: 'Барбер' },
  ru: { name: 'Специализация', value: 'Барбер' },
  ro: { name: 'Specializare', value: 'Bărbier' },
};

for (const { path, select, opener, toChoose, ...languages } of [
  { path: '/salons/s1/services', ...CATEGORY },
  { path: '/independent-masters/m1/services', ...CATEGORY },
  { path: '/independent-masters/m1/profile', opener: 'profile-edit', ...SPECIALIZATION },
  { path: '/salons/s1/masters/m1/profile', opener: 'master-edit', ...SPECIALIZATION },
  {
    path: '/salons/s1/masters/m1/services',
    select: 'copy-service',
    opener: 'copy-new',
    toChoose: 'Haircut · Стрижки · 30 хв · 500 MDL',
    uk: { name: 'Послуга Каталогу', value: 'Haircut · Стрижки · 30 хв · 500 MDL' },
    ru: { name: 'Услуга Каталога', value: 'Haircut · Стрижки · 30 мин · 500 MDL' },
    ro: { name: 'Serviciu din Catalog', value: 'Haircut · Tunsori · 30 min · 500 MDL' },
  },
] as ({
  path: string;
  select: string;
  opener: string;
  toChoose?: string;
} & Record<(typeof LANGUAGES)[number]['code'], { name: string; value: string }>)[]) {
  test(`${select} of ${path} is called by its field, and the value follows`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, path);
    await page.getByTestId(opener).first().click();
    if (toChoose) {
      await choose(page.getByTestId(select), toChoose);
    }

    for (const language of LANGUAGES) {
      await switchLanguage(page, language.name);

      const { name, value } = languages[language.code];
      await expect(page.getByRole('combobox', { name, exact: true })).toHaveText(value);
    }
  });
}
