import type { Locator, Page } from '@playwright/test';
import { apiError, apiOk, holdResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { fillDay } from './fixtures/date-field';
import { scrollOf, scrollPageTo } from './fixtures/scroll';

/**
 * A form answers a press of «Зберегти» above its buttons: with a question about the Записи in the
 * way, with a refusal, or with the news that somebody else has saved first. The answer pushes the
 * buttons down, and they are often at the edge of the window already, so the page moves until the
 * whole answer is on the screen. What the answers say is in the spec of each form.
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
const SALON = { ...ACCOUNT, salonId: 's1', name: 'Beauty Lab', ownerName: 'Ana Rusu' };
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
const SERVICE = {
  serviceId: 'svc1',
  name: 'Haircut',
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
};
const COPY = { ...SERVICE, catalog: { durationMinutes: 30, price: 500, isActive: true } };

const WINDOW = { start: '09:00', end: '18:00' };
/** Every day but Sunday, as in most Салони. */
const WEEK = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: dayOfWeek > 0,
  slots: dayOfWeek > 0 ? [WINDOW] : [],
}));

const SALON_CARD: MockRoutes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons/s1': apiOk(SALON),
  'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
  'GET /admin/salons/s1/services': apiOk({ items: [SERVICE] }),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut'],
    specializations: ['barber'],
    serviceCurrencies: ['MDL'],
  }),
};
const MASTER_CARD: MockRoutes = {
  ...SALON_CARD,
  'GET /admin/salons/s1/masters/m2': apiOk(SALON_MASTER),
  'GET /admin/salons/s1/masters/m2/services': apiOk({ items: [COPY] }),
  'GET /admin/salons/s1/masters/m2/schedule': apiOk({
    weeklyHours: WEEK,
    schedulePattern: null,
    timeOff: [],
    appointments: [],
    todayDate: '2026-12-10',
    timezone: 'Europe/Chisinau',
  }),
};

const SALON_WEEK = 'PUT /admin/salons/s1/hours';
const SALON_PROFILE = 'PATCH /admin/salons/s1/profile';
const SCHEDULE_TAB = '/salons/s1/masters/m2/schedule';

const EDIT_CONFLICT = apiError(409, 'EDIT_CONFLICT');
const appointmentsInTheWay = (code: string) =>
  apiError(409, code, 'Booked appointments', {
    dates: ['2026-12-14', '2026-12-21', '2026-12-28'],
    appointmentCount: 3,
    appointments: [],
  });
const HAS_APPOINTMENTS = appointmentsInTheWay('SCHEDULE_CHANGE_HAS_APPOINTMENTS');
const MASTERS_IN_THE_WAY = apiError(409, 'ROSTER_HOURS_OUTSIDE_SALON_HOURS', 'Outside', {
  masters: ['Ion Ceban', 'Ana Rusu', 'Vlad Popa'].map((masterName, index) => ({
    masterId: `m${index + 1}`,
    masterName,
    dayOfWeek: 1,
    slots: [WINDOW],
  })),
});

type AnswerCase = {
  name: string;
  path: string;
  routes: MockRoutes;
  /** Opens the form and types what «Зберегти» can send. */
  type: (page: Page) => Promise<void>;
  save: string;
  /** The test ids of the answer, of its first row if it has some, and of the button in it. */
  answer: string;
  button?: string;
};

const typeWeek = async (page: Page): Promise<void> => {
  await page.getByTestId('hours-edit').click();
  await page.getByTestId('hours-edit-day').nth(2).getByTestId('hours-end').fill('17:00');
};
/** It opens on a cycle that can be saved as it is. */
const openRotation = (page: Page): Promise<void> => page.getByTestId('rotation-edit').click();
const typeTimeOff = async (page: Page): Promise<void> => {
  await page.getByTestId('time-off-add').click();
  await fillDay(page.getByTestId('time-off-from'), '2026-12-14');
  await fillDay(page.getByTestId('time-off-to'), '2026-12-28');
};
const typeHours = async (page: Page): Promise<void> => {
  await page.getByTestId('time-off-add').click();
  await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
  await fillDay(page.getByTestId('time-off-from'), '2026-12-14');
  await fillDay(page.getByTestId('time-off-to'), '2026-12-14');
};
const typeInto =
  (open: string, field: string) =>
  async (page: Page): Promise<void> => {
    await page.getByTestId(open).click();
    await page.getByTestId(field).fill('25');
  };

