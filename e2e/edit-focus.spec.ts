import type { Locator, Page } from '@playwright/test';
import { apiError, apiOk, type MockResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, goBackTo, signIn, test } from './fixtures/app.fixture';
import { fillDay } from './fixtures/date-field';
import { scrollOf } from './fixtures/scroll';
import { choose } from './fixtures/select';

/**
 * An edit form takes the place of the control that opens it, so the browser drops the focus each
 * time one of the two leaves the page. The form opens on its first field, and the focus is back on
 * the control once the form has gone. What a conflict does to it is in concurrent-edit.spec.ts and
 * stale-schedule.spec.ts.
 */

const ACCOUNT = {
  description: '',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
  phone: '+37360000001',
  email: 'ana@bookme.md',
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
};
const salon = (salonId: string, name: string) => ({
  ...ACCOUNT,
  salonId,
  name,
  ownerName: 'Ana Rusu',
});
const MASTER = {
  ...ACCOUNT,
  masterId: 'm1',
  name: 'Ion Popa',
  specialization: 'barber',
  salon: null,
};
const SALON_MASTER = {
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
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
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
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: ACCOUNT.updatedAt,
});
const HAIRCUT = service('svc1', 'Haircut');
const STYLING = service('svc2', 'Styling');
const copy = (of: typeof HAIRCUT) => ({
  ...of,
  catalog: { durationMinutes: 30, price: 500, isActive: true },
});

const WEEK = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start: '09:00', end: '18:00' }],
}));
const dayOff = (groupId: string, date: string) => ({
  groupId,
  type: 'DAY_OFF',
  fromDate: date,
  toDate: date,
  slots: [],
  createdAt: '2026-09-01T08:00:00.000Z',
});
const schedule = (timeOff: ReturnType<typeof dayOff>[] = []) => ({
  weeklyHours: WEEK,
  schedulePattern: null,
  timeOff,
  appointments: [],
  todayDate: '2026-12-10',
  timezone: 'Europe/Chisinau',
});

const SALON_CARD: MockRoutes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons/s1': apiOk(salon('s1', 'Beauty Lab')),
};
const MASTER_CARD: MockRoutes = {
  ...SALON_CARD,
  'GET /admin/salons/s1/masters/m2': apiOk(SALON_MASTER),
};
const DICTIONARIES = apiOk({
  serviceCategories: ['haircut', 'styling'],
  specializations: ['barber'],
  serviceCurrencies: ['MDL'],
});
const CATALOG: MockRoutes = {
  ...SALON_CARD,
  'GET /admin/dictionaries': DICTIONARIES,
  'GET /admin/salons/s1/services': apiOk({ items: [HAIRCUT, STYLING] }),
};
const COPIES = 'GET /admin/salons/s1/masters/m2/services';
const SCHEDULE = 'GET /admin/salons/s1/masters/m2/schedule';
const SCHEDULE_TAB = '/salons/s1/masters/m2/schedule';
const WEEK_SAVE = 'PUT /admin/salons/s1/masters/m2/hours';
const ROTATION_SAVE = 'PUT /admin/salons/s1/masters/m2/schedule-pattern';
const TIME_OFF_SAVE = 'POST /admin/salons/s1/masters/m2/time-off';
const SCHEDULE_CARD: MockRoutes = {
  ...MASTER_CARD,
  'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
  [SCHEDULE]: apiOk(schedule()),
};

type FormCase = {
  name: string;
  path: string;
  routes: MockRoutes;
  opener: (page: Page) => Locator;
  form: string;
  first: (page: Page) => Locator;
  /** Types what «Зберегти» can send. */
  type: (page: Page) => Promise<void>;
  save: string;
  cancel: string;
};

const byTestId = (id: string) => (page: Page) => page.getByTestId(id);

