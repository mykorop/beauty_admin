import type { Locator, Page } from '@playwright/test';
import { listenTo } from './fixtures/announcements';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  expect,
  NO_DETAILED_STATS,
  signIn,
  switchLanguage,
  test,
} from './fixtures/app.fixture';
import { fillDay } from './fixtures/date-field';
import { choose } from './fixtures/select';

/**
 * What a screen reader is told of a load without the focus moving: how many rows a list of profiles
 * has found, and that what a card, a tab or a journal waited for has come, or has not. All of it
 * is said by one region that is on every page (`Announcer`) and that nobody sees. A failure that is
 * a `role="alert"` on its screen is announced by itself.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const REFUSED = apiError(500, 'INTERNAL_SERVER_ERROR');
const BUILT_AT = '2026-09-20T10:00:00.000Z';
const NO_ROWS = apiOk({ items: [], nextCursor: null });
const LOADED = 'Дані завантажено.';
const NOT_LOADED = 'Не вдалося завантажити дані.';

const announcements = (page: Page): Locator => page.getByTestId('announcements');

const profile = (id: string, name: string) => ({
  // Each list identifies its rows by an id of its own and ignores the other two.
  salonId: id,
  masterId: id,
  clientId: id,
  name,
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  specialization: 'barber',
  email: `${id}@bookme.md`,
  phone: '+37360000000',
  rating: 4.5,
  reviewCount: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
});

const listing = (...items: unknown[]) => apiOk({ builtAt: BUILT_AT, items });
const TWO_PROFILES = listing(profile('p1', 'Beauty Lab'), profile('p2', 'Maria Rusu'));

for (const list of [
  { path: '/salons', call: 'GET /admin/salons', testId: 'salons' },
  { path: '/independent-masters', call: 'GET /admin/masters', testId: 'masters' },
  { path: '/clients', call: 'GET /admin/clients', testId: 'clients' },
]) {
  test.describe(`the list of ${list.path}`, () => {
    test('says once how many a search or a filter has found, in the language of the panel', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: TWO_PROFILES });
      await signIn(page, ADMIN, list.path);
      await expect(announcements(page)).toHaveText('Знайдено: 2');
      const announced = await listenTo(announcements(page));
      const search = page.getByTestId(`${list.testId}-search`);
      const expected: string[] = [];

      for (const { language, nobody, one } of [
        { language: 'Українська', nobody: 'Нічого не знайдено.', one: 'Знайдено: 1' },
        { language: 'Русский', nobody: 'Ничего не найдено.', one: 'Найдено: 1' },
        { language: 'Română', nobody: 'Nu s-a găsit nimic.', one: 'Rezultate: 1' },
      ]) {
        // The switch itself finds nothing new.
        await switchLanguage(page, language);
        for (const [typed, said] of [
          ['zzz', nobody],
          ['maria', one],
        ]) {
          await search.fill(typed);
          expected.push(said);
          await expect.poll(announced).toEqual(expected);
        }
      }

      await choose(page.getByTestId(`${list.testId}-status-filter`), 'Blocat');
      expected.push('Nu s-a găsit nimic.');
      await expect.poll(announced).toEqual(expected);
    });

    test('says that it did not load, and how many each «Оновити» that was answered has found', async ({
      page,
      mockBackend,
    }) => {
      let answer: MockResponse = REFUSED;
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: () => answer });
      await signIn(page, ADMIN, list.path);
      const notLoaded = 'Не вдалося завантажити список. Натисніть «Оновити».';
      await expect(announcements(page)).toHaveText(notLoaded);
      const announced = await listenTo(announcements(page));
      const refresh = page.getByTestId(`${list.testId}-refresh`).locator('button');

      answer = TWO_PROFILES;
      await refresh.click();
      await expect.poll(announced).toEqual(['Знайдено: 2']);

      // The list stays, and the toast says why nothing new has come.
      answer = REFUSED;
      const refused = page.waitForResponse((response) => response.status() === 500);
      await refresh.click();
      await refused;
      await expect(refresh).toBeEnabled();

      answer = TWO_PROFILES;
      await refresh.click();
      await expect.poll(announced).toEqual(['Знайдено: 2', 'Знайдено: 2']);
    });
  });
}

test('a total of thousands is said as the language of the panel writes it', async ({
  page,
  mockBackend,
}) => {
  const many = Array.from({ length: 1539 }, (_, index) => profile(`p${index}`, `Name ${index}`));
  await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': listing(...many) });
  await signIn(page, ADMIN, '/clients');

  // A regular expression: a string would take U+00A0 for an ordinary space.
  await expect(announcements(page)).toHaveText(/^Знайдено: 1\u00a0539$/);
});

const SALON = {
  ...profile('s1', 'Beauty Lab'),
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
  timezone: 'Europe/Chisinau',
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  updatedAt: '2026-05-02T11:30:00.000Z',
};
const MASTER = { ...SALON, masterId: 'm1', name: 'Ion Popa', salon: null };
const SALON_MASTER = {
  masterId: 'm1',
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
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
};
const CLIENT = {
  ...SALON,
  clientId: 'c1',
  firstName: 'Maria',
  lastName: 'Rusu',
  avatarUrl: '',
};

/** What stands around the read a screen waits for. */
const AROUND: MockRoutes = {
  'GET /admin/me': ME,
  'GET /admin/salons': listing(profile('s1', 'Beauty Lab')),
  'GET /admin/masters': listing(),
  'GET /admin/clients': listing(),
  'GET /admin/salons/s1': apiOk(SALON),
  'GET /admin/salons/s1/masters': apiOk({ items: [] }),
  'GET /admin/salons/s1/masters/m1': apiOk(SALON_MASTER),
  'GET /admin/salons/s1/services': apiOk({ items: [] }),
  'GET /admin/masters/m1': apiOk(MASTER),
  'GET /admin/clients/c1': apiOk(CLIENT),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: [],
    specializations: [],
    serviceCurrencies: [],
  }),
  'GET /admin/stats/basic': EMPTY_STATS,
  'GET /admin/stats/detailed': NO_DETAILED_STATS,
};

