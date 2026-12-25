import type { Page } from '@playwright/test';
import { apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, goBackTo, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { calendarOf, fillDay, focusedDay, openCalendar } from './fixtures/date-field';

/**
 * The date field, in the period and day filters: a date typed by hand, key by key, for `fill` sets
 * the value in one step and cannot see what a half-typed date does; one pasted; and the calendar. The
 * browser is `en-US`, where a date field of its own would begin with the month.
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
 * Types over what the field holds, at the pace of a person: a burst of keys is over before the screen
 * has redrawn once, and hides what each of them does.
 */
const typeInto = async (page: Page, field: string, keys: string): Promise<void> => {
  await page.getByTestId(field).selectText();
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

    await typeInto(page, FROM, '28.12.2026');
    await expect(page.getByTestId(FROM)).toHaveValue('28.12.2026');
    // The field's own calendar button stands between the two.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(TO)).toBeFocused();

    await expect(page).toHaveURL(/from=2026-12-28&to=2027-01-05/);
    await expect(page.getByTestId(FROM)).toHaveValue('28.12.2026');
    await expect(page.getByTestId(TO)).toHaveValue('05.01.2027');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-28..2027-01-05']);
  });

  test('is applied with Enter, and the next one can be typed right after it', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openWindow(page, mockBackend);

    await typeInto(page, TO, '30.12.2026');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/from=2026-12-21&to=2026-12-30/);
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-21..2026-12-30']);
    await expect(page.getByTestId(TO)).toBeFocused();

    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('31.12.2026');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/from=2026-12-21&to=2026-12-31/);
    await expect
      .poll(() => asked)
      .toEqual(['2026-12-21..2027-01-05', '2026-12-21..2026-12-30', '2026-12-21..2026-12-31']);
  });

  test('is dropped when the field is left before it is finished', async ({ page, mockBackend }) => {
    const asked = await openWindow(page, mockBackend);

    // The year is only begun.
    await typeInto(page, FROM, '28.12.20');
    await expect(page.getByTestId(FROM)).toHaveValue('28.12.20');
    await page.getByTestId(TO).focus();
    await expect(page.getByTestId(FROM)).toHaveValue('21.12.2026');

    // A digit is taken out and never put back.
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await expect(page.getByTestId(TO)).toHaveValue('05.01.202');
    await page.getByTestId(FROM).focus();
    await expect(page.getByTestId(TO)).toHaveValue('05.01.2027');

    await expect(page).toHaveURL(/from=2026-12-21&to=2027-01-05/);
    // A finished date is asked for: the first question since the page was opened.
    await fillDay(page.getByTestId(TO), '2027-01-06');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-21..2027-01-06']);
  });

  test('is not written over by a period that changes meanwhile', async ({ page, mockBackend }) => {
    const asked = await openWindow(page, mockBackend);

    await typeInto(page, TO, '30.12.2026');
    await goBackTo(page, '/salons/s1/appointments?from=2026-12-01&to=2026-12-15');

    await expect(page.getByTestId(FROM)).toHaveValue('01.12.2026');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-01..2026-12-15']);
    await expect(page.getByTestId(TO)).toHaveValue('30.12.2026');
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

    await openCalendar(page.getByTestId(FROM));
    await expect(focusedDay(page)).toHaveText('понеділок, 21 грудня 2026 р.');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/from=2026-12-22&to=2027-01-05/);
    await expect(calendarOf(page)).toHaveCount(0);
    await expect(page.getByTestId(FROM)).toBeFocused();
    await expect(page.getByTestId(FROM)).toHaveValue('22.12.2026');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-22..2027-01-05']);
  });

  test('can be pasted, by the mouse too, in any form that begins with the day', async ({
    page,
    mockBackend,
  }) => {
    const asked = await openWindow(page, mockBackend);

    // No key is pressed on the field itself.
    await page.getByTestId(FROM).selectText();
    await page.keyboard.insertText(' 3/12/2026 ');
    await page.getByTestId(TO).focus();

    await expect(page).toHaveURL(/from=2026-12-03&to=2027-01-05/);
    await expect(page.getByTestId(FROM)).toHaveValue('03.12.2026');
    await expect.poll(() => asked).toEqual(['2026-12-21..2027-01-05', '2026-12-03..2027-01-05']);
  });
});

