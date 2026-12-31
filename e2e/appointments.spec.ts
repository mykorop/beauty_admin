import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { MARIA_ROUTES } from './fixtures/client';
import { fillDay } from './fixtures/date-field';
import { pressInPlace, scrollOf, scrollPageTo } from './fixtures/scroll';
import {
  activeOptionOf,
  choose,
  closeList,
  loadingIn,
  notLoadedIn,
  openList,
  openSelect,
  optionNames,
  spinnerOf,
} from './fixtures/select';

/**
 * The Записи tab of a Салон, of a Майстер салону and of a Незалежний майстер — one table on three
 * cards. What these specs are about: the window always travels with the request, the rows are
 * printed on the venue's clock, a Запис whose time passed while still «заброньовано» stands out,
 * a row opens into the whole Запис, and nothing here creates one. The details are the same wherever
 * a Запис is opened, so the links in them are tried here for the other lists too.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SALON_LIST = 'GET /admin/salons/s1/appointments';
const MASTER_LIST = 'GET /admin/masters/m1/appointments';
const DETAILS = 'GET /admin/appointments/a1';

/** The browser sits far from the venue: every printed hour has to be the venue's, not this one. */
test.use({ timezoneId: 'America/Los_Angeles' });

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: '',
  addressStreet: '',
  addressHouseNumber: '',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: '',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
  phone: '',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 4.8,
  reviewCount: 12,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

const independentMaster = {
  masterId: 'm1',
  name: 'Ana Rusu',
  description: '',
  addressStreet: '',
  addressHouseNumber: '',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: '',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
  phone: '+37360000009',
  email: 'ana@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
};

const rosterMaster = {
  masterId: 'm2',
  isOwner: false,
  masterName: 'Ion Popa',
  masterAvatar: '',
  email: 'ion@bookme.md',
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 7,
  joinedAt: '2026-02-01T23:30:00.000Z',
  updatedAt: null,
};

const appointment = (overrides: Record<string, unknown> = {}) => ({
  appointmentId: 'a1',
  // 09:00 in Chișinău (UTC+3) — and the day before in the browser's own zone.
  startTime: '2026-09-21T06:00:00Z',
  endTime: '2026-09-21T06:45:00Z',
  status: 'BOOKED',
  clientName: 'Maria Client',
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  ...overrides,
});

const details = (overrides: Record<string, unknown> = {}) => ({
  ...appointment(),
  timezone: 'Europe/Chisinau',
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [
    { serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 },
    { serviceId: 'svc2', name: 'Укладка', durationMinutes: 30, price: 200 },
  ],
  totalDurationMinutes: 75,
  totalPrice: 550,
  notes: 'Клієнтка просила не запізнюватись',
  ...overrides,
});

/** The Записи the list answers with, whatever window or filter was asked for. */
const listOf = (items: unknown[]): MockResponse => apiOk({ timezone: 'Europe/Chisinau', items });

const salonRoutes = (extra: MockRoutes = {}): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon()),
  'GET /admin/salons/s1/masters': apiOk({ items: [rosterMaster] }),
  [SALON_LIST]: listOf([appointment()]),
  ...extra,
});

