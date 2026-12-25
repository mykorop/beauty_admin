import type { Page } from '@playwright/test';
import { apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';

/**
 * The ways out of a card and between its tabs: «До списку …» leads to the list as it was left, and a
 * tab opens as it was left. The state of both lives in the address, so the address is what is read.
 * And what the tabs of a card are called for a screen reader, and the browser tab meanwhile.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const NO_HISTORY = apiOk({ items: [], nextCursor: null });
const NO_REVIEWS = apiOk({ items: [], nextCursor: null });

/** A profile of any kind: each list and card reads the fields of its own and ignores the rest. */
const profile = (id: string, name: string) => ({
  salonId: id,
  masterId: id,
  clientId: id,
  name,
  firstName: name,
  lastName: '',
  ownerName: 'Ana Rusu',
  description: '',
  city: 'Chișinău',
  cityCode: '0100000',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
  email: `${id}@bookme.md`,
  phone: '+37360000000',
  avatarUrl: '',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.5,
  reviewCount: 3,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'uk',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
});

/** A Майстер салону as «Список майстрів» and the card answer it. */
const ROSTER_MASTER = {
  ...profile('m1', 'Ion Popa'),
  isOwner: false,
  masterName: 'Ion Popa',
  masterAvatar: '',
  status: 'ACTIVE',
  commissionPercent: 40,
  joinedAt: '2026-02-01T09:00:00.000Z',
};

/** Two pages of them, so that the second one is worth coming back to. */
const PROFILES = Array.from({ length: 30 }, (_, i) =>
  profile(`p${i + 1}`, `Studio ${String(i + 1).padStart(2, '0')}`),
);
const LISTING = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: PROFILES });

/** Page 2 of them by name starts with the 26th. */
const NARROWED = '?q=studio&status=active&sort=name&dir=asc&page=2';
const OPENED = PROFILES[25];

const LISTS = [
  { path: '/salons', testId: 'salons', row: 'salon-name', read: 'GET /admin/salons' },
  {
    path: '/independent-masters',
    testId: 'masters',
    row: 'master-name',
    read: 'GET /admin/masters',
  },
  { path: '/clients', testId: 'clients', row: 'client-name', read: 'GET /admin/clients' },
];

const tab = (page: Page, label: string) =>
  page.getByTestId('card-tab').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) });

/** The address inside the panel, as a link would carry it. */
const address = (page: Page): string => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};

test.describe('«До списку …»', () => {
  for (const list of LISTS) {
    test(`leads back to the view of ${list.path} the card was opened from`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.read]: LISTING,
        [`${list.read}/p26`]: apiOk(OPENED),
        'GET /admin/audit': NO_HISTORY,
      });
      await signIn(page, ADMIN, list.path + NARROWED);
      const names = page.getByTestId(list.row);
      await expect(names).toHaveCount(5);

      await names.first().click();
      await expect(page.getByTestId('card-title')).toHaveText(OPENED.name);
      // The tabs of the card have addresses of their own.
      await tab(page, 'Історія').click();
      await expect(page.getByTestId('history-empty')).toBeVisible();
      await tab(page, 'Профіль').click();
      await expect(page).toHaveURL(new RegExp(`${list.path}/p26/profile$`));

      await page.getByTestId('card-back').click();

      await expect(names).toHaveCount(5);
      expect(address(page)).toBe(list.path + NARROWED);
      await expect(names.first()).toHaveText(OPENED.name);
      await expect(page.getByTestId(`${list.testId}-search`)).toHaveValue('studio');
    });
  }

  test('leads from the card of a Майстер салону through his Салон to the same view', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': LISTING,
      'GET /admin/salons/p26': apiOk(OPENED),
      'GET /admin/salons/p26/masters': apiOk({ items: [ROSTER_MASTER] }),
      'GET /admin/salons/p26/masters/m1': apiOk(ROSTER_MASTER),
    });
    await signIn(page, ADMIN, `/salons${NARROWED}`);

    await page.getByTestId('salon-name').first().click();
    await tab(page, 'Список майстрів').click();
    await page.getByTestId('roster-name').click();
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');

    await page.getByTestId('card-back').click();
    await expect(page).toHaveURL(/\/salons\/p26\/roster$/);
    // The address changes first: until the Салон is there, the link may still be the Майстер's.
    await expect(page.getByTestId('card-title')).toHaveText(OPENED.name);
    await page.getByTestId('card-back').click();

    await expect(page.getByTestId('salon-name')).toHaveCount(5);
    expect(address(page)).toBe(`/salons${NARROWED}`);
  });

  test('leads to the whole list from a card opened in another section', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients': LISTING,
      'GET /admin/clients/p26': apiOk(OPENED),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'client',
            targetId: OPENED.clientId,
            targetName: OPENED.name,
            salonId: null,
            action: 'client.block',
            createdAt: '2026-09-21T10:00:00.000Z',
            changes: [],
            reason: 'Spam',
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, `/clients${NARROWED}`);
    await expect(page.getByTestId('client-name')).toHaveCount(5);

    await page.getByTestId('sidebar').getByRole('link', { name: 'Журнал дій' }).click();
    await page.getByTestId('audit-target').click();
    await expect(page.getByTestId('card-title')).toHaveText(OPENED.name);
    await page.getByTestId('card-back').click();

    await expect(page.getByTestId('client-name')).toHaveCount(25);
    expect(address(page)).toBe('/clients');
  });
});