/** What the region says of a refusal, or the test id of the alert that says it on the screen. */
type Refusal = { failure: string } | { alert: string };

type LoadingScreen = Refusal & {
  address: string;
  /** The read the screen waits for, and its answer. */
  read: string;
  answer: MockResponse;
  /** What the region holds while that read is on its way: the rest of the screen came before it. */
  before?: string;
};

const APPOINTMENTS = apiOk({ timezone: 'Europe/Chisinau', items: [] });
const scheduleWith = (...appointments: unknown[]) =>
  apiOk({
    weeklyHours: [],
    schedulePattern: null,
    timeOff: [],
    appointments,
    todayDate: '2026-09-20',
    timezone: 'Europe/Chisinau',
  });
const SCHEDULE = scheduleWith();

const onCard = (
  address: string,
  read: string,
  answer: MockResponse,
  refusal: Refusal = { failure: NOT_LOADED },
): LoadingScreen => ({ address, read, answer, before: LOADED, ...refusal });

const SCREENS: LoadingScreen[] = [
  {
    address: '/salons/s1/profile',
    read: 'GET /admin/salons/s1',
    answer: apiOk(SALON),
    failure: NOT_LOADED,
  },
  onCard('/salons/s1/hours', 'GET /admin/salons/s1/hours', apiOk({ days: [] })),
  onCard('/salons/s1/roster', 'GET /admin/salons/s1/masters', apiOk({ items: [] })),
  onCard('/salons/s1/services', 'GET /admin/salons/s1/services', apiOk({ items: [] })),
  onCard('/salons/s1/appointments', 'GET /admin/salons/s1/appointments', APPOINTMENTS),
  onCard('/salons/s1/reviews', 'GET /admin/reviews', NO_ROWS, { alert: 'reviews-failed' }),
  onCard(
    '/salons/s1/media',
    'GET /admin/salons/s1/media',
    apiOk({ avatarUrl: null, images: [], certificates: [] }),
    { alert: 'media-failed' },
  ),
  onCard('/salons/s1/invites', 'GET /admin/salons/s1/invites', NO_ROWS),
  onCard('/salons/s1/history', 'GET /admin/audit', NO_ROWS, { alert: 'history-failed' }),
  onCard('/salons/s1/activity', 'GET /admin/activity', NO_ROWS, { alert: 'activity-failed' }),
  onCard('/independent-masters/m1/schedule', 'GET /admin/masters/m1/schedule', SCHEDULE),
  onCard(
    '/salons/s1/masters/m1/services',
    'GET /admin/salons/s1/masters/m1/services',
    apiOk({ items: [] }),
  ),
  onCard('/clients/c1/appointments', 'GET /admin/clients/c1/appointments', NO_ROWS),
  { address: '/audit-log', read: 'GET /admin/audit', answer: NO_ROWS, alert: 'audit-failed' },
  {
    address: '/activity-log',
    read: 'GET /admin/activity',
    answer: NO_ROWS,
    alert: 'activity-failed',
  },
  {
    address: '/reviews?salonId=s1',
    read: 'GET /admin/reviews',
    answer: NO_ROWS,
    alert: 'reviews-failed',
  },
  {
    address: '/appointments?salonId=s1',
    read: 'GET /admin/appointments',
    answer: apiOk({ items: [] }),
    failure: NOT_LOADED,
  },
  {
    address: '/appointments',
    read: 'GET /admin/appointments/day',
    answer: apiOk({ run: null, result: null }),
    alert: 'appointments-day-load-failed',
  },
  {
    address: '/settings',
    read: 'GET /admin/settings',
    answer: apiOk({ ukrainianPhonesEnabled: false }),
    alert: 'settings-failed',
  },
  {
    address: '/dashboard',
    read: 'GET /admin/stats/basic',
    answer: EMPTY_STATS,
    before: LOADED,
    failure: 'Не вдалося завантажити показники. Натисніть «Оновити».',
  },
  {
    address: '/dashboard',
    read: 'GET /admin/stats/detailed',
    answer: NO_DETAILED_STATS,
    before: LOADED,
    alert: 'detailed-stats-load-failed',
  },
];

