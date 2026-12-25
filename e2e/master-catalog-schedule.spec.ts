import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  type MockResponse,
  type MockRoutes,
  NO_ANSWER,
} from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { fillDay } from './fixtures/date-field';
import { expectMarked } from './fixtures/field';
import { catalogOf, fillNewService, UUID } from './fixtures/new-service';
import {
  expectFieldsNameTheirDay,
  expectSplitDayWarned,
  expectTimeOffFieldsNamed,
} from './fixtures/schedule-fields';
import { choose } from './fixtures/select';

/**
 * The Каталог послуг and the Робочий графік of a Незалежний майстер — the same editors the Салон
 * card uses, on his own path. What these specs are really about is the two places where the screen
 * has to say less than the Салон's: no Копії майстра anywhere in the Каталог, and no Години роботи
 * Салону beside the week.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SERVICES_PATH = '/admin/masters/m1/services';
const SCHEDULE = 'GET /admin/masters/m1/schedule';
const PUT_HOURS = 'PUT /admin/masters/m1/hours';

const master = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  name: 'Ion Popa',
  description: 'Barber since 2019',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: '47.0245',
  locationLongitude: '28.8323',
  phone: '+37360000001',
  email: 'ion@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '#aa3366',
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

/** A service of his own Каталог: no `masterCopyCount`, because there is no Ростер under it. */
const service = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  ...overrides,
});

const DICTIONARIES = apiOk({
  serviceCategories: ['haircut', 'styling', 'beard_and_mustache'],
  specializations: ['barber'],
  serviceCurrencies: ['MDL'],
});

const open = (dayOfWeek: number, start = '09:00', end = '18:00') => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start, end }],
});
const closed = (dayOfWeek: number) => ({ dayOfWeek, isOpen: false, slots: [] });

/** What stands under his Каталог: which price counts, and nothing of what the Клієнт sees. */
const OWN_CATALOG_NOTE = {
  uk: 'Запис створюється за ціною й тривалістю звідси: Копій майстра в Незалежного майстра немає.',
  ru: 'Запись создаётся по цене и длительности отсюда: Копий мастера у Независимого мастера нет.',
  ro: 'Programarea se face la prețul și durata de aici: un Maestru independent nu are Copii de serviciu.',
} as const;

/** A week no Салон could bound: he works Saturdays, and starts before any salon opens. */
const MASTER_WEEK = [
  closed(0),
  open(1, '07:00', '20:00'),
  open(2),
  open(3),
  open(4),
  open(5),
  open(6, '10:00', '16:00'),
];

const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The calendar opens on the current month, so the mock answers relative to the window it is asked
 * for: `from` is always a Monday, which makes `from + 7` the Monday of the grid's second week. That
 * is the venue's today, unless a test that spells its dates out gives its own.
 */
const schedule = (
  url: URL,
  weeklyHours: unknown[] = MASTER_WEEK,
  today?: string,
  schedulePattern: unknown = null,
): MockResponse => {
  const from = url.searchParams.get('from') ?? '';
  return apiOk({
    weeklyHours,
    schedulePattern,
    timeOff: [
      {
        groupId: 'g1',
        type: 'DAY_OFF',
        fromDate: addDays(from, 8),
        toDate: addDays(from, 9),
        slots: [],
        reason: 'Conference',
        createdAt: '2026-09-01T08:00:00.000Z',
      },
    ],
    appointments: [
      {
        appointmentId: 'a1',
        startTime: `${addDays(from, 7)}T08:00:00Z`,
        endTime: `${addDays(from, 7)}T09:00:00Z`,
        status: 'BOOKED',
      },
    ],
    todayDate: today ?? addDays(from, 7),
    timezone: 'Europe/Chisinau',
  });
};

const upcomingCountRoute = (overrides: Record<string, unknown>): MockRoutes =>
  // A card that is not active warns about the Записи still ahead of it (§12), and reads the count.
  overrides['status']
    ? { 'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }) }
    : {};

const catalogRoutes = (
  items: unknown[],
  masterOverrides: Record<string, unknown> = {},
  bookingCounts: Record<string, number> = {},
): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/masters/m1': apiOk(master(masterOverrides)),
  ...upcomingCountRoute(masterOverrides),
  'GET /admin/dictionaries': DICTIONARIES,
  [`GET ${SERVICES_PATH}`]: apiOk({ items, bookingCounts }),
});

