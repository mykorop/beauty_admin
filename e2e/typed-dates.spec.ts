import type { Page } from '@playwright/test';
import { apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, goBackTo, signIn, test } from './fixtures/app.fixture';

/**
 * A date typed by hand into the period and day filters, key by key: `fill` sets the value in one
 * step, as the calendar does, and cannot see what a half-typed date does. The browser is `en-US`,
 * so a date is typed month, day, year.
 */

type MockBackend = (account: typeof ADMIN, routes: MockRoutes) => Promise<unknown>;

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const NO_PROFILES = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });
const NO_ENTRIES = apiOk({ items: [], nextCursor: null });

const SALON = apiOk({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  addressCity: 'Chișinău',
  timezone: 'Europe/Chisinau',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
});

/** What the screens of the platform fill their pickers from. */
const PLATFORM: MockRoutes = {
  'GET /admin/me': ME,
  'GET /admin/salons': NO_PROFILES,
  'GET /admin/masters': NO_PROFILES,
  'GET /admin/clients': NO_PROFILES,
  'GET /admin/salons/s1/masters': apiOk({ items: [] }),
};

const SALON_LIST = 'GET /admin/salons/s1/appointments';

/** The Записи tab of a Салон; every window it asks for lands in `asked`, as «from..to». */
const salonRoutes = (asked: string[]): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': SALON,
  'GET /admin/salons/s1/masters': apiOk({ items: [] }),
  [SALON_LIST]: (url) => {
    asked.push(`${url.searchParams.get('from')}..${url.searchParams.get('to')}`);
    return apiOk({ timezone: 'Europe/Chisinau', items: [] });
  },
});

const FROM = 'appointments-filter-from';
const TO = 'appointments-filter-to';

/**
 * Puts the cursor into the first part of the date and types it at the pace of a person: a burst of
 * keys is over before the screen has redrawn once, and hides what each of them does.
 */
const typeInto = async (page: Page, field: string, keys: string): Promise<void> => {
  await page.getByTestId(field).focus();
  await page.keyboard.type(keys, { delay: 40 });
};

test.describe('a date typed by hand', () => {
  /** Opens a Салон's Записи for 21.12–05.01 and returns the windows it has asked for. */
  const openWindow = async (page: Page, mockBackend: MockBackend): Promise<string[]> => {
    const asked: string[] = [];
    await mockBackend(ADMIN, salonRoutes(asked));
    await signIn(page, ADMIN, '/salons/s1/appointments?from=2026-12-21&to=2027-01-05');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    return asked;
  };

  test('is asked for once, when the field is left, and the other end of the period stays', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openWindow(page, mockBackend);

    await typeInto(page, FROM, '12282026');
    await expect(page.getByTestId(FROM)).toHaveValue('2026-12-28');
    // The field's own calendar button stands between the two.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(TO)).toBeFocused();

    await expect(page).toHaveURL(/from=2026-12-28&to=2027-01-05/);
    await expect(page.getByTestId(FROM)).toHaveValue('2026-12-28');
    await expect(page.getByTestId(TO)).toHaveValue('2027-01-05');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-28..2027-01-05']);
  });

  test('is applied with Enter, and the next one can be typed right after it', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openWindow(page, mockBackend);

    await typeInto(page, TO, '12302026');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/from=2026-12-21&to=2026-12-30/);
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-21..2026-12-30']);
    await expect(page.getByTestId(TO)).toBeFocused();

    // From the year, where the cursor still stands, back to the month.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('12312026');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/from=2026-12-21&to=2026-12-31/);
    await expect
      .poll(() => asked)
      .toEqual(['2026-12-21..2027-01-05', '2026-12-21..2026-12-30', '2026-12-21..2026-12-31']);
  });

  test('is dropped when the field is left before it is finished', async ({ page, mockBackend }) => {
    const asked = await openWindow(page, mockBackend);

    // The year is only begun: the browser takes it for the year 20.
    await typeInto(page, FROM, '122820');
    await expect(page.getByTestId(FROM)).toHaveValue('0020-12-28');
    await page.getByTestId(TO).focus();
    await expect(page.getByTestId(FROM)).toHaveValue('2026-12-21');

    // The month is taken out and never put back.
    await page.keyboard.press('Backspace');
    await expect(page.getByTestId(TO)).toHaveValue('');
    await page.getByTestId(FROM).focus();
    await expect(page.getByTestId(TO)).toHaveValue('2027-01-05');

    await expect(page).toHaveURL(/from=2026-12-21&to=2027-01-05/);
    // A finished date is asked for: the first question since the page was opened.
    await page.getByTestId(TO).fill('2027-01-06');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-21..2027-01-06']);
  });

  test('is not written over by a period that changes meanwhile', async ({ page, mockBackend }) => {
    const asked = await openWindow(page, mockBackend);

    await typeInto(page, TO, '12302026');
    await goBackTo(page, '/salons/s1/appointments?from=2026-12-01&to=2026-12-15');

    await expect(page.getByTestId(FROM)).toHaveValue('2026-12-01');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-01..2026-12-15']);
    await expect(page.getByTestId(TO)).toHaveValue('2026-12-30');
    await page.getByTestId(FROM).focus();

    await expect(page).toHaveURL(/from=2026-12-01&to=2026-12-30/);
    await expect
      .poll(() => asked)
      .toEqual(['2026-12-21..2027-01-05', '2026-12-01..2026-12-15', '2026-12-01..2026-12-30']);
  });

  test('leaves a day picked in the calendar to be applied at once', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openWindow(page, mockBackend);

    // The calendar is a window of the browser's own, so its keys are all there is to press; a try
    // that came too early for it picks nothing, and the next one starts over.
    await page.getByTestId(FROM).focus();
    await expect(async () => {
      await page.keyboard.press('Alt+ArrowDown');
      await expect(page.locator('input:open')).toHaveCount(1, { timeout: 2_000 });
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/from=2026-12-22&to=2027-01-05/, { timeout: 10_000 });
    }).toPass();

    await expect(page.getByTestId(FROM)).toBeFocused();
    await expect(page.getByTestId(FROM)).toHaveValue('2026-12-22');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-22..2027-01-05']);
  });
});