test.describe('appointments in a salon card', () => {
  test('asks for a window, prints the rows on the salon’s clock and opens one in full', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf([appointment(), appointment({ appointmentId: 'a2', isManual: true, status: 'COMPLETED' })]);
        },
        [DETAILS]: apiOk(details()),
      }),
    );

    await signIn(page, ADMIN, '/salons/s1/appointments');

    const rows = page.getByTestId('appointment-row');
    await expect(rows).toHaveCount(2);
    // Both bounds always travel: the backend refuses a list without them.
    expect(asked).toHaveLength(1);
    expect(asked[0].get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(asked[0].get('to')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(asked[0].has('status')).toBe(false);

    // 06:00Z is 09:00 in Chișinău — and 23:00 of the previous day where the browser sits.
    await expect(rows.nth(0).getByTestId('appointment-row-when')).toContainText('09:00');
    await expect(rows.nth(0).getByTestId('appointment-row-client')).toHaveText('Maria Client');
    await expect(rows.nth(0).getByTestId('appointment-row-master')).toHaveText('Ion Popa');
    await expect(rows.nth(0).getByTestId('appointment-row-services')).toContainText('Стрижка');
    await expect(rows.nth(0).getByTestId('appointment-row-price')).toHaveText(/350\u00a0MDL/);
    await expect(rows.nth(0).getByTestId('appointment-row-status')).toHaveText('Заброньовано');
    await expect(rows.nth(1).getByTestId('appointment-row-manual')).toBeVisible();

    await rows.nth(0).click();

    const opened = page.getByTestId('appointment-details');
    await expect(opened.getByTestId('appointment-details-client')).toHaveText('Maria Client');
    await expect(opened.getByTestId('appointment-details-phone')).toHaveText('+37360000001');
    await expect(opened.getByTestId('appointment-details-master')).toHaveText('Ion Popa');
    await expect(opened.getByTestId('appointment-details-salon')).toHaveText('Beauty Lab');
    await expect(opened.getByTestId('appointment-details-service')).toHaveCount(2);
    // No line ends between a number and its unit: a string here would match an ordinary space too.
    await expect(opened.getByTestId('appointment-details-service').first()).toHaveText(
      /45\u00a0хв.*350\u00a0MDL/,
    );
    await expect(opened.getByTestId('appointment-details-total')).toHaveText(/550\u00a0MDL/);
    await expect(opened.getByTestId('appointment-details-notes')).toHaveText('Клієнтка просила не запізнюватись');
    await expect(opened.getByTestId('appointment-details-when')).toContainText('09:00');
  });

  test('shows «—» for a name of spaces only, and offers such a Майстер by his id', async ({
    page,
    mockBackend,
  }) => {
    const nameless = { clientName: '   ', masterName: '   ' };
    await mockBackend(
      ADMIN,
      salonRoutes({
        'GET /admin/salons/s1/masters': apiOk({ items: [{ ...rosterMaster, masterName: '   ' }] }),
        [SALON_LIST]: listOf([appointment(nameless)]),
        // A Салон that is gone has no name at all.
        [DETAILS]: apiOk(details({ ...nameless, salonName: null })),
      }),
    );
    await signIn(page, ADMIN, '/salons/s1/appointments');

    const row = page.getByTestId('appointment-row');
    await expect(row.getByTestId('appointment-row-client')).toHaveText('—');
    await expect(row.getByTestId('appointment-row-master')).toHaveText('—');

    await row.getByTestId('appointment-row-toggle').click();
    const opened = page.getByTestId('appointment-details');
    await expect(opened.getByTestId('appointment-details-client')).toHaveText('—');
    await expect(opened.getByTestId('appointment-details-master')).toHaveText('—');
    // The Запис was made in a Салон all the same, not by a Майстер on his own.
    await expect(opened.getByTestId('appointment-details-salon')).toHaveText('—');

    await choose(page.getByTestId('appointments-filter-master'), 'm2');
    await expect(page).toHaveURL(/masterId=m2/);
  });

  test('marks a past Запис that is still «заброньовано», and leaves a closed one alone', async ({
    page,
    mockBackend,
  }) => {
    const past = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: listOf([
          appointment({ appointmentId: 'past-booked', startTime: past, endTime: past }),
          appointment({ appointmentId: 'past-done', startTime: past, endTime: past, status: 'COMPLETED' }),
          appointment({ appointmentId: 'ahead', startTime: future, endTime: future }),
        ]),
      }),
    );

    await signIn(page, ADMIN, '/salons/s1/appointments');

    const rows = page.getByTestId('appointment-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).getByTestId('appointment-row-stale')).toBeVisible();
    await expect(rows.nth(1).getByTestId('appointment-row-stale')).toHaveCount(0);
    await expect(rows.nth(2).getByTestId('appointment-row-stale')).toHaveCount(0);
  });

  test('sends the filters to the backend and keeps them in the address', async ({ page, mockBackend }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf(url.searchParams.has('status') ? [] : [appointment()]);
        },
      }),
    );
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);

    await fillDay(page.getByTestId('appointments-filter-from'), '2026-09-01');
    await fillDay(page.getByTestId('appointments-filter-to'), '2026-09-30');
    await choose(page.getByTestId('appointments-filter-status'), 'Скасовано');

    await expect(page.getByTestId('appointments-empty')).toHaveText(
      'За цими фільтрами Записів немає.',
    );
    await expect(page).toHaveURL(/from=2026-09-01/);
    await expect(page).toHaveURL(/to=2026-09-30/);
    await expect(page).toHaveURL(/status=CANCELLED/);

    await choose(page.getByTestId('appointments-filter-master'), 'Ion Popa');

    await expect(page).toHaveURL(/masterId=m2/);
    await expect.poll(() => Object.fromEntries(asked.at(-1)!)).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
      status: 'CANCELLED',
      masterId: 'm2',
    });
  });

  test('names the Майстер the address chooses, though the Салон’s list has no such one', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) =>
          listOf(
            url.searchParams.has('status')
              ? []
              : [appointment({ masterId: 'm-gone', masterName: 'Olga Left' })],
          ),
      }),
    );
    await signIn(page, ADMIN, '/salons/s1/appointments?masterId=m-gone');
    const master = page.getByTestId('appointments-filter-master');
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(master.getByRole('combobox')).toHaveText('Olga Left');

    // A list without his Записи takes the name away from the table, not from the field.
    await choose(page.getByTestId('appointments-filter-status'), 'Скасовано');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await expect(master.getByRole('combobox')).toHaveText('Olga Left');

    // He is there only while he is chosen.
    const expectOffered = (names: string[]) =>
      expect(async () => {
        await openSelect(master);
        expect(await optionNames(master)).toEqual(names);
      }).toPass();
    await expectOffered(['Ion Popa', 'Olga Left']);
    await choose(master, 'Ion Popa');
    await expect(page).toHaveURL(/masterId=m2/);
    await expectOffered(['Ion Popa']);
  });

  for (const { unknown, id, roster } of [
    { unknown: 'who is not on the Ростер', id: 'm-gone', roster: apiOk({ items: [rosterMaster] }) },
    {
      unknown: 'whose Ростер failed to load',
      id: 'm2',
      roster: apiError(500, 'INTERNAL_SERVER_ERROR'),
    },
  ]) {
    test(`shows that a Майстер is chosen ${unknown}, when no Запис names him`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(
        ADMIN,
        salonRoutes({ 'GET /admin/salons/s1/masters': roster, [SALON_LIST]: listOf([]) }),
      );
      await signIn(page, ADMIN, `/salons/s1/appointments?masterId=${id}`);
      await expect(page.getByTestId('appointments-empty')).toBeVisible();
      const master = page.getByTestId('appointments-filter-master');
      await expect(master.getByRole('combobox')).toHaveText('Невідомий Майстер');

      await master.locator('.p-select-clear-icon').click();
      await expect(page).not.toHaveURL(/masterId/);
      await expect(master.getByRole('combobox')).toHaveText('Майстер');
    });
  }

  test('the Майстер filter keeps its name when a Запис opened under it is another Майстер’s now', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      salonRoutes({
        // So that the name can come from the rows alone.
        'GET /admin/salons/s1/masters': apiError(500, 'INTERNAL_SERVER_ERROR'),
        [DETAILS]: apiOk(details({ masterId: 'm3', masterName: 'Olga Left' })),
      }),
    );
    await signIn(page, ADMIN, '/salons/s1/appointments?masterId=m2');
    const master = page.getByTestId('appointments-filter-master').getByRole('combobox');
    await expect(master).toHaveText('Ion Popa');

    await page.getByTestId('appointment-row').click();

    await expect(page.getByTestId('appointment-row-master')).toHaveText('Olga Left');
    await expect(master).toHaveText('Ion Popa');
  });

  test('the Майстер filter shows that its Ростер is read, and takes in the one read again', async ({
    page,
    mockBackend,
  }) => {
    const refused = holdResponse(apiError(503, 'INTERNAL_SERVER_ERROR'));
    const read = holdResponse(apiOk({ items: [rosterMaster] }));
    const answers = [refused, read];
    await mockBackend(
      ADMIN,
      salonRoutes({ 'GET /admin/salons/s1/masters': () => answers.shift()!.respond() }),
    );
    const master = page.getByTestId('appointments-filter-master');

    await signIn(page, ADMIN, '/salons/s1/appointments');
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(spinnerOf(master)).toBeVisible();
    await refused.release();
    await expect(spinnerOf(master)).toHaveCount(0);

    await openList(master);
    await read.requested;
    await expect(loadingIn(master)).toBeVisible();
    await read.release();
    await expect(master.getByRole('option', { name: 'Ion Popa' })).toBeVisible();
    await expect(loadingIn(master)).toHaveCount(0);
  });

  test('the Майстер filter says that its Ростер did not load, also with a Майстер chosen', async ({
    page,
    mockBackend,
  }) => {
    let answers = false;
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: listOf([]),
        'GET /admin/salons/s1/masters': () =>
          answers
            ? apiOk({
                items: [{ ...rosterMaster, masterId: 'm1', masterName: 'Ana Rusu' }, rosterMaster],
              })
            : apiError(503, 'INTERNAL_SERVER_ERROR'),
      }),
    );
    const master = page.getByTestId('appointments-filter-master');

    await signIn(page, ADMIN, '/salons/s1/appointments');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await openList(master);
    await expect(notLoadedIn(master)).toHaveCount(1);
    expect(await optionNames(master)).toEqual([]);

    await page.goto('/salons/s1/appointments?masterId=m2');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await openList(master);
    await expect(notLoadedIn(master)).toHaveCount(1);
    expect(await optionNames(master)).toEqual(['Невідомий Майстер']);

    await closeList(master);
    answers = true;
    await openList(master);
    await expect(master.getByRole('combobox')).toHaveText('Ion Popa');
    await expect(notLoadedIn(master)).toHaveCount(0);
    // The keyboard still stands on the chosen one, not on whoever comes first now.
    expect(await optionNames(master)).toEqual(['Ana Rusu', 'Ion Popa']);
    await expect(activeOptionOf(master)).toHaveText('Ion Popa');
  });

  test('says it is loading until the answer comes, for a new filter as well', async ({
    page,
    mockBackend,
  }) => {
    const opening = holdResponse(listOf([appointment()]));
    const filtered = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) => (url.searchParams.has('status') ? filtered : opening).respond(),
      }),
    );
    const loading = page.getByTestId('appointments-loading');
    const rows = page.getByTestId('appointment-row');

    await signIn(page, ADMIN, '/salons/s1/appointments');
    await opening.requested;
    await expect(loading).toHaveText('Завантаження…');
    await opening.release();
    await expect(rows).toHaveCount(1);
    await expect(loading).toHaveCount(0);

    await choose(page.getByTestId('appointments-filter-status'), 'Скасовано');
    await filtered.requested;
    await expect(loading).toHaveText('Завантаження…');
    await expect(rows).toHaveCount(0);
    await filtered.release();
    await expect(page.getByTestId('appointments-failed')).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  test('writes the window it is showing into the address, trimming one too wide to answer', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf([appointment()]);
        },
      }),
    );

    // A whole year: wider than the backend answers, so the tab trims it — and says so in the
    // address, which is what a copied link has to reopen.
    await signIn(page, ADMIN, '/salons/s1/appointments?from=2026-01-01&to=2026-12-31');

    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(page).toHaveURL(/from=2026-01-01/);
    await expect(page).toHaveURL(/to=2026-04-02/);
    expect(asked).toHaveLength(1);
    expect([asked[0].get('from'), asked[0].get('to')]).toEqual(['2026-01-01', '2026-04-02']);
    await expect(page.getByTestId('appointments-filter-to')).toHaveValue('02.04.2026');
  });

  test('says there is no way to create a Запис from the panel', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, salonRoutes({ [SALON_LIST]: listOf([]) }));

    await signIn(page, ADMIN, '/salons/s1/appointments');

    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await expect(page.getByTestId('appointments-readonly')).toContainText('створити Запис неможливо');
    await expect(page.getByRole('button', { name: /Створити|Додати/ })).toHaveCount(0);
  });
});