const FORMS: FormCase[] = [
  {
    name: 'профіль Салону',
    path: '/salons/s1/profile',
    routes: {
      ...SALON_CARD,
      'PATCH /admin/salons/s1/profile': apiOk(salon('s1', 'Beauty Bar')),
    },
    opener: byTestId('profile-edit'),
    form: 'profile-form',
    first: byTestId('edit-name'),
    type: (page) => page.getByTestId('edit-name').fill('Beauty Bar'),
    save: 'edit-save',
    cancel: 'edit-cancel',
  },
  {
    name: 'профіль Незалежного майстра',
    path: '/independent-masters/m1/profile',
    routes: {
      ...SALON_CARD,
      'GET /admin/masters/m1': apiOk(MASTER),
      'PATCH /admin/masters/m1': apiOk({ ...MASTER, name: 'Ion Lupu' }),
    },
    opener: byTestId('profile-edit'),
    form: 'profile-form',
    first: byTestId('edit-name'),
    type: (page) => page.getByTestId('edit-name').fill('Ion Lupu'),
    save: 'edit-save',
    cancel: 'edit-cancel',
  },
  {
    name: 'Майстер салону',
    path: '/salons/s1/masters/m2/profile',
    routes: {
      ...MASTER_CARD,
      'PATCH /admin/salons/s1/masters/m2': apiOk({ ...SALON_MASTER, commissionPercent: 50 }),
    },
    opener: byTestId('master-edit'),
    form: 'master-form',
    first: (page) => page.getByTestId('edit-specialization').getByRole('combobox'),
    type: (page) => page.getByTestId('edit-commissionPercent').fill('50'),
    save: 'edit-save',
    cancel: 'edit-cancel',
  },
  {
    name: 'послуга Каталогу',
    path: '/salons/s1/services',
    routes: {
      ...CATALOG,
      'PATCH /admin/salons/s1/services/svc2': apiOk({ ...STYLING, price: 600 }),
    },
    // Not the first row: the focus is to come back to the same one.
    opener: (page) => page.getByTestId('service-edit').nth(1),
    form: 'service-form',
    first: byTestId('service-name'),
    type: (page) => page.getByTestId('service-price').fill('600'),
    save: 'service-save',
    cancel: 'service-cancel',
  },
  {
    name: 'нова послуга Каталогу',
    path: '/salons/s1/services',
    routes: { ...CATALOG, 'POST /admin/salons/s1/services': apiOk(service('svc3', 'Shave')) },
    opener: byTestId('service-new'),
    form: 'service-form',
    first: byTestId('service-name'),
    type: async (page) => {
      await page.getByTestId('service-name').fill('Shave');
      await choose(page.getByTestId('service-category'), 'Стрижки');
      await page.getByTestId('service-duration').fill('30');
      await page.getByTestId('service-price').fill('500');
    },
    save: 'service-save',
    cancel: 'service-cancel',
  },
  {
    name: 'Копія майстра',
    path: '/salons/s1/masters/m2/services',
    routes: {
      ...CATALOG,
      ...MASTER_CARD,
      [COPIES]: apiOk({ items: [copy(HAIRCUT), copy(STYLING)] }),
      'PATCH /admin/salons/s1/masters/m2/services/svc2': apiOk({ ...copy(STYLING), price: 600 }),
    },
    opener: (page) => page.getByTestId('copy-edit').nth(1),
    form: 'copy-form',
    first: byTestId('copy-duration'),
    type: (page) => page.getByTestId('copy-price').fill('600'),
    save: 'copy-save',
    cancel: 'copy-cancel',
  },
  {
    name: 'нова Копія майстра',
    path: '/salons/s1/masters/m2/services',
    routes: {
      ...CATALOG,
      ...MASTER_CARD,
      [COPIES]: apiOk({ items: [] }),
      'POST /admin/salons/s1/masters/m2/services': apiOk(copy(HAIRCUT)),
    },
    opener: byTestId('copy-new'),
    form: 'copy-form',
    first: (page) => page.getByTestId('copy-service').getByRole('combobox'),
    type: (page) => chooseService(page, 'Haircut'),
    save: 'copy-save',
    cancel: 'copy-cancel',
  },
  {
    name: 'Години роботи Салону',
    path: '/salons/s1/hours',
    routes: {
      ...SALON_CARD,
      'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
      'PUT /admin/salons/s1/hours': apiOk({ days: WEEK }),
    },
    opener: byTestId('hours-edit'),
    form: 'hours-form',
    first: (page) => page.getByTestId('hours-open').first(),
    type: (page) => page.getByTestId('hours-end').first().fill('17:00'),
    save: 'hours-save',
    cancel: 'hours-cancel',
  },
  {
    name: 'тиждень Майстра',
    path: SCHEDULE_TAB,
    routes: { ...SCHEDULE_CARD, [WEEK_SAVE]: apiOk({ days: WEEK }) },
    opener: byTestId('hours-edit'),
    form: 'hours-form',
    first: (page) => page.getByTestId('hours-open').first(),
    type: (page) => page.getByTestId('hours-end').first().fill('17:00'),
    save: 'hours-save',
    cancel: 'hours-cancel',
  },
  {
    name: 'Ротація',
    path: SCHEDULE_TAB,
    routes: { ...SCHEDULE_CARD, [ROTATION_SAVE]: apiOk({ schedulePattern: null }) },
    opener: byTestId('rotation-edit'),
    form: 'rotation-form',
    first: byTestId('rotation-anchor'),
    type: (page) => page.getByTestId('rotation-length').fill('3'),
    save: 'rotation-save',
    cancel: 'rotation-cancel',
  },
  {
    name: 'Відсутність',
    path: SCHEDULE_TAB,
    routes: { ...SCHEDULE_CARD, [TIME_OFF_SAVE]: apiOk({}) },
    opener: byTestId('time-off-add'),
    form: 'time-off-form',
    first: byTestId('time-off-type-DAY_OFF'),
    type: async (page) => {
      await fillDay(page.getByTestId('time-off-from'), '2026-12-14');
      await fillDay(page.getByTestId('time-off-to'), '2026-12-15');
    },
    save: 'time-off-save',
    cancel: 'time-off-cancel',
  },
];