test.describe('the tabs of a card', () => {
  const ROUTES: MockRoutes = {
    'GET /admin/me': ME,
    'GET /admin/salons': LISTING,
    'GET /admin/salons/p1': apiOk(PROFILES[0]),
    'GET /admin/salons/p1/masters': apiOk({ items: [] }),
    'GET /admin/salons/p1/appointments': apiOk({ timezone: 'Europe/Chisinau', items: [] }),
    'GET /admin/reviews': NO_REVIEWS,
  };

  /** Chooses in a select until the choice has taken: a select closes when the page under it moves. */
  const pick = async (page: Page, testId: string, option: string): Promise<void> => {
    await expect(async () => {
      await page.getByTestId(testId).click({ timeout: 2_000 });
      await page.getByRole('option', { name: option, exact: true }).click({ timeout: 2_000 });
      await expect(page.getByTestId(testId)).toContainText(option, { timeout: 2_000 });
    }).toPass();
    await expect(page.getByRole('listbox')).toBeHidden();
  };

  test('are a navigation of their own name beside the menu, in every language', async ({
    page,
    mockBackend,
  }) => {
    const names = {
      uk: { menu: 'Навігація', tabs: 'Розділи картки', profile: 'Профіль' },
      ru: { menu: 'Навигация', tabs: 'Разделы карточки', profile: 'Профиль' },
      ro: { menu: 'Navigare', tabs: 'Secțiunile fișei', profile: 'Profil' },
    };
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, '/salons/p1/profile');

    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      const { menu, tabs, profile } = names[code];
      await expect(
        page
          .getByRole('navigation', { name: tabs, exact: true })
          .getByRole('link', { name: profile, exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('navigation', { name: menu, exact: true })).toBeVisible();
      await expect(page.getByRole('navigation')).toHaveCount(2);
    }
  });

  test('«Записи» and «Відгуки» come back as they were left', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, '/salons/p1/appointments?from=2026-09-01&to=2026-09-10');

    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await pick(page, 'appointments-filter-status', 'Скасовано');
    await expect.poll(() => address(page)).toMatch(/&status=CANCELLED$/);
    // Every value the mark of the open tab takes from here on, however shortly.
    const marks = await tab(page, 'Записи').evaluateHandle((link) => {
      const seen = [link.getAttribute('aria-current')];
      new MutationObserver(() => seen.push(link.getAttribute('aria-current'))).observe(link, {
        attributeFilter: ['aria-current'],
      });
      return seen;
    });
    await pick(page, 'appointments-filter-status', 'Не з’явився');
    const appointments = '/salons/p1/appointments?from=2026-09-01&to=2026-09-10&status=NO_SHOW';
    await expect.poll(() => address(page)).toBe(appointments);
    await expect(tab(page, 'Записи')).toHaveAttribute('href', appointments);
    expect(new Set(await marks.jsonValue())).toEqual(new Set(['page']));
    await expect(tab(page, 'Записи')).toHaveClass(/is-active/);

    await tab(page, 'Відгуки').click();
    // One tab's filters are not another's.
    await expect.poll(() => address(page)).toBe('/salons/p1/reviews');
    await expect(tab(page, 'Записи')).not.toHaveAttribute('aria-current');
    await pick(page, 'reviews-filter-rating', '1');
    await expect.poll(() => address(page)).toBe('/salons/p1/reviews?rating=1');

    await tab(page, 'Записи').click();
    await expect.poll(() => address(page)).toBe(appointments);
    await expect(page.getByTestId('appointments-filter-from')).toHaveValue('2026-09-01');
    await expect(page.getByTestId('appointments-filter-status')).toContainText('Не з’явився');

    await tab(page, 'Відгуки').click();
    await expect.poll(() => address(page)).toBe('/salons/p1/reviews?rating=1');
    await expect(page.getByTestId('reviews-filter-rating')).toContainText('1');
  });

  test('start from the default in a card opened anew, the same one too', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, '/salons/p1/reviews?rating=1');
    await expect(page.getByTestId('reviews-empty')).toBeVisible();

    await page.getByTestId('card-back').click();
    await page.getByTestId('salon-name').filter({ hasText: PROFILES[0].name }).click();
    await expect(page.getByTestId('card-title')).toHaveText(PROFILES[0].name);
    await tab(page, 'Відгуки').click();

    await expect(page.getByTestId('reviews-empty')).toBeVisible();
    expect(address(page)).toBe('/salons/p1/reviews');
  });

  test('a press on the open «Записи» adds no step to the history', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, '/salons/p1/profile');

    await tab(page, 'Записи').click();
    // The tab writes the window it shows into the address.
    await expect(page).toHaveURL(/\/appointments\?from=[\d-]+&to=[\d-]+$/);
    await expect(page.getByTestId('appointments-empty')).toBeVisible();

    for (let press = 0; press < 3; press += 1) {
      await tab(page, 'Записи').click();
    }

    // One step back leaves the tab: a step the presses had added would still be on it.
    await page.goBack();
    await expect(page).toHaveURL(/\/salons\/p1\/profile$/);
  });
});