test.describe('a screen that waits for its data', () => {
  for (const { address, read, answer, before = '', ...refusal } of SCREENS) {
    test(`${address}, ${read}: says that the data has come, or that it has not`, async ({
      page,
      mockBackend,
    }) => {
      let held = holdResponse(answer);
      await mockBackend(ADMIN, { ...AROUND, [read]: () => held.respond() });

      await signIn(page, ADMIN, address);
      await held.requested;
      await expect(announcements(page)).toHaveText(before);
      const announced = await listenTo(announcements(page));
      await held.release();
      await expect.poll(announced).toEqual([LOADED]);

      held = holdResponse(REFUSED);
      await page.reload();
      await held.requested;
      await expect(announcements(page)).toHaveText(before);
      const announcedAnew = await listenTo(announcements(page));
      await held.release();
      if ('failure' in refusal) {
        await expect.poll(announcedAnew).toEqual([refusal.failure]);
      } else {
        await expect(
          page
            .locator(`[data-testid="${refusal.alert}"]`)
            .locator('xpath=ancestor-or-self::*[@role="alert"]'),
        ).toBeVisible();
      }
    });
  }

  test('a card without its profile says that the profile was not found', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s9': apiError(404, 'NOT_FOUND'),
    });
    await signIn(page, ADMIN, '/salons/s9/profile');

    await expect(page.getByTestId('card-not-found')).toBeVisible();
    await expect(announcements(page)).toHaveText('Салон не знайдено.');
  });

  test('a journal says that its rows have come for every filter, and nothing of «Показати давніші»', async ({
    page,
    mockBackend,
  }) => {
    const asked: string[] = [];
    let refuse = false;
    await mockBackend(ADMIN, {
      ...AROUND,
      'GET /admin/audit': (url) => {
        asked.push(url.search);
        if (refuse) {
          return REFUSED;
        }
        return apiOk({ items: [], nextCursor: url.searchParams.has('cursor') ? null : 'older' });
      },
    });
    await signIn(page, ADMIN, '/audit-log');
    await expect(announcements(page)).toHaveText(LOADED);
    const announced = await listenTo(announcements(page));

    await page.getByTestId('audit-more').click();
    await expect(page.getByTestId('audit-more')).toHaveCount(0);
    // A refused «Оновити» leaves the rows, and its toast tells it.
    const refresh = page.getByTestId('audit-refresh').getByRole('button');
    refuse = true;
    await refresh.click();
    await expect(page.getByTestId('toast')).toBeVisible();
    await expect(refresh).toBeEnabled();
    refuse = false;
    await refresh.click();
    await expect.poll(announced).toEqual([LOADED]);
    await choose(page.getByTestId('audit-filter-target-type'), 'Салон');
    await expect.poll(announced).toEqual([LOADED, LOADED]);
    expect(asked).toHaveLength(5);
  });
});