/** The option is named with its category, length and price as well. */
const chooseService = (page: Page, name: string): Promise<void> =>
  choose(page.getByTestId('copy-service'), `${name} · Стрижки · 30 хв · 500 MDL`, undefined, name);

const isFocused = (control: Locator): Promise<boolean> =>
  control.evaluate((element) => element === document.activeElement);

/** «Зберегти» is enabled only once what was typed is drawn: a key pressed before does nothing. */
const pressEnter = async (control: Locator): Promise<void> => {
  await expect(control).toBeEnabled();
  await control.press('Enter');
};

/** Goes on with Tab to `control`, through every field on the way. */
const tabTo = async (page: Page, control: Locator): Promise<void> => {
  for (let step = 0; step < 120 && !(await isFocused(control)); step++) {
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
};

test.describe('the focus of an edit form', () => {
  for (const { name, path, routes, opener, form, first, type, save, cancel } of FORMS) {
    test(`${name}: in its first field, then back on the control that opened it`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, path);

      await opener(page).press('Enter');
      await expect(first(page)).toBeFocused();
      await tabTo(page, page.getByTestId(cancel));
      await expect(page.getByTestId(form).locator('[aria-invalid="true"]')).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(page.getByTestId(form)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(first(page)).toBeFocused();
      await type(page);
      await pressEnter(page.getByTestId(save));
      await expect(page.getByTestId(form)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    });
  }

  test('goes to the table when the control that opened the form has gone or is disabled', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...CATALOG,
      ...MASTER_CARD,
      [COPIES]: apiOk({ items: [copy(HAIRCUT)] }),
      'POST /admin/salons/s1/masters/m2/services': apiOk(copy(STYLING)),
      'PATCH /admin/salons/s1/masters/m2/services/svc1': apiError(404, 'NOT_FOUND'),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/services');
    const table = page.getByRole('region', { name: 'Копії послуг' });

    // The last service of the Каталог without a Копія.
    await page.getByTestId('copy-new').press('Enter');
    await chooseService(page, 'Styling');
    await pressEnter(page.getByTestId('copy-save'));
    await expect(page.getByTestId('copy-new')).toBeDisabled();
    await expect(table).toBeFocused();

    // A Копія that somebody else has removed meanwhile.
    await page.getByTestId('copy-edit').first().press('Enter');
    await page.getByTestId('copy-price').fill('600');
    await pressEnter(page.getByTestId('copy-save'));
    await expect(page.getByTestId('copy-row')).toHaveCount(1);
    await expect(table).toBeFocused();
  });

  test('shows the field and the control in a long list', async ({ page, mockBackend }) => {
    const services = Array.from({ length: 60 }, (_, index) =>
      service(`svc${index}`, `Service ${index}`),
    );
    await mockBackend(ADMIN, {
      ...CATALOG,
      'GET /admin/salons/s1/services': apiOk({ items: services }),
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    const opener = page.getByTestId('service-edit').nth(50);

    await opener.press('Enter');
    await expect(page.getByTestId('service-name')).toBeFocused();
    await expect(page.getByTestId('service-name')).toBeInViewport({ ratio: 1 });
    await page.getByTestId('service-cancel').press('Enter');
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport({ ratio: 1 });
  });

  test('after a click neither scrolls the page nor draws a frame around the button', async ({
    page,
    mockBackend,
  }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await mockBackend(ADMIN, SALON_CARD);
    await signIn(page, ADMIN, '/salons/s1/profile');
    const opener = page.getByTestId('profile-edit');
    const name = page.getByTestId('edit-name');
    const showsFocus = (control: Locator) =>
      control.evaluate((element) => element.matches(':focus-visible'));

    await opener.click();
    await expect(name).toBeFocused();
    expect(await showsFocus(name)).toBe(true);
    // So that the last key before the click is no Tab.
    await name.press('End');

    // Far enough down for the button to be out of sight. The page may be shorter without the form.
    const cancel = page.getByTestId('edit-cancel');
    await cancel.scrollIntoViewIfNeeded();
    const before = await scrollOf(page);
    const { x, y, width, height } = (await cancel.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(opener).toBeFocused();
    expect(await showsFocus(opener)).toBe(false);
    const lowest = await page.evaluate(() => {
      const { scrollHeight, clientHeight } = document.querySelector('.shell-workspace')!;
      return scrollHeight - clientHeight;
    });
    expect(await scrollOf(page)).toBe(Math.min(before, lowest));
    await expect(opener).not.toBeInViewport();
  });

  test('moves nowhere when the form is left for another tab or card', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...CATALOG,
      'GET /admin/salons/s2': apiOk(salon('s2', 'Nail Bar')),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').press('Enter');
    await expect(page.getByTestId('edit-name')).toBeFocused();

    const services = page.getByTestId('card-tab').filter({ hasText: 'Каталог послуг' });
    await services.press('Enter');
    await expect(page.getByTestId('service-row')).toHaveCount(2);
    await expect(services).toBeFocused();

    await page.getByTestId('service-edit').first().press('Enter');
    await expect(page.getByTestId('service-name')).toBeFocused();
    await goBackTo(page, '/salons/s2/profile');
    await expect(page.getByTestId('card-title')).toHaveText('Nail Bar');
    await expect(page.getByTestId('profile-edit')).toBeVisible();
    await expect(page.locator('body')).toBeFocused();

    await page.getByTestId('profile-edit').press('Enter');
    await expect(page.getByTestId('edit-name')).toBeFocused();
    await expect(page.getByTestId('edit-name')).toHaveValue('Nail Bar');
  });
});

/** The key repeats itself for as long as it is held, wherever the focus is by then. */
const holdEnter = async (page: Page, until: Locator): Promise<void> => {
  await page.keyboard.down('Enter');
  await expect(until).toBeFocused();
  for (let repeat = 0; repeat < 3; repeat++) {
    await page.keyboard.down('Enter');
  }
};

test.describe('the Відсутності of the list', () => {
  const REMOVE = 'DELETE /admin/salons/s1/masters/m2/time-off/g2';

  test('«Видалити» and «Скасувати» keep the focus in the row, and a held Enter removes nothing', async ({
    page,
    mockBackend,
  }) => {
    let listed = [dayOff('g1', '2026-12-14'), dayOff('g2', '2026-12-16')];
    const drop = (groupId: string) => (): MockResponse => {
      listed = listed.filter((group) => group.groupId !== groupId);
      return apiOk({});
    };
    const mock = await mockBackend(ADMIN, {
      ...SCHEDULE_CARD,
      [SCHEDULE]: () => apiOk(schedule(listed)),
      [REMOVE]: drop('g2'),
      'DELETE /admin/salons/s1/masters/m2/time-off/g1': drop('g1'),
    });
    await signIn(page, ADMIN, SCHEDULE_TAB);
    const row = page.getByTestId('time-off-row');
    const ask = row.nth(1).getByTestId('time-off-remove');
    const reason = row.nth(1).getByTestId('time-off-remove-reason');

    await ask.focus();
    await holdEnter(page, reason);
    await page.keyboard.up('Enter');
    await expect(reason).toBeFocused();
    await page.getByTestId('time-off-remove-cancel').focus();
    await holdEnter(page, ask);
    await page.keyboard.up('Enter');
    await expect(ask).toBeFocused();

    // One question at a time, and none beside the form: what opens has the focus, not what closes.
    await ask.press('Enter');
    await expect(reason).toBeFocused();
    await row.nth(0).getByTestId('time-off-remove').press('Enter');
    await expect(row.nth(0).getByTestId('time-off-remove-reason')).toBeFocused();
    await expect(reason).toHaveCount(0);
    await ask.press('Enter');
    await expect(reason).toBeFocused();
    await page.getByTestId('time-off-add').press('Enter');
    await expect(page.getByTestId('time-off-type-DAY_OFF')).toBeFocused();
    await expect(page.getByTestId('time-off-remove-reason')).toHaveCount(0);
    await page.getByTestId('time-off-cancel').press('Enter');
    await expect(page.getByTestId('time-off-add')).toBeFocused();

    // Removed at last: the row goes, and the focus stays with the list.
    await ask.press('Enter');
    await reason.fill('Filed by mistake');
    await page.getByTestId('time-off-remove-confirm').press('Enter');
    await expect(row).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Відсутності' })).toBeFocused();
    await expect.poll(() => mock.bodies[REMOVE]).toEqual([{ reason: 'Filed by mistake' }]);

    await row.getByTestId('time-off-remove').press('Enter');
    await page.getByTestId('time-off-remove-confirm').press('Enter');
    await expect(row).toHaveCount(0);
    await expect(page.getByTestId('time-off-add')).toBeFocused();
  });

  test('the last one removed beside the open form leaves the focus in the form', async ({
    page,
    mockBackend,
  }) => {
    let listed = [dayOff('g2', '2026-12-16')];
    await mockBackend(ADMIN, {
      ...SCHEDULE_CARD,
      [SCHEDULE]: () => apiOk(schedule(listed)),
      [REMOVE]: () => {
        listed = [];
        return apiOk({});
      },
    });
    await signIn(page, ADMIN, SCHEDULE_TAB);
    await page.getByTestId('time-off-add').press('Enter');
    await expect(page.getByTestId('time-off-type-DAY_OFF')).toBeFocused();
    await page.getByTestId('time-off-remove').press('Enter');
    await expect(page.getByTestId('time-off-remove-reason')).toBeFocused();

    await page.getByTestId('time-off-remove-confirm').press('Enter');

    await expect(page.getByTestId('time-off-row')).toHaveCount(0);
    await expect(page.getByTestId('time-off-type-DAY_OFF')).toBeFocused();
  });

  test('a question drawn again as its month is turned back to takes the focus from nothing', async ({
    page,
    mockBackend,
  }) => {
    // The calendar opens on the current month, and the Відсутність stands in December.
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await mockBackend(ADMIN, {
      ...SCHEDULE_CARD,
      [SCHEDULE]: (url) =>
        apiOk(
          schedule(
            url.searchParams.get('from')! < '2026-12-15' ? [dayOff('g2', '2026-12-16')] : [],
          ),
        ),
    });
    await signIn(page, ADMIN, SCHEDULE_TAB);
    await page.getByTestId('time-off-remove').press('Enter');
    const reason = page.getByTestId('time-off-remove-reason');
    await expect(reason).toBeFocused();

    await page.getByTestId('calendar-next').press('Enter');
    await expect(reason).toHaveCount(0);
    const previous = page.getByTestId('calendar-prev');
    await previous.press('Enter');

    await expect(reason).toBeVisible();
    await expect(previous).toBeFocused();
  });
});

test('an Enter held on «Задати» does not store the Ротація the form opens on', async ({
  page,
  mockBackend,
}) => {
  const mock = await mockBackend(ADMIN, {
    ...SCHEDULE_CARD,
    [ROTATION_SAVE]: apiOk({ schedulePattern: null }),
  });
  await signIn(page, ADMIN, SCHEDULE_TAB);
  await page.getByTestId('rotation-edit').focus();
  await holdEnter(page, page.getByTestId('rotation-anchor'));
  await page.keyboard.up('Enter');

  await page.getByTestId('rotation-reason').fill('Master asked');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('rotation-form')).toHaveCount(0);
  await expect
    .poll(() => mock.bodies[ROTATION_SAVE]?.map((body) => (body as { reason?: string }).reason))
    .toEqual(['Master asked']);
});

test.describe('a save confirmed over the Записи and refused all the same', () => {
  const APPOINTMENTS = { dates: ['2026-12-14'], appointmentCount: 1, appointments: [] };

  for (const { name, route, code, prefix } of [
    {
      name: 'тиждень Майстра',
      route: WEEK_SAVE,
      code: 'SCHEDULE_CHANGE_HAS_APPOINTMENTS',
      prefix: 'hours',
    },
    {
      name: 'Ротація',
      route: ROTATION_SAVE,
      code: 'SCHEDULE_CHANGE_HAS_APPOINTMENTS',
      prefix: 'rotation',
    },
    {
      name: 'Відсутність',
      route: TIME_OFF_SAVE,
      code: 'TIME_OFF_HAS_APPOINTMENTS',
      prefix: 'time-off',
    },
  ]) {
    test(`${name}: the focus is on «Зберегти»`, async ({ page, mockBackend }) => {
      let saves = 0;
      await mockBackend(ADMIN, {
        ...SCHEDULE_CARD,
        [route]: () =>
          saves++ === 0
            ? apiError(409, code, 'Booked appointments', APPOINTMENTS)
            : apiError(500, 'INTERNAL_SERVER_ERROR'),
      });
      await signIn(page, ADMIN, SCHEDULE_TAB);
      const { opener, type } = FORMS.find((form) => form.name === name)!;
      const save = page.getByTestId(`${prefix}-save`);
      await opener(page).press('Enter');
      await type(page);
      await pressEnter(save);
      await expect(page.getByTestId(`${prefix}-conflict`)).toBeVisible();
      await expect(save).toBeFocused();

      await page.getByTestId(`${prefix}-confirm`).press('Enter');
      await expect(page.locator('.p-toast-message')).toHaveCount(1);
      await expect(page.getByTestId(`${prefix}-conflict`)).toHaveCount(0);
      await expect(save).toBeFocused();
    });
  }

  test('Відсутність over an older one: the same after «Замінити», and after the question about the Записи', async ({
    page,
    mockBackend,
  }) => {
    const answers = [
      apiError(409, 'TIME_OFF_OVERLAPS', 'Held by another absence', {
        dates: ['2026-12-14'],
        timeOff: [dayOff('g1', '2026-12-14')],
      }),
      apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked appointments', APPOINTMENTS),
      apiOk({}),
    ];
    const mock = await mockBackend(ADMIN, {
      ...SCHEDULE_CARD,
      [SCHEDULE]: apiOk(schedule([dayOff('g1', '2026-12-14')])),
      [TIME_OFF_SAVE]: () => answers.shift()!,
    });
    await signIn(page, ADMIN, SCHEDULE_TAB);
    const { type } = FORMS.find((form) => form.name === 'Відсутність')!;
    const save = page.getByTestId('time-off-save');
    await page.getByTestId('time-off-add').press('Enter');
    await type(page);
    await pressEnter(save);
    const replace = page.getByTestId('time-off-overlap-confirm');
    await expect(replace).toBeVisible();
    await expect(save).toBeFocused();

    // Each button goes with its question as it is pressed.
    await pressEnter(replace);
    const confirm = page.getByTestId('time-off-confirm');
    await expect(confirm).toBeVisible();
    await expect(replace).toHaveCount(0);
    await expect(save).toBeFocused();

    await pressEnter(confirm);
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    await expect(page.getByTestId('time-off-add')).toBeFocused();
    await expect.poll(() => mock.bodies[TIME_OFF_SAVE]?.length).toBe(3);
  });
});