/** Where the name in the open details leads: none for a name that is only read. */
const linkOf = (page: Page, who: 'client' | 'salon' | 'master') =>
  page.getByTestId(`appointment-details-${who}`).getByRole('link');

const NOBODY = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });

/** The routes of a Салон's card with one Запис on it, and of the card of the Майстер who took it. */
const withDetails = (
  overrides: Record<string, unknown> = {},
  master: Record<string, unknown> = {},
): MockRoutes =>
  salonRoutes({
    [DETAILS]: apiOk(details(overrides)),
    'GET /admin/salons/s1/masters/m2': apiOk({ ...rosterMaster, ...master }),
  });

/** A row of a list that spans venues. */
const atVenue = (overrides: Record<string, unknown> = {}) =>
  appointment({ venueName: 'Beauty Lab', timezone: 'Europe/Chisinau', ...overrides });

/**
 * The routes of `withDetails`, and of the card of the Клієнт: that Запис and a cancelled one, or
 * those of the status asked for.
 */
const withClientCard = (overrides: Record<string, unknown> = {}): MockRoutes => ({
  ...withDetails(overrides),
  ...MARIA_ROUTES,
  'GET /admin/clients/c1/appointments': (url) => {
    const status = url.searchParams.get('status');
    const items = [atVenue(), atVenue({ appointmentId: 'a2', status: 'CANCELLED' })];
    return apiOk({
      items: items.filter((item) => !status || item.status === status),
      nextCursor: null,
    });
  },
});