const QUESTION: AnswerCase = {
  name: 'Години роботи Салону, a question',
  path: '/salons/s1/hours',
  routes: { ...SALON_CARD, [SALON_WEEK]: HAS_APPOINTMENTS },
  type: typeWeek,
  save: 'hours-save',
  answer: 'hours-conflict',
  button: 'hours-confirm',
};
const WEEK_OF_MASTER: AnswerCase = {
  name: 'тиждень Майстра, a question',
  path: SCHEDULE_TAB,
  routes: { ...MASTER_CARD, 'PUT /admin/salons/s1/masters/m2/hours': HAS_APPOINTMENTS },
  type: typeWeek,
  save: 'hours-save',
  answer: 'hours-conflict',
  button: 'hours-confirm',
};
const ANSWERS: AnswerCase[] = [
  QUESTION,
  {
    ...QUESTION,
    name: 'Години роботи Салону, three masters in the way',
    routes: { ...SALON_CARD, [SALON_WEEK]: MASTERS_IN_THE_WAY },
    answer: 'hours-refusal',
    button: undefined,
  },
  {
    ...QUESTION,
    name: 'Години роботи Салону, a week changed meanwhile',
    routes: { ...SALON_CARD, [SALON_WEEK]: EDIT_CONFLICT },
    answer: 'hours-stale',
    button: 'hours-reload',
  },
  WEEK_OF_MASTER,
  {
    name: 'Ротація, a question',
    path: SCHEDULE_TAB,
    routes: {
      ...MASTER_CARD,
      'PUT /admin/salons/s1/masters/m2/schedule-pattern': HAS_APPOINTMENTS,
    },
    type: openRotation,
    save: 'rotation-save',
    answer: 'rotation-conflict',
    button: 'rotation-confirm',
  },
  {
    name: 'Відсутність, a question',
    path: SCHEDULE_TAB,
    routes: {
      ...MASTER_CARD,
      'POST /admin/salons/s1/masters/m2/time-off': appointmentsInTheWay(
        'TIME_OFF_HAS_APPOINTMENTS',
      ),
    },
    type: typeTimeOff,
    save: 'time-off-save',
    answer: 'time-off-conflict',
    button: 'time-off-confirm',
  },
  {
    name: 'Відсутність, a question about an older one',
    path: SCHEDULE_TAB,
    routes: {
      ...MASTER_CARD,
      'POST /admin/salons/s1/masters/m2/time-off': apiError(
        409,
        'TIME_OFF_OVERLAPS',
        'Held by another absence',
        {
          dates: ['2026-12-15'],
          timeOff: [
            {
              groupId: 'g1',
              type: 'DAY_OFF',
              fromDate: '2026-12-15',
              toDate: '2026-12-15',
              slots: [],
              createdAt: '2026-09-01T08:00:00.000Z',
            },
          ],
        },
      ),
    },
    type: typeTimeOff,
    save: 'time-off-save',
    answer: 'time-off-overlap-conflict',
    button: 'time-off-overlap-confirm',
  },
  {
    name: 'Відсутність, a refusal',
    path: SCHEDULE_TAB,
    routes: {
      ...MASTER_CARD,
      // In words of two lines: one line takes no more place than the buttons did.
      'POST /admin/salons/s1/masters/m2/time-off': apiError(
        400,
        'MASTER_HOURS_OUTSIDE_SALON_HOURS',
        'Outside',
        {
          dayOfWeek: 1,
          outsideSlot: { start: '09:00', end: '13:00' },
          salonSlots: [
            { start: '10:00', end: '14:00' },
            { start: '15:00', end: '20:00' },
          ],
        },
      ),
    },
    type: typeHours,
    save: 'time-off-save',
    answer: 'time-off-refusal',
  },
  {
    name: 'профіль Салону',
    path: '/salons/s1/profile',
    routes: { ...SALON_CARD, [SALON_PROFILE]: EDIT_CONFLICT },
    type: typeInto('profile-edit', 'edit-bufferMinutes'),
    save: 'edit-save',
    answer: 'edit-conflict',
    button: 'edit-reload',
  },
  {
    name: 'профіль Незалежного майстра',
    path: '/independent-masters/m1/profile',
    routes: {
      ...SALON_CARD,
      'GET /admin/masters/m1': apiOk(MASTER),
      'PATCH /admin/masters/m1': EDIT_CONFLICT,
    },
    type: typeInto('profile-edit', 'edit-bufferMinutes'),
    save: 'edit-save',
    answer: 'edit-conflict',
    button: 'edit-reload',
  },
  {
    name: 'Майстер салону',
    path: '/salons/s1/masters/m2/profile',
    routes: { ...MASTER_CARD, 'PATCH /admin/salons/s1/masters/m2': EDIT_CONFLICT },
    type: typeInto('master-edit', 'edit-commissionPercent'),
    save: 'edit-save',
    answer: 'edit-conflict',
    button: 'edit-reload',
  },
  {
    name: 'послуга Каталогу',
    path: '/salons/s1/services',
    routes: {
      ...SALON_CARD,
      'GET /admin/salons/s1/services/svc1': apiOk(SERVICE),
      'PATCH /admin/salons/s1/services/svc1': EDIT_CONFLICT,
    },
    type: typeInto('service-edit', 'service-price'),
    save: 'service-save',
    answer: 'edit-conflict',
    button: 'edit-reload',
  },
  {
    name: 'Копія майстра',
    path: '/salons/s1/masters/m2/services',
    routes: { ...MASTER_CARD, 'PATCH /admin/salons/s1/masters/m2/services/svc1': EDIT_CONFLICT },
    type: typeInto('copy-edit', 'copy-price'),
    save: 'copy-save',
    answer: 'edit-conflict',
    button: 'edit-reload',
  },
];