const scheduleRoutes = (
  extra: MockRoutes = {},
  masterOverrides: Record<string, unknown> = {},
): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/masters/m1': apiOk(master(masterOverrides)),
  ...upcomingCountRoute(masterOverrides),
  [SCHEDULE]: (url: URL) => schedule(url),
  ...extra,
});

/** Rows are Monday first: row 0 is Monday, row 6 Sunday. */
const weekRow = (page: Page, index: number) => page.getByTestId('schedule-day').nth(index);
const editRow = (page: Page, index: number) => page.getByTestId('hours-edit-day').nth(index);
const rotationDay = (page: Page, index: number) => page.getByTestId('rotation-day').nth(index);

test.describe('independent master service catalog', () => {
  test('lists his own Каталог, with no Копії column and no cascade warning', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      catalogRoutes(
        [
          service(),
          service({
            serviceId: 'svc2',
            name: 'Beard trim',
            category: 'beard_and_mustache',
            isActive: false,
          }),
        ],
        {},
        { svc2: 5 },
      ),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    const rows = page.getByTestId('service-row');
    await expect(rows).toHaveCount(2);
    // How many Записи each has had — a deactivated service keeps its history.
    await expect(page.getByTestId('service-row-bookings')).toHaveText(['0', '5']);
    await expect(rows.nth(0).getByTestId('service-row-name')).toHaveText('Haircut');
    await expect(rows.nth(0).getByTestId('service-row-category')).toHaveText('Стрижки');
    await expect(rows.nth(0).getByTestId('service-row-duration')).toHaveText('30 хв');
    await expect(rows.nth(0).getByTestId('service-row-price')).toContainText('500');
    await expect(rows.nth(0).getByTestId('service-row-currency')).toHaveText('MDL');
    await expect(rows.nth(1).getByTestId('service-row-active')).toHaveText('Деактивована');

    // Nothing here belongs to the Салон half of the Каталог.
    await expect(page.getByTestId('service-row-copies')).toHaveCount(0);
    await expect(page.getByTestId('services-copies-note')).toHaveCount(0);
    await expect(page.getByTestId('services-own-catalog-note')).toBeVisible();
  });

  test('marks a Прихована послуга in the list and in the form, where nothing changes it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...catalogRoutes([
        service({ hiddenFromClients: true }),
        service({ serviceId: 'svc2', isActive: false, hiddenFromClients: true }),
        service({ serviceId: 'svc3', hiddenFromClients: false }),
        // As an older admin-api answers.
        service({ serviceId: 'svc4' }),
      ]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(
        service({ price: 600, hiddenFromClients: true, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    const rows = page.getByTestId('service-row');
    await expect(rows).toHaveCount(4);
    const mark = (index: number) => rows.nth(index).getByTestId('service-row-hidden');
    await expect(rows.nth(0).getByTestId('service-row-active')).toHaveText('Активна');
    await expect(mark(0)).toHaveText('Прихована від Клієнтів');
    await expect(rows.nth(1).getByTestId('service-row-active')).toHaveText('Деактивована');
    await expect(mark(1)).toHaveText('Прихована від Клієнтів');
    await expect(mark(2)).toHaveCount(0);
    await expect(mark(3)).toHaveCount(0);

    await rows.nth(3).getByTestId('service-edit').click();
    await expect(page.getByTestId('service-form')).toBeVisible();
    await expect(page.getByTestId('service-hidden')).toHaveCount(0);
    await page.getByTestId('service-cancel').click();

    await rows.nth(0).getByTestId('service-edit').click();
    await expect(page.getByTestId('service-hidden')).toHaveText('Прихована від Клієнтів');
    // A line of text: the only thing to tick is still the activity.
    await expect(page.getByTestId('service-form').getByRole('checkbox')).toHaveCount(1);
    await page.getByTestId('service-price').fill('600');
    await page.getByTestId('service-save').click();

    await expect(rows.nth(0).getByTestId('service-row-price')).toContainText('600');
    await expect(mark(0)).toBeVisible();
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', price: 600 },
    ]);
  });

  test('says under his Каталог which price counts, not what the Клієнт sees', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, catalogRoutes([service()]));
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    const note = page.getByTestId('services-own-catalog-note');
    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expect(note).toHaveText(OWN_CATALOG_NOTE[code]);
    }
  });

  test('creates a service in MDL only, priced as the Клієнт will book it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...catalogRoutes([]),
      [`POST ${SERVICES_PATH}`]: {
        status: 201,
        body: apiOk(
          service({
            serviceId: 'svc9',
            name: 'Beard trim',
            category: 'beard_and_mustache',
            durationMinutes: 20,
            price: 250,
          }),
        ).body,
      },
    });
    await signIn(page, ADMIN, '/independent-masters/m1/services');
    await expect(page.getByTestId('services-empty')).toBeVisible();

    await page.getByTestId('service-new').click();
    await expect(page.getByTestId('service-mdl-only')).toBeVisible();

    await page.getByTestId('service-name').fill('Beard trim');
    await choose(page.getByTestId('service-category'), 'Барберинг');
    await page.getByTestId('service-duration').fill('20');
    await page.getByTestId('service-price').fill('250');
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('service-row-name')).toHaveText('Beard trim');
    expect(mock.bodies[`POST ${SERVICES_PATH}`]).toEqual([
      {
        serviceId: expect.stringMatching(UUID),
        name: 'Beard trim',
        description: '',
        category: 'beard_and_mustache',
        durationMinutes: 20,
        price: 250,
        currency: 'MDL',
        isActive: true,
      },
    ]);
  });

  test('a new service whose answer is lost is stored once, sent again or looked for in the table', async ({
    page,
    mockBackend,
  }) => {
    // Two tries of each form: the first is always lost, and the last one refused.
    const answers = [NO_ANSWER, false, NO_ANSWER, apiError(500, 'INTERNAL_SERVER_ERROR')] as const;
    const catalog = catalogOf(
      SERVICES_PATH,
      (sent) => service(sent),
      (post) => answers[post],
    );
    const mock = await mockBackend(ADMIN, { ...catalogRoutes([]), ...catalog.routes });
    await signIn(page, ADMIN, '/independent-masters/m1/services');
    const save = page.getByTestId('service-save');
    const lost = page
      .locator('.p-toast-message')
      .filter({ hasText: 'Відповідь не надійшла. Можливо, зміну вже збережено' });

    await fillNewService(page);
    await save.click();
    await expect(lost).toHaveCount(1);
    await save.click();
    await expect(page.getByTestId('service-row')).toHaveCount(1);

    await fillNewService(page);
    await save.click();
    await expect.poll(() => mock.bodies[`POST ${SERVICES_PATH}`].length).toBe(3);
    await save.click();
    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері.');
    // The second try was answered, and the first may be stored all the same.
    await page.getByTestId('service-cancel').click();
    await expect(page.getByTestId('service-row')).toHaveCount(2);

    const [first, repeat, other] = (
      mock.bodies[`POST ${SERVICES_PATH}`] as { serviceId: string }[]
    ).map(({ serviceId }) => serviceId);
    expect(first).toMatch(UUID);
    expect(repeat).toBe(first);
    expect(other).not.toBe(first);
  });

  test('never warns about Копії — a new price is the one Клієнти book at', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...catalogRoutes([service()]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(
        service({ price: 600, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    await page.getByTestId('service-edit').click();
    await page.getByTestId('service-duration').fill('40');
    await page.getByTestId('service-price').fill('600');
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);

    await page.getByTestId('service-reason').fill('Master asked by phone');
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('service-row-price')).toContainText('600');
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      {
        updatedAt: '2026-06-01T00:00:00.000Z',
        durationMinutes: 40,
        price: 600,
        reason: 'Master asked by phone',
      },
    ]);
  });

  test('deactivates a service and brings it back — it is never deleted', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...catalogRoutes([service()]),
      [`DELETE ${SERVICES_PATH}/svc1`]: apiOk(
        service({ isActive: false, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(service({ updatedAt: '2026-09-21T10:05:00.000Z' })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    await page.getByTestId('service-deactivate').click();
    await expect(page.getByTestId('service-row-active')).toHaveText('Деактивована');

    await page.getByTestId('service-activate').click();
    await expect(page.getByTestId('service-row-active')).toHaveText('Активна');
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-09-21T10:00:00.000Z', isActive: true },
    ]);
  });

  test('offers to reload when the Майстер edited the service meanwhile', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...catalogRoutes([service()]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiError(409, 'EDIT_CONFLICT'),
      [`GET ${SERVICES_PATH}/svc1`]: apiOk(
        service({ name: 'Haircut deluxe', updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    await page.getByTestId('service-edit').click();
    await page.getByTestId('service-price').fill('600');
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();
    await expect(page.getByTestId('service-name')).toHaveValue('Haircut deluxe');
  });

  test('is read-only for a Видалений майстер', async ({ page, mockBackend }) => {
    await mockBackend(
      ADMIN,
      catalogRoutes([service()], { status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/services');

    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-new')).toHaveCount(0);
    await expect(page.getByTestId('service-edit')).toHaveCount(0);
    await expect(page.getByTestId('service-deactivate')).toHaveCount(0);
  });
});

test.describe('independent master working schedule', () => {
  test('shows his week alone — no Години роботи Салону bound it', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, scheduleRoutes());
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await expect(page.getByTestId('schedule-day')).toHaveCount(7);
    await expect(weekRow(page, 0).getByTestId('schedule-day-master')).toContainText(
      '07:00 – 20:00',
    );
    // Saturday: a day no Салон week would have allowed him.
    await expect(weekRow(page, 5).getByTestId('schedule-day-master')).toContainText(
      '10:00 – 16:00',
    );
    await expect(weekRow(page, 6).getByTestId('schedule-day-master')).toContainText('Не працює');

    // The Салон column, the «sticks out» flag and the read that would fetch the bounds are absent.
    await expect(page.getByTestId('schedule-day-salon')).toHaveCount(0);
    await expect(page.getByTestId('schedule-day-outside')).toHaveCount(0);
  });

  test('says «Не задано» of a week that was never stored, until the first one is saved', async ({
    page,
    mockBackend,
  }) => {
    const saved = [closed(0), open(1), ...[2, 3, 4, 5, 6].map(closed)];
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [SCHEDULE]: (url: URL) => schedule(url, []),
        [PUT_HOURS]: apiOk({ days: saved }),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    const days = page.getByTestId('schedule-day-master');
    await expect(days).toHaveText(Array(7).fill('Не задано'));
    await switchLanguage(page, 'Română');
    await expect(days).toHaveText(Array(7).fill('Nesetat'));
    await switchLanguage(page, 'Русский');
    await expect(days).toHaveText(Array(7).fill('Не задано'));

    await page.getByTestId('hours-edit').click();
    await editRow(page, 0).getByTestId('hours-open').check();
    await page.getByTestId('hours-save').click();

    // The other six were sent as closed: days off now, and no longer days nobody has set.
    await expect(days).toHaveText(['09:00 – 18:00', ...Array(6).fill('Не работает')]);
    await expect
      .poll(() => mock.bodies[PUT_HOURS])
      .toEqual([{ masterHours: saved, seenHours: [] }]);
  });

  test('reads a day missing from a week that has others as a day off', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      scheduleRoutes({ [SCHEDULE]: (url: URL) => schedule(url, [open(1), closed(2)]) }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await expect(page.getByTestId('schedule-day-master')).toHaveText([
      '09:00 – 18:00',
      ...Array(6).fill('Не працює'),
    ]);
  });

  test('sends the whole week with the reason, and the calendar follows the saved week', async ({
    page,
    mockBackend,
  }) => {
    const saved = [
      closed(0),
      open(1, '08:00', '19:00'),
      open(2),
      open(3),
      open(4),
      open(5),
      open(6, '10:00', '16:00'),
    ];
    const mock = await mockBackend(ADMIN, scheduleRoutes({ [PUT_HOURS]: apiOk({ days: saved }) }));
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page.getByTestId('hours-edit').click();
    // Nothing above him: no day shows bounds, and none can stick out of them.
    await expect(page.getByTestId('hours-bounds')).toHaveCount(0);
    await expect(page.getByTestId('hours-outside')).toHaveCount(0);

    await editRow(page, 0).getByTestId('hours-start').fill('08:00');
    await editRow(page, 0).getByTestId('hours-end').fill('19:00');
    await page.getByTestId('hours-reason').fill('Master asked by phone');
    await page.getByTestId('hours-save').click();

    await expect(weekRow(page, 0).getByTestId('schedule-day-master')).toContainText(
      '08:00 – 19:00',
    );
    expect(mock.bodies[PUT_HOURS]).toEqual([
      { masterHours: saved, seenHours: MASTER_WEEK, reason: 'Master asked by phone' },
    ]);
  });

  test('names every field of his week by its day', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, scheduleRoutes());
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');
    await page.getByTestId('hours-edit').click();

    await expectFieldsNameTheirDay(page);
    await expect(
      page.getByLabel('понеділок, Відкриття', { exact: true }),
    ).toHaveAccessibleDescription('');
  });

  test('warns that saving a changed day of two windows leaves one, and keeps both of an untouched day', async ({
    page,
    mockBackend,
  }) => {
    const twoWindows = (dayOfWeek: number) => ({
      dayOfWeek,
      isOpen: true,
      slots: [
        { start: '09:00', end: '13:00' },
        { start: '14:00', end: '18:00' },
      ],
    });
    const stored = [closed(0), twoWindows(1), twoWindows(2), ...MASTER_WEEK.slice(3)];
    const saved = [closed(0), open(1), ...stored.slice(2)];
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [SCHEDULE]: (url: URL) => schedule(url, stored),
        [PUT_HOURS]: apiOk({ days: saved }),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');
    await page.getByTestId('hours-edit').click();

    await expectSplitDayWarned(page, editRow(page, 0), '09:00 – 13:00, 14:00 – 18:00');
    await page.getByTestId('hours-save').click();

    await expect(page.getByTestId('hours-form')).toHaveCount(0);
    expect(mock.bodies[PUT_HOURS]).toEqual([{ masterHours: saved, seenHours: stored }]);
  });

  test('says which hour a day misses, and lets the day be closed without it', async ({
    page,
    mockBackend,
  }) => {
    const saved = [closed(0), closed(1), ...MASTER_WEEK.slice(2)];
    const mock = await mockBackend(ADMIN, scheduleRoutes({ [PUT_HOURS]: apiOk({ days: saved }) }));
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');
    await page.getByTestId('hours-edit').click();
    const monday = editRow(page, 0);
    const save = page.getByTestId('hours-save');

    await monday.getByTestId('hours-start').fill('');
    await expectMarked(monday.getByTestId('hours-start'), 'Вкажіть початок і кінець.');
    await monday.getByTestId('hours-open').uncheck();
    await expect(save).toBeEnabled();
    await monday.getByTestId('hours-open').check();
    await expectMarked(monday.getByTestId('hours-start'), 'Вкажіть початок і кінець.');
    await expect(save).toBeDisabled();

    await monday.getByTestId('hours-open').uncheck();
    await save.click();
    await expect(weekRow(page, 0).getByTestId('schedule-day-master')).toContainText('Не працює');
    expect(mock.bodies[PUT_HOURS]).toEqual([{ masterHours: saved, seenHours: MASTER_WEEK }]);
  });

  test('saves over the Записи his new week leaves standing only the week they were named for', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [PUT_HOURS]: (_url: URL, body: unknown) => {
          const { masterHours, allowExistingAppointments } = body as {
            masterHours: unknown[];
            allowExistingAppointments?: boolean;
          };
          return allowExistingAppointments
            ? apiOk({ days: masterHours })
            : apiError(
                409,
                'SCHEDULE_CHANGE_HAS_APPOINTMENTS',
                'Booked appointments no longer fit',
                {
                  dates: ['2026-10-12'],
                  appointmentCount: 1,
                  appointments: [],
                },
              );
        },
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page.getByTestId('hours-edit').click();
    await editRow(page, 0).getByTestId('hours-end').fill('14:00');
    await page.getByTestId('hours-save').click();
    await expect(page.getByTestId('hours-conflict')).toContainText('поза робочим часом: 1');

    // The Записи were named for the week sent: another week has to be sent, and refused, first.
    await editRow(page, 0).getByTestId('hours-end').fill('15:00');
    await expect(page.getByTestId('hours-conflict')).toHaveCount(0);
    await page.getByTestId('hours-save').click();
    await page.getByTestId('hours-confirm').click();

    await expect(page.getByTestId('hours-form')).toHaveCount(0);
    await expect(weekRow(page, 0).getByTestId('schedule-day-master')).toContainText(
      '07:00 – 15:00',
    );
    const week = (end: string) => [
      closed(0),
      open(1, '07:00', end),
      open(2),
      open(3),
      open(4),
      open(5),
      open(6, '10:00', '16:00'),
    ];
    expect(mock.bodies[PUT_HOURS]).toEqual([
      { masterHours: week('14:00'), seenHours: MASTER_WEEK },
      { masterHours: week('15:00'), seenHours: MASTER_WEEK },
      {
        masterHours: week('15:00'),
        seenHours: MASTER_WEEK,
        allowExistingAppointments: true,
      },
    ]);
  });

  test('draws the month a Клієнт would meet: working days, Відсутності and Записи', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, scheduleRoutes());
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await expect(page.getByTestId('calendar-day').first()).toBeVisible();
    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
    await expect(page.getByTestId('time-off-row').getByTestId('time-off-type')).toHaveText(
      'Відпустка',
    );
  });

  test('leads from the Записи of a day to his own tab «Записи» on that day', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    const booked = {
      appointmentId: 'a1',
      startTime: '2026-12-07T08:00:00Z',
      endTime: '2026-12-07T09:00:00Z',
      status: 'BOOKED',
      clientName: 'Maria Client',
      masterId: 'm1',
      masterName: 'Ion Popa',
      salonId: null,
      serviceNames: ['Haircut'],
      totalPrice: 500,
      currency: 'MDL',
      isManual: false,
    };
    await mockBackend(
      ADMIN,
      scheduleRoutes({
        'GET /admin/masters/m1/appointments': ({ searchParams: asked }) => {
          const thatDay = ['from', 'to'].every((end) => asked.get(end) === '2026-12-07');
          return apiOk({ timezone: 'Europe/Chisinau', items: thatDay ? [booked] : [] });
        },
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page
      .getByTestId('calendar-day')
      .getByRole('link', { name: 'Записів: 1, 7 груд. 2026 р.', exact: true })
      .click();

    await expect(page).toHaveURL(
      '/independent-masters/m1/appointments?from=2026-12-07&to=2026-12-07',
    );
    await expect(page.getByTestId('appointment-row-when')).toHaveText(['7 груд. 2026 р., 10:00']);
  });

  test('sets and clears the Ротація on his own calendar', async ({ page, mockBackend }) => {
    const PATTERN = 'PUT /admin/masters/m1/schedule-pattern';
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [PATTERN]: (_url: URL, body: unknown) =>
          apiOk({ schedulePattern: (body as { pattern: unknown }).pattern }),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await expect(page.getByTestId('rotation-summary')).toContainText('Ротації немає');
    await page.getByTestId('rotation-edit').click();

    await page.getByTestId('rotation-length').fill('3');
    await rotationDay(page, 2).uncheck();
    await page.getByTestId('rotation-reason').fill('Master asked by phone');
    await page.getByTestId('rotation-save').click();

    await expect(page.getByTestId('rotation-form')).toHaveCount(0);
    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 3 дн.');
    expect(mock.bodies[PATTERN]).toEqual([
      {
        pattern: {
          patternType: 'CYCLE',
          anchorDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          cycleLength: 3,
          workingOffsets: [0, 1],
        },
        seenPattern: null,
        reason: 'Master asked by phone',
      },
    ]);
  });

  test('warns of a cycle that leaves him no working day, in the form and once it is stored', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-25T09:00:00Z'));
    await mockBackend(
      ADMIN,
      scheduleRoutes({
        [SCHEDULE]: (url: URL) => schedule(url, MASTER_WEEK, '2026-12-25'),
        'PUT /admin/masters/m1/schedule-pattern': (_url: URL, body: unknown) =>
          apiOk({ schedulePattern: (body as { pattern: unknown }).pattern }),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');
    const warning = page.getByTestId('rotation-no-day');

    // Sunday, the one day he has off.
    await page.getByTestId('rotation-edit').click();
    await fillDay(page.getByTestId('rotation-anchor'), '2026-12-27');
    await page.getByTestId('rotation-length').fill('7');
    await expect(warning).toHaveCount(0);
    await rotationDay(page, 1).uncheck();
    await expect(warning).toContainText('у Майстра немає жодного робочого дня');

    await page.getByTestId('rotation-save').click();
    await expect(page.getByTestId('rotation-form')).toHaveCount(0);
    await expect(page.getByTestId('rotation-summary')).toContainText('робочі дні циклу: 1.');
    await expect(warning).toBeVisible();
  });

  test('names the Відсутність a new one would replace, and replaces it only after «Замінити»', async ({
    page,
    mockBackend,
  }) => {
    const CREATE = 'POST /admin/masters/m1/time-off';
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [SCHEDULE]: (url: URL) => schedule(url, MASTER_WEEK, '2026-12-24'),
        [CREATE]: (_url: URL, body: unknown) => {
          const { timeOff } = body as { timeOff: { replaceGroupIds?: string[] } };
          return timeOff.replaceGroupIds?.includes('g7')
            ? {
                status: 201,
                body: apiOk({ groupId: 'g9', slots: [], createdAt: '', ...timeOff }).body,
              }
            : apiError(409, 'TIME_OFF_OVERLAPS', 'Held by another absence', {
                dates: ['2027-01-05'],
                timeOff: [
                  {
                    groupId: 'g7',
                    type: 'CUSTOM_HOURS',
                    fromDate: '2027-01-05',
                    toDate: '2027-01-05',
                    slots: [{ start: '06:00', end: '09:00' }],
                    createdAt: '2026-12-01T08:00:00.000Z',
                  },
                ],
              });
        },
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-01-05');
    await fillDay(page.getByTestId('time-off-to'), '2027-01-05');
    await page.getByTestId('time-off-save').click();
    await expect(page.getByTestId('time-off-overlap-conflict')).toContainText(
      'На ці дні вже подано: Особливі години 06:00 – 09:00, 5 січ. 2027 р. На спільних днях (5 січ. 2027 р.) лишиться тільки нова Відсутність.',
    );
    await page.getByTestId('time-off-overlap-confirm').click();

    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    const timeOff = { type: 'DAY_OFF', fromDate: '2027-01-05', toDate: '2027-01-05' };
    expect(mock.bodies[CREATE]).toEqual([
      { timeOff },
      { timeOff: { ...timeOff, replaceGroupIds: ['g7'] } },
    ]);
  });

  test('says over his Записи that особливі години take new ones within the window', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await mockBackend(
      ADMIN,
      scheduleRoutes({
        'POST /admin/masters/m1/time-off': apiError(
          409,
          'TIME_OFF_HAS_APPOINTMENTS',
          'Booked appointments in range',
          { dates: ['2026-12-14'], appointmentCount: 1, appointments: [] },
        ),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
    await fillDay(page.getByTestId('time-off-from'), '2026-12-14');
    await fillDay(page.getByTestId('time-off-to'), '2026-12-14');
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-conflict')).toContainText(
      'Поза цим вікном уже є активні Записи: 1 (14 груд. 2026 р.). Особливі години нічого не скасовують — ці Записи лишаться. Нові Записи Клієнти зможуть створити на ці дні лише в межах вікна.',
    );
  });

  test('names the types and the times in the form of his Відсутність', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, scheduleRoutes());
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');
    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();

    await expectTimeOffFieldsNamed(page, 'independent');
  });

  test('names no Салон and no Власник on his schedule, a day of two windows included', async ({
    page,
    mockBackend,
  }) => {
    const twoWindows = {
      ...open(1),
      slots: [
        { start: '09:00', end: '13:00' },
        { start: '14:00', end: '19:00' },
      ],
    };
    await mockBackend(
      ADMIN,
      scheduleRoutes({
        [SCHEDULE]: (url: URL) =>
          schedule(
            url,
            MASTER_WEEK.map((day) => (day.dayOfWeek === 1 ? twoWindows : day)),
          ),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');
    await page.getByTestId('hours-edit').click();
    await page.getByTestId('rotation-edit').click();
    await expect(page.getByTestId('rotation-form')).toBeVisible();
    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();

    for (const [language, split] of [
      [
        'Русский',
        'Задано несколько окон (09:00 – 13:00, 14:00 – 19:00). Они сохранятся, пока вы не измените этот день; после изменения останется одно окно.',
      ],
      [
        'Română',
        'Sunt setate mai multe intervale (09:00 – 13:00, 14:00 – 19:00). Ele se păstrează până modificați această zi; după modificare rămâne un singur interval.',
      ],
      [
        'Українська',
        'Задано кілька вікон (09:00 – 13:00, 14:00 – 19:00). Вони збережуться, доки ви не зміните цей день; після зміни лишиться одне вікно.',
      ],
    ]) {
      await switchLanguage(page, language);
      await expect(editRow(page, 0).getByTestId('hours-split')).toHaveText(split);
      await expect(page.locator('app-working-schedule')).not.toContainText(
        /салон|salon|власник|владел|proprietar/i,
      );
    }
  });

  test('files a Відсутність no Салон week could refuse', async ({ page, mockBackend }) => {
    // The day of the Відсутність below has to stay ahead.
    await page.clock.setFixedTime(new Date('2026-12-25T09:00:00Z'));
    const CREATE = 'POST /admin/masters/m1/time-off';
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [CREATE]: (_url: URL, body: unknown) => ({
          status: 201,
          body: apiOk({
            groupId: 'g9',
            createdAt: '2026-09-21T10:00:00.000Z',
            slots: [],
            ...((body as { timeOff: Record<string, unknown> }).timeOff ?? {}),
          }).body,
        }),
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page.getByTestId('time-off-add').click();
    // Особливі години starting before any Салон opens: nothing bounds them here.
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
    await fillDay(page.getByTestId('time-off-from'), '2027-03-01');
    await fillDay(page.getByTestId('time-off-to'), '2027-03-01');
    await page.getByTestId('time-off-start').fill('07:00');
    await page.getByTestId('time-off-end').fill('11:00');
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[CREATE]).toEqual([
      {
        timeOff: {
          type: 'CUSTOM_HOURS',
          fromDate: '2027-03-01',
          toDate: '2027-03-01',
          slots: [{ start: '07:00', end: '11:00' }],
        },
      },
    ]);
  });

  test('names in the form the last day his Відсутність may end on, and files one that ends on it', async ({
    page,
    mockBackend,
  }) => {
    const CREATE = 'POST /admin/masters/m1/time-off';
    const mock = await mockBackend(
      ADMIN,
      scheduleRoutes({
        [SCHEDULE]: (url: URL) => schedule(url, MASTER_WEEK, '2026-12-24'),
        [CREATE]: (_url: URL, body: unknown) => {
          const { timeOff } = body as { timeOff: { toDate: string } };
          return timeOff.toDate > '2027-12-24'
            ? apiError(400, 'BOOKING_DATE_TOO_FAR', 'Date is too far ahead', {
                maxDate: '2027-12-24',
                maxForwardDays: 365,
              })
            : {
                status: 201,
                body: apiOk({ groupId: 'g9', slots: [], createdAt: '', ...timeOff }).body,
              };
        },
      }),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-12-20');
    await fillDay(page.getByTestId('time-off-to'), '2027-12-30');
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-refusal')).toHaveText(
      'Період має закінчитися до 24 груд. 2027 р. включно.',
    );
    await expect(page.locator('.p-toast-message')).toHaveCount(0);

    await fillDay(page.getByTestId('time-off-to'), '2027-12-24');
    await expect(page.getByTestId('time-off-refusal')).toHaveCount(0);
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[CREATE]).toEqual([
      { timeOff: { type: 'DAY_OFF', fromDate: '2027-12-20', toDate: '2027-12-30' } },
      { timeOff: { type: 'DAY_OFF', fromDate: '2027-12-20', toDate: '2027-12-24' } },
    ]);
  });

  test('offers no editing for a Видалений майстер, and warns of no Ротація', async ({
    page,
    mockBackend,
  }) => {
    // Sundays only, his day off.
    const sundays = { anchorDate: '2026-12-27', cycleLength: 7, workingOffsets: [0] };
    await mockBackend(
      ADMIN,
      scheduleRoutes(
        { [SCHEDULE]: (url: URL) => schedule(url, MASTER_WEEK, undefined, sundays) },
        { status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' },
      ),
    );
    await signIn(page, ADMIN, '/independent-masters/m1/schedule');

    await expect(page.getByTestId('schedule-day')).toHaveCount(7);
    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 7 дн.');
    await expect(page.getByTestId('rotation-no-day')).toHaveCount(0);
    await expect(page.getByTestId('hours-edit')).toHaveCount(0);
    await expect(page.getByTestId('rotation-edit')).toHaveCount(0);
    await expect(page.getByTestId('time-off-add')).toHaveCount(0);
  });
});