test.describe('the calendar of a date field', () => {
  for (const { language, label, placeholder, button, month, week, day } of [
    {
      language: 'Українська',
      label: 'Від',
      placeholder: 'дд.мм.рррр',
      button: 'Календар: Від',
      month: 'Грудень',
      week: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'],
      day: 'четвер, 3 грудня 2026 р.',
    },
    {
      language: 'Русский',
      label: 'От',
      placeholder: 'дд.мм.гггг',
      button: 'Календарь: От',
      month: 'Декабрь',
      week: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
      day: 'четверг, 3 декабря 2026 г.',
    },
    {
      language: 'Română',
      label: 'De la',
      placeholder: 'zz.ll.aaaa',
      button: 'Calendar: De la',
      month: 'Decembrie',
      week: ['Lun.', 'Mar.', 'Mie.', 'Joi', 'Vin.', 'Sâm.', 'Dum.'],
      day: 'joi, 3 decembrie 2026',
    },
  ]) {
    test(`speaks the language of the panel, as the field does, not the browser’s: ${language}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, { ...PLATFORM, 'GET /admin/audit': NO_ENTRIES });
      await signIn(page, ADMIN, '/audit-log?from=2026-12-03');
      await switchLanguage(page, language);
      const from = page.getByTestId('audit-filter-from');

      await expect(from).toHaveValue('03.12.2026');
      await expect(from).toHaveAccessibleName(label);
      await expect(from).toHaveAttribute('placeholder', placeholder);
      await expect(page.getByRole('button', { name: button, exact: true })).toBeVisible();

      await from.focus();
      await expect(calendarOf(page)).toHaveCount(0);
      await page.keyboard.press('ArrowDown');

      await expect(focusedDay(page)).toHaveText(day);
      await expect(calendarOf(page).locator('.p-datepicker-select-month')).toHaveText(month);
      await expect(calendarOf(page).getByRole('columnheader')).toHaveText(week);
    });
  }

  test('offers no day outside the other end of the period, by a key or by a click', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { ...PLATFORM, 'GET /admin/audit': NO_ENTRIES });
    await signIn(page, ADMIN, '/audit-log?from=2026-12-21&to=2027-01-05');
    const from = page.getByTestId('audit-filter-from');
    await expect(from).toHaveValue('21.12.2026');

    await openCalendar(from);
    for (const [key, day] of [
      ['PageUp', 'субота, 21 листопада 2026 р.'],
      ['End', 'понеділок, 30 листопада 2026 р.'],
      ['PageDown', 'середа, 30 грудня 2026 р.'],
      ['ArrowDown', 'вівторок, 5 січня 2027 р.'],
      ['End', 'вівторок, 5 січня 2027 р.'],
      ['PageDown', 'вівторок, 5 січня 2027 р.'],
      ['Home', 'пʼятниця, 1 січня 2027 р.'],
      ['ArrowLeft', 'четвер, 31 грудня 2026 р.'],
      ['PageDown', 'вівторок, 5 січня 2027 р.'],
    ]) {
      await page.keyboard.press(key);
      await expect(focusedDay(page), key).toHaveText(day);
    }
    const cell = (day: string) => calendarOf(page).getByRole('gridcell').filter({ hasText: day });
    await cell('середа, 6 січня 2027').click();
    await cell('понеділок, 4 січня 2027').click();

    await expect(page).toHaveURL(/from=2027-01-04&to=2027-01-05/);
    await expect(from).toHaveValue('04.01.2027');
  });

  test('opens on the day being typed, which is applied once the calendar is left too', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { ...PLATFORM, 'GET /admin/audit': NO_ENTRIES });
    await signIn(page, ADMIN, '/audit-log?from=2026-12-21');
    await expect(page.getByTestId('audit-empty')).toBeVisible();
    const from = page.getByTestId('audit-filter-from');

    await typeInto(page, 'audit-filter-from', '28.11.2026');
    await openCalendar(from);
    await expect(focusedDay(page)).toHaveText('субота, 28 листопада 2026 р.');
    await page.keyboard.press('PageUp');
    await expect(focusedDay(page)).toHaveText('середа, 28 жовтня 2026 р.');
    await expect(from).toHaveValue('28.11.2026');
    await expect(page).toHaveURL(/from=2026-12-21$/);

    await page.getByTestId('section-title').click();

    await expect(calendarOf(page)).toHaveCount(0);
    await expect(page).toHaveURL(/from=2026-11-28$/);
    await expect(from).toHaveValue('28.11.2026');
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
    await expect(page.getByTestId(`${field}-to`)).toHaveValue('05.01.2027');
    await expect.poll(() => asked).toEqual([opened]);

    await typeInto(page, `${field}-to`, '31.12.2026');
    await page.getByTestId(`${field}-from`).focus();

    await expect(page).toHaveURL(/from=2026-12-21&to=2026-12-31/);
    await expect(page.getByTestId(`${field}-from`)).toHaveValue('21.12.2026');
    await expect(page.getByTestId(`${field}-to`)).toHaveValue('31.12.2026');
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

    await typeInto(page, DAY, '28.12.2026');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/date=2026-12-28/);
    await expect(page.getByTestId(DAY)).toHaveValue('28.12.2026');
    await expect.poll(() => asked).toEqual(['2026-12-21', '2026-12-28']);
  });

  test('is not asked for while one of its digits is typed anew', async ({ page, mockBackend }) => {
    const asked = await openDay(page, mockBackend);

    await page.getByTestId(DAY).focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('Delete');
    // The first of December, on the way to the eleventh.
    await expect(page.getByTestId(DAY)).toHaveValue('1.12.2026');
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/date=2026-12-11/);
    await expect.poll(() => asked).toEqual(['2026-12-21', '2026-12-11']);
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
  await typeInto(page, 'audit-filter-from', '28.12.2026');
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

  await typeInto(page, 'audit-filter-to', '23.12.2026');
  await expect(page.getByTestId('audit-filter-to')).toHaveValue('23.12.2026');
  await page.keyboard.press('Enter');

  await expect(page.getByTestId('audit-filter-to')).toHaveValue('');
  await expect(page.getByTestId('audit-filter-from')).toHaveValue('24.12.2026');

  await page.getByTestId('audit-filter-reset').click();

  await expect(page).toHaveURL(/\/audit-log$/);
  await expect(page.getByTestId('audit-filter-from')).toHaveValue('');
  await expect(page.getByTestId('audit-filter-to')).toHaveValue('');
});

test('a date emptied by hand takes its filter off', async ({ page, mockBackend }) => {
  await mockBackend(ADMIN, { ...PLATFORM, 'GET /admin/audit': NO_ENTRIES });
  await signIn(page, ADMIN, '/audit-log?from=2026-12-24');
  await expect(page.getByTestId('audit-empty')).toBeVisible();

  await page.getByTestId('audit-filter-from').selectText();
  await page.keyboard.press('Backspace');
  await page.getByTestId('audit-filter-to').focus();

  await expect(page).toHaveURL(/\/audit-log$/);
});