/** How many pixels are left between it and the lower edge of the window. */
const spaceUnder = async (page: Page, element: Locator): Promise<number> => {
  const { y, height } = (await element.boundingBox())!;
  return page.viewportSize()!.height - y - height;
};

/** Unlike Playwright's own click, it leaves the page where it is; the button has the focus. */
const pressByKeyboard = async (page: Page, save: Locator): Promise<void> => {
  await expect(save).toBeEnabled();
  await save.evaluate((button: HTMLElement) => button.focus({ preventScroll: true }));
  await page.keyboard.press('Enter');
};

/** Presses it at the lower edge of the window, which leaves its answer no place. */
const pressAtEdge = async (page: Page, save: Locator): Promise<void> => {
  await expect(async () => {
    await save.evaluate((button) => button.scrollIntoView({ block: 'end' }));
    const below = await spaceUnder(page, save);
    expect(Math.abs(below), 'the page is high enough to have the button there').toBeLessThan(2);
  }).toPass();
  await pressByKeyboard(page, save);
};

/** The whole box of an answer. What is drawn in it slides in from above, and is higher at first. */
const boxOf = (page: Page, { answer }: AnswerCase): Locator =>
  page.getByTestId(answer).first().locator('xpath=ancestor-or-self::p-message');

/** All of the answer can be read and pressed, and the person has scrolled nothing for it. */
const expectWhole = async (page: Page, form: AnswerCase): Promise<void> => {
  const { button } = form;
  await expect(boxOf(page, form)).toBeInViewport({ ratio: 1 });
  if (button) {
    await expect(page.getByTestId(button)).toBeInViewport({ ratio: 1 });
  }
};