/** The periods below as an endpoint is asked for them when it takes days. */
const AS_DAYS = { opened: '2026-12-21..2027-01-05', typed: '2026-12-21..2026-12-31' };
/** The same when it takes instants: whole days in Chișinău (UTC+2 in winter), the last included. */
const AS_INSTANTS = {
  opened: '2026-12-20T22:00:00.000Z..2027-01-05T22:00:00.000Z',
  typed: '2026-12-20T22:00:00.000Z..2026-12-31T22:00:00.000Z',
};

/** The other screens with a period. */
const PERIODS = [
  {
    screen: 'Записи of the platform',
    path: '/appointments?salonId=s1&',
    route: 'GET /admin/appointments',
    field: 'appointments-filter',
    ...AS_DAYS,
  },
  {
    screen: 'Відгуки',
    path: '/reviews?salonId=s1&',
    route: 'GET /admin/reviews',
    field: 'reviews-filter',
    ...AS_INSTANTS,
  },
  {
    screen: 'Журнал дій',
    path: '/audit-log?',
    route: 'GET /admin/audit',
    field: 'audit-filter',
    ...AS_INSTANTS,
  },
  {
    screen: 'Журнал активності',
    path: '/activity-log?',
    route: 'GET /admin/activity',
    field: 'activity-filter',
    ...AS_INSTANTS,
  },
];

for (const { screen, path, route, field, opened, typed } of PERIODS) {
  test(`a new end of the period typed in ${screen} is asked for once and keeps the start`, async ({
    page,
    mockBackend,
  }) => {
    const asked: string[] = [];
    await mockBackend(ADMIN, {
      ...PLATFORM,
      [route]: (url) => {
        asked.push(`${url.searchParams.get('from')}..${url.searchParams.get('to')}`);
        return apiOk({ items: [], nextCursor: null });
      },
    });
    await signIn(page, ADMIN, `${path}from=2026-12-21&to=2027-01-05`);
    await expect(page.getByTestId(`${field}-to`)).toHaveValue('2027-01-05');
    await expect.poll(() => asked).toEqual([opened]);

    await typeInto(page, `${field}-to`, '12312026');
    await page.getByTestId(`${field}-from`).focus();

    await expect(page).toHaveURL(/from=2026-12-21&to=2026-12-31/);
    await expect(page.getByTestId(`${field}-from`)).toHaveValue('2026-12-21');
    await expect(page.getByTestId(`${field}-to`)).toHaveValue('2026-12-31');
    await expect.poll(() => asked).toEqual([opened, typed]);
  });
}