/** The pickers of «Записи», with nobody to offer. */
const NO_PICKS: MockRoutes = {
  'GET /admin/salons': NOBODY,
  'GET /admin/masters': NOBODY,
  'GET /admin/clients': NOBODY,
};

test.describe('the names in the details of a Запис', () => {
  const SCREENS: { name: string; path: string; routes: MockRoutes }[] = [
    { name: 'the card of a Салон', path: '/salons/s1/appointments', routes: withDetails() },
    {
      name: 'the card of a Майстер салону',
      path: '/salons/s1/masters/m2/appointments',
      routes: withDetails(),
    },
    {
      name: 'the card of a Клієнт',
      path: '/clients/c1/appointments',
      routes: withClientCard(),
    },
    {
      name: '«Записи»',
      path: '/appointments?salonId=s1',
      routes: {
        ...withDetails(),
        ...NO_PICKS,
        'GET /admin/appointments': apiOk({ items: [atVenue()] }),
      },
    },
  ];

  for (const { name, path, routes } of SCREENS) {
    test(`lead to the cards of the Клієнт, the Салон and the Майстер: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, path);
      await page.getByTestId('appointment-row').first().click();

      await expect(linkOf(page, 'client')).toHaveAttribute('href', '/clients/c1');
      await expect(linkOf(page, 'client')).toHaveText('Maria Client');
      await expect(linkOf(page, 'salon')).toHaveAttribute('href', '/salons/s1');
      await expect(linkOf(page, 'salon')).toHaveText('Beauty Lab');
      await expect(linkOf(page, 'master')).toHaveAttribute('href', '/salons/s1/masters/m2');
      await expect(linkOf(page, 'master')).toHaveText('Ion Popa');
    });
  }

  test('are only read where there is no card: of a walk-in, and of a venue that is gone', async ({
    page,
    mockBackend,
  }) => {
    const DAY = '2026-09-21';
    const own = { appointmentId: 'a3', masterId: 'm1', masterName: 'Ana Rusu', salonId: null };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      ...NO_PICKS,
      'GET /admin/appointments/day': apiOk({
        run: null,
        result: {
          runId: 'r1',
          date: DAY,
          builtAt: '2026-09-20T10:00:00.000Z',
          timeZone: 'Europe/Chisinau',
          scannedItems: 3,
          items: [
            atVenue(),
            atVenue({ appointmentId: 'a2' }),
            atVenue({ ...own, venueName: 'Ana Rusu' }),
          ],
        },
      }),
      [DETAILS]: apiOk(details({ clientId: null })),
      'GET /admin/appointments/a2': apiOk(
        details({ appointmentId: 'a2', salonName: null, venueStatus: null }),
      ),
      'GET /admin/appointments/a3': apiOk(
        details({ ...own, salonName: null, venueStatus: null }),
      ),
    });
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);
    const rows = page.getByTestId('appointment-row');
    const client = page.getByTestId('appointment-details-client');
    const venue = page.getByTestId('appointment-details-salon');
    const master = page.getByTestId('appointment-details-master');

    await rows.nth(0).click();
    await expect(page.getByTestId('appointment-details-walk-in')).toBeVisible();
    await expect(client).toHaveText('Maria Client');
    await expect(linkOf(page, 'client')).toHaveCount(0);
    await expect(linkOf(page, 'salon')).toHaveCount(1);
    await expect(linkOf(page, 'master')).toHaveCount(1);

    // Neither card would open, that of a Майстер inside the Салон included.
    await rows.nth(1).click();
    await expect(venue).toHaveText('—');
    await expect(master).toHaveText('Ion Popa');
    await expect(linkOf(page, 'salon')).toHaveCount(0);
    await expect(linkOf(page, 'master')).toHaveCount(0);
    await expect(linkOf(page, 'client')).toHaveCount(1);

    // A Незалежний майстер is the venue himself.
    await rows.nth(2).click();
    await expect(venue).toHaveText('Незалежний майстер');
    await expect(master).toHaveText('Ana Rusu');
    await expect(linkOf(page, 'master')).toHaveCount(0);
    await expect(linkOf(page, 'client')).toHaveCount(1);
  });

  test('say beside them which Клієнт and which venue is Заблокований or Видалений', async ({
    page,
    mockBackend,
  }) => {
    const own = { masterId: 'm1', masterName: 'Ana Rusu', salonId: null, salonName: null };
    const cases: {
      given: Record<string, unknown>;
      states: Partial<Record<'client' | 'salon' | 'master', string>>;
      client?: string;
    }[] = [
      {
        given: { clientStatus: 'blocked', venueStatus: 'deleted' },
        states: { client: 'Заблокований', salon: 'Видалений' },
      },
      // A Незалежний майстер is the venue himself.
      {
        given: { ...own, clientStatus: 'deleted', venueStatus: 'blocked' },
        states: { client: 'Видалений', master: 'Заблокований' },
      },
      {
        given: { clientStatus: 'deleted', clientName: '', venueStatus: 'blocked' },
        states: { client: 'Видалений', salon: 'Заблокований' },
        client: 'Видалений клієнт',
      },
      { given: { clientStatus: 'active', venueStatus: 'active' }, states: {} },
      { given: { ...own, clientId: null, clientStatus: null, venueStatus: null }, states: {} },
      // An older admin-api leaves `clientStatus` out.
      { given: { venueStatus: 'active' }, states: {} },
    ];
    const idOf = (index: number) => `a${index + 1}`;
    const phoneOf = (index: number) => `+3736000001${index}`;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      ...NO_PICKS,
      'GET /admin/appointments': apiOk({
        items: cases.map((_, index) => atVenue({ appointmentId: idOf(index) })),
      }),
      ...Object.fromEntries(
        cases.map(({ given }, index) => [
          `GET /admin/appointments/${idOf(index)}`,
          apiOk(details({ appointmentId: idOf(index), clientPhone: phoneOf(index), ...given })),
        ]),
      ),
    });
    await signIn(page, ADMIN, '/appointments?clientId=c1');

    for (const [index, { states, client = 'Maria Client' }] of cases.entries()) {
      await page.getByTestId('appointment-row').nth(index).click();
      await expect(page.getByTestId('appointment-details-phone')).toHaveText(phoneOf(index));
      await expect(page.getByTestId('appointment-details-client')).toHaveText(client);
      for (const who of ['client', 'salon', 'master'] as const) {
        const state = page.getByTestId(`appointment-details-${who}-state`);
        await expect(state).toHaveText(states[who] ? [states[who]] : []);
      }
    }
  });

  test('open the card of a Видалений Салон too, and Back returns to the filtered list', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...withClientCard({ venueStatus: 'deleted' }),
      'GET /admin/salons/s1': apiOk(
        salon({ status: 'deleted', deletedAt: '2026-08-01T09:00:00.000Z' }),
      ),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    });
    await signIn(page, ADMIN, '/clients/c1/appointments?status=BOOKED');
    await page.getByTestId('appointment-row').click();
    await linkOf(page, 'salon').click();

    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
    await expect(page.getByTestId('card-status')).toHaveText('Видалений');
    await expect(page).toHaveURL(/\/salons\/s1\/profile$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/clients\/c1\/appointments\?status=BOOKED$/);
    await expect(page.getByTestId('appointment-row-status')).toHaveText(['Заброньовано']);
  });

  for (const { who, master } of [
    { who: 'a Майстер who has left the Салон', master: { status: 'INACTIVE' } },
    { who: 'the Власник-майстер', master: { isOwner: true } },
  ]) {
    test(`open the card of ${who} inside it`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, withDetails({}, master));
      await signIn(page, ADMIN, '/salons/s1/appointments');
      await page.getByTestId('appointment-row').click();
      await linkOf(page, 'master').click();

      await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');
      await expect(page.getByTestId('card-context')).toContainText('Beauty Lab');
      await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2\/profile$/);
    });
  }

  test('open the very card the Запис is read on from its top', async ({ page, mockBackend }) => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await mockBackend(ADMIN, withDetails());
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await page.getByTestId('appointment-row').click();
    await expect(linkOf(page, 'salon')).toBeVisible();

    await scrollPageTo(page, 300);
    await pressInPlace(linkOf(page, 'salon'));

    await expect(page.getByTestId('field-name')).toBeAttached();
    await expect(page).toHaveURL(/\/salons\/s1\/profile$/);
    await expect.poll(() => scrollOf(page)).toBe(0);
  });
});

test.describe('appointments in a master card', () => {
  test('a Майстер салону reads his Салон’s list, pinned to him', async ({ page, mockBackend }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      ...salonRoutes({
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf([appointment()]);
        },
      }),
      'GET /admin/salons/s1/masters/m2': apiOk(rosterMaster),
    });

    await signIn(page, ADMIN, '/salons/s1/masters/m2/appointments');

    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    expect(asked[0].get('masterId')).toBe('m2');
    // His own list needs neither the filter nor a column repeating his name.
    await expect(page.getByTestId('appointments-filter-master')).toHaveCount(0);
    await expect(page.getByTestId('appointment-row-master')).toHaveCount(0);
  });

  test('a Незалежний майстер reads his own Записи, with no Салон behind them', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(independentMaster),
      [MASTER_LIST]: listOf([appointment({ masterId: 'm1', masterName: 'Ana Rusu', salonId: null })]),
      [DETAILS]: apiOk(details({ masterId: 'm1', masterName: 'Ana Rusu', salonId: null, salonName: null })),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/appointments');

    const rows = page.getByTestId('appointment-row');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('appointments-filter-master')).toHaveCount(0);

    await rows.nth(0).click();

    await expect(page.getByTestId('appointment-details-salon')).toHaveText('Незалежний майстер');
    await expect(linkOf(page, 'salon')).toHaveCount(0);
    await expect(linkOf(page, 'master')).toHaveAttribute('href', '/independent-masters/m1');
  });
});