test('the Журнал активності says how far back it has been searched, after every page that found nothing', async ({
  page,
  mockBackend,
}) => {
  const pages: Record<string, MockResponse> = {
    first: apiOk({ items: [], nextCursor: 'second', searchedTo: '2026-12-21T22:30:00.000Z' }),
    // Two presses within one minute of a busy day read the same, and both are answered.
    second: apiOk({ items: [], nextCursor: 'third', searchedTo: '2026-12-16T00:49:50.000Z' }),
    third: apiOk({ items: [], nextCursor: 'fourth', searchedTo: '2026-12-16T00:49:10.000Z' }),
    fourth: apiOk({ items: [], nextCursor: null, searchedTo: null }),
  };
  const first = holdResponse(pages['first']);
  await mockBackend(ADMIN, {
    ...AROUND,
    'GET /admin/activity': (url) => {
      const cursor = url.searchParams.get('cursor');
      return cursor === null ? first.respond() : pages[cursor];
    },
  });
  await signIn(page, ADMIN, '/activity-log?outcome=failed');
  await first.requested;
  const announced = await listenTo(announcements(page));
  const more = page.getByTestId('activity-more');
  const opened = `${LOADED} Переглянуто все від 22 груд. 2026 р., 00:30.`;
  const said = [opened];
  await first.release();
  await expect.poll(announced).toEqual(said);

  await page.getByTestId('activity-refresh').click();
  said.push(opened);
  await expect.poll(announced).toEqual(said);

  for (let time = 0; time < 2; time++) {
    await more.click();
    said.push('Переглянуто все від 16 груд. 2026 р., 02:49.');
    await expect.poll(announced).toEqual(said);
  }

  // Another language rewrites the line and says nothing, as the last page does.
  await switchLanguage(page, 'Русский');
  await expect(page.getByTestId('activity-searched-to')).toContainText('Просмотрено всё');
  await more.click();
  await expect(more).toHaveCount(0);
  await choose(page.getByTestId('activity-filter-outcome'), 'Отказ');
  said.push('Данные загружены. Просмотрено всё начиная с 22 дек. 2026 г., 00:30.');
  await expect.poll(announced).toEqual(said);
});

test('a month of the Календар is told by the calendar alone, and the Записи of its day by their tab', async ({
  page,
  mockBackend,
}) => {
  await page.clock.setFixedTime('2026-12-10T09:00:00.000Z');
  await mockBackend(ADMIN, {
    ...AROUND,
    'GET /admin/masters/m1/schedule': scheduleWith({
      appointmentId: 'a1',
      startTime: '2027-01-12T08:00:00Z',
      endTime: '2027-01-12T09:00:00Z',
      status: 'BOOKED',
    }),
    'GET /admin/masters/m1/appointments': REFUSED,
  });
  await signIn(page, ADMIN, '/independent-masters/m1/schedule');
  await expect(page.getByTestId('calendar-month')).toContainText('грудень 2026');
  await expect(announcements(page)).toHaveText(LOADED);
  const announced = await listenTo(announcements(page));
  const told = await listenTo(page.getByTestId('calendar-loading'));

  await page.getByTestId('calendar-next').click();
  await expect(page.getByTestId('calendar-month')).toContainText('січень 2027');
  await expect.poll(told).toEqual(['Завантаження: січень 2027 р.']);

  // Refused, so that its words are not those of a month: had one been said here too, it would show.
  await page.getByTestId('calendar-appointments').click();
  await expect(page).toHaveURL(/\/appointments\?from=2027-01-12&to=2027-01-12$/);
  await expect.poll(announced).toEqual([NOT_LOADED]);
});