test.describe('the day of the Записи of the platform', () => {
  const DAY = 'appointments-filter-date';

  /** Opens 21.12 and returns the days asked for. */
  const openDay = async (page: Page, mockBackend: MockBackend): Promise<(string | null)[]> => {
    const asked: (string | null)[] = [];
    await mockBackend(ADMIN, {
      ...PLATFORM,
      'GET /admin/appointments/day': (url) => {
        asked.push(url.searchParams.get('date'));
        return apiOk({ run: null, result: null });
      },
    });
    await signIn(page, ADMIN, '/appointments?date=2026-12-21');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    return asked;
  };

  test('typed by hand is asked for once', async ({ page, mockBackend }) => {
    const asked = await openDay(page, mockBackend);

    await typeInto(page, DAY, '12282026');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/date=2026-12-28/);
    await expect(page.getByTestId(DAY)).toHaveValue('2026-12-28');
    await expect.poll(() => asked).toEqual(['2026-12-21', '2026-12-28']);
  });

  test('is not asked for when the browser completes a part of it', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openDay(page, mockBackend);

    // A lone 0 becomes 01 as the month is left.
    await typeInto(page, DAY, '0');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(DAY)).toHaveValue('2026-01-21');
    await page.keyboard.type('282026', { delay: 40 });
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/date=2026-01-28/);
    await expect.poll(() => asked).toEqual(['2026-12-21', '2026-01-28']);
  });

  test('is applied with Enter on the field’s calendar button, and the calendar stays shut', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openDay(page, mockBackend);

    await typeInto(page, DAY, '12282026');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/date=2026-12-28/);
    // Open, it would stand on the day before this one, and one more Enter would pick that.
    await expect(page.locator('input:open')).toHaveCount(0);
    await expect.poll(() => asked).toEqual(['2026-12-21', '2026-12-28']);
  });
});

test('Back leaves a screen with a date half-way typed in it', async ({ page, mockBackend }) => {
  const asked: string[] = [];
  await mockBackend(ADMIN, {
    ...PLATFORM,
    'GET /admin/audit': (url) => {
      asked.push(url.search);
      return NO_ENTRIES;
    },
  });
  await signIn(page, ADMIN, '/salons');
  await page.locator('a[href="/audit-log"]').click();
  await expect(page.getByTestId('audit-empty')).toBeVisible();

  // The field goes with its screen while the cursor is in it, which the browser may report as left.
  await typeInto(page, 'audit-filter-from', '12282026');
  await page.goBack();

  await page.getByTestId('salons-search').fill('beauty');
  await expect(page).toHaveURL(/\/salons\?q=beauty$/);
  expect(asked).toEqual(['']);
});

test('a typed end before the start leaves the field at once, a reset empties both', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, { ...PLATFORM, 'GET /admin/audit': NO_ENTRIES });
  await signIn(page, ADMIN, '/audit-log?from=2026-12-24');
  await expect(page.getByTestId('audit-empty')).toBeVisible();

  await typeInto(page, 'audit-filter-to', '12232026');
  await expect(page.getByTestId('audit-filter-to')).toHaveValue('2026-12-23');
  await page.keyboard.press('Enter');

  await expect(page.getByTestId('audit-filter-to')).toHaveValue('');
  await expect(page.getByTestId('audit-filter-from')).toHaveValue('2026-12-24');

  await page.getByTestId('audit-filter-reset').click();

  await expect(page).toHaveURL(/\/audit-log$/);
  await expect(page.getByTestId('audit-filter-from')).toHaveValue('');
  await expect(page.getByTestId('audit-filter-to')).toHaveValue('');
});

test('a date emptied by hand takes its filter off', async ({ page, mockBackend }) => {
  await mockBackend(ADMIN, { ...PLATFORM, 'GET /admin/audit': NO_ENTRIES });
  await signIn(page, ADMIN, '/audit-log?from=2026-12-24');
  await expect(page.getByTestId('audit-empty')).toBeVisible();

  await page.getByTestId('audit-filter-from').focus();
  for (const key of ['Backspace', 'ArrowRight', 'Backspace', 'ArrowRight', 'Backspace']) {
    await page.keyboard.press(key);
  }
  await page.getByTestId('audit-filter-to').focus();

  await expect(page).toHaveURL(/\/audit-log$/);
});