test.describe('the title of the browser tab', () => {
  const [PROFILE] = PROFILES;

  for (const card of [
    { path: '/salons/p1', name: PROFILE.name, section: 'Салони' },
    { path: '/salons/p1/masters/m1', name: ROSTER_MASTER.name, section: 'Салони' },
    { path: '/independent-masters/p1', name: PROFILE.name, section: 'Незалежні майстри' },
    { path: '/clients/p1', name: PROFILE.name, section: 'Клієнти' },
  ]) {
    test(`names the section on ${card.path}, never the profile`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/p1': apiOk(PROFILE),
        'GET /admin/salons/p1/masters/m1': apiOk(ROSTER_MASTER),
        'GET /admin/masters/p1': apiOk(PROFILE),
        'GET /admin/clients/p1': apiOk(PROFILE),
        'GET /admin/activity': apiOk({ items: [], nextCursor: null }),
      });
      await signIn(page, ADMIN, `${card.path}/profile`);
      await expect(page.getByTestId('card-title')).toHaveText(card.name);
      await expect(page).toHaveTitle(`${card.section} · BookMe Admin`);

      await tab(page, 'Активність').click();
      await expect(page.getByTestId('activity-empty')).toBeVisible();
      await expect(page).toHaveTitle(`${card.section} · BookMe Admin`);
    });
  }
});