test('a period too long to be read is said to be so, and the rows of a shorter one to have come', async ({
  page,
  mockBackend,
}) => {
  await page.clock.setFixedTime('2026-12-24T10:00:00.000Z');
  await mockBackend(ADMIN, { ...AROUND, 'GET /admin/activity': NO_ROWS });
  await signIn(page, ADMIN, '/activity-log?from=2026-12-01');
  await expect(announcements(page)).toHaveText(LOADED);
  const announced = await listenTo(announcements(page));

  await fillDay(page.getByTestId('activity-filter-from'), '2026-01-01');
  const tooLong =
    'Без акаунта чи Місця журнал показує щонайбільше 31 день. Звузьте період або задайте акаунт чи Місце.';
  await expect.poll(announced).toEqual([tooLong]);
  await fillDay(page.getByTestId('activity-filter-from'), '2026-12-02');
  await expect.poll(announced).toEqual([tooLong, LOADED]);
});

test('the figures of the dashboard are said to have come anew, and a refusal is left to its toast', async ({
  page,
  mockBackend,
}) => {
  let answer = EMPTY_STATS;
  await mockBackend(ADMIN, { ...AROUND, 'GET /admin/stats/basic': () => answer });
  await signIn(page, ADMIN);
  await expect(page.getByTestId('detailed-stats-never')).toBeVisible();
  await expect(page.getByTestId('tile-clients-total')).toBeVisible();
  await expect(announcements(page)).toHaveText(LOADED);
  const refresh = page.getByTestId('dashboard-refresh').locator('button');

  answer = REFUSED;
  await refresh.click();
  await expect(page.getByTestId('toast')).toContainText('Помилка на сервері');
  await expect(refresh).toBeEnabled();
  const announced = await listenTo(announcements(page));

  answer = EMPTY_STATS;
  await refresh.click();
  await expect.poll(announced).toEqual([LOADED]);
});

test('a gathering started over a day that did not load is not said to be that day', async ({
  page,
  mockBackend,
}) => {
  const run = {
    runId: 'run-1',
    status: 'running',
    startedAt: BUILT_AT,
    finishedAt: null,
    scannedItems: 0,
    estimatedItems: null,
    errorCode: null,
  };
  let state = REFUSED;
  await mockBackend(ADMIN, {
    ...AROUND,
    'GET /admin/appointments/day': () => state,
    'POST /admin/appointments/day': { status: 202, ...apiOk(run) },
  });
  await signIn(page, ADMIN, '/appointments');
  await expect(page.getByTestId('appointments-day-load-failed')).toBeVisible();
  const announced = await listenTo(announcements(page));

  state = apiOk({ run, result: null });
  await page.getByTestId('appointments-day-run').click();
  await expect(page.getByTestId('appointments-day').getByRole('status')).toHaveText(
    'Збирання Записів за день триває.',
  );

  // The next thing said is about the next screen.
  await page.getByTestId('sidebar').getByRole('link', { name: 'Салони' }).click();
  await expect.poll(announced).toEqual(['Знайдено: 1']);
});

test('nothing of it is seen, and no page grows for it', async ({ page, mockBackend }) => {
  await mockBackend(ADMIN, { ...AROUND, 'GET /admin/salons': TWO_PROFILES });
  await signIn(page, ADMIN, '/salons');
  await expect(announcements(page)).toHaveText('Знайдено: 2');

  const box = await announcements(page).boundingBox();
  expect(box).toMatchObject({ width: 1, height: 1 });
  expect(
    await page.evaluate(() => {
      const { scrollHeight, scrollWidth } = document.documentElement;
      return [scrollHeight - innerHeight, scrollWidth - innerWidth];
    }),
  ).toEqual([0, 0]);
});