test.describe('pressed at the edge of the window', () => {
  // Low, so that the shortest of the forms reaches the edge as well.
  test.use({ viewport: { width: 1440, height: 500 } });

  for (const form of ANSWERS) {
    test(`${form.name}: the whole answer is on the screen`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, form.routes);
      await signIn(page, ADMIN, form.path);
      await form.type(page);

      await pressAtEdge(page, page.getByTestId(form.save));

      await expectWhole(page, form);
    });
  }
});

// The size the fault was reported at, with the forms it was seen on.
test.describe('at 1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const form of ANSWERS.filter(({ save }) => /^(hours|time-off)-save$/.test(save))) {
    test(`${form.name}: the whole answer is on the screen`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, form.routes);
      await signIn(page, ADMIN, form.path);
      await form.type(page);

      const save = page.getByTestId(form.save);
      // As low as the page goes: that of a Салон may be too short to have it at the edge.
      await save.evaluate((button) => button.scrollIntoView({ block: 'end' }));
      await pressByKeyboard(page, save);

      await expectWhole(page, form);
    });
  }
});

test.describe('where the window is what scrolls', () => {
  test.use({ viewport: { width: 390, height: 700 } });

  test('the whole answer is on the screen as well, with some space under it', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, QUESTION.routes);
    await signIn(page, ADMIN, QUESTION.path);
    await QUESTION.type(page);

    await pressAtEdge(page, page.getByTestId(QUESTION.save));

    await expectWhole(page, QUESTION);
    // Not flush with the edge.
    expect(await spaceUnder(page, boxOf(page, QUESTION))).toBeGreaterThan(7);
  });
});

test.describe('the page moves for nothing else', () => {
  test.use({ viewport: { width: 1440, height: 500 } });

  test('not for an answer that is on the screen already, and the focus is on «Зберегти» again', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, WEEK_OF_MASTER.routes);
    await signIn(page, ADMIN, WEEK_OF_MASTER.path);
    await WEEK_OF_MASTER.type(page);
    const save = page.getByTestId(WEEK_OF_MASTER.save);
    await save.evaluate((button) => button.scrollIntoView({ block: 'center' }));
    const before = await scrollOf(page);

    await pressByKeyboard(page, save);

    await expectWhole(page, WEEK_OF_MASTER);
    await expect(save).toBeFocused();
    expect(await scrollOf(page)).toBe(before);
  });

  test('once for each answer, and not for its words in another language', async ({
    page,
    mockBackend,
  }) => {
    const again = holdResponse(HAS_APPOINTMENTS);
    let saves = 0;
    await mockBackend(ADMIN, {
      ...QUESTION.routes,
      [SALON_WEEK]: () => (saves++ === 0 ? HAS_APPOINTMENTS : again.respond()),
    });
    await signIn(page, ADMIN, QUESTION.path);
    await QUESTION.type(page);
    const save = page.getByTestId(QUESTION.save);
    await pressAtEdge(page, save);
    await expectWhole(page, QUESTION);

    await scrollPageTo(page, 0);
    await switchLanguage(page, 'Română');
    await expect(page.getByTestId(QUESTION.answer)).toContainText('în afara orelor de lucru');
    expect(await scrollOf(page)).toBe(0);

    await pressAtEdge(page, save);
    await again.requested;
    await expect(page.getByTestId(QUESTION.answer)).toHaveCount(0);
    await again.release();
    await expectWhole(page, QUESTION);
  });

  test('not behind the dialog that was opened before the answer came', async ({
    page,
    mockBackend,
  }) => {
    const refusal = holdResponse(EDIT_CONFLICT);
    await mockBackend(ADMIN, {
      ...SALON_CARD,
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      [SALON_PROFILE]: refusal.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await typeInto('profile-edit', 'edit-bufferMinutes')(page);
    await pressByKeyboard(page, page.getByTestId('edit-save'));
    await refusal.requested;
    await scrollPageTo(page, 0);
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-input')).toBeFocused();

    await refusal.release();

    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    expect(await scrollOf(page)).toBe(0);
  });
});
