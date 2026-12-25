import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
  NO_ANSWER,
} from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  expect,
  goBackTo,
  LANGUAGES,
  NO_DETAILED_STATS,
  signIn,
  submitPassword,
  submitTotp,
  test,
} from './fixtures/app.fixture';
import { VALID_TOTP } from './fixtures/cognito-mock';
import { fillDay } from './fixtures/date-field';
import { fillNewService } from './fixtures/new-service';
import { holdRenewal } from './fixtures/stored-session';

/**
 * A save goes on to its end when its form is left before the answer, for another page or for another
 * tab of the card: one toast tells the outcome wherever the administrator is by then, with the name
 * of the profile. A refusal that the form would have worded itself is told too, as «Зміни не
 * збережено.» and the reason. The same holds for what a tab changes at once, without a form.
 *
 * What each form sends, and how it words a refusal while it is open, is in its own suite; an action
 * confirmed with a reason is in reason-action.spec.ts.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const NO_ENTRIES = apiOk({ items: [], nextCursor: null });
const SEEN = '2026-05-02T11:30:00.000Z';
const FRESH = '2026-09-21T09:00:00.000Z';
const SERVER_ERROR = apiError(500, 'INTERNAL_SERVER_ERROR');
const CONFLICT = apiError(409, 'EDIT_CONFLICT');

const ACCOUNT = {
  description: 'Hair and nails',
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
  updatedAt: SEEN,
};

const salon = (overrides: Record<string, unknown> = {}) => ({
  ...ACCOUNT,
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  ...overrides,
});

const master = (overrides: Record<string, unknown> = {}) => ({
  ...ACCOUNT,
  masterId: 'm1',
  name: 'Vlad Popa',
  specialization: 'barber',
  salon: null,
  ...overrides,
});

const salonMaster = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm2',
  isOwner: false,
  masterName: 'Ion Ceban',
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
  ...overrides,
});

const service = (overrides: Record<string, unknown> = {}) => ({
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
  createdAt: SEEN,
  updatedAt: SEEN,
  ...overrides,
});

const copy = (overrides: Record<string, unknown> = {}) => ({
  ...service({ price: 700, durationMinutes: 45 }),
  catalog: { durationMinutes: 30, price: 500, isActive: true },
  ...overrides,
});

const WEEK = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) =>
  dayOfWeek === 0
    ? { dayOfWeek, isOpen: false, slots: [] }
    : { dayOfWeek, isOpen: true, slots: [{ start: '09:00', end: '18:00' }] },
);
const ABSENCE = {
  groupId: 'g1',
  type: 'DAY_OFF',
  fromDate: '2026-12-21',
  toDate: '2026-12-22',
  slots: [],
  createdAt: SEEN,
};
const SCHEDULE = apiOk({
  weeklyHours: WEEK,
  schedulePattern: null,
  timeOff: [ABSENCE],
  appointments: [],
  todayDate: '2026-12-10',
  timezone: 'Europe/Chisinau',
});

const SALON_CARD: MockRoutes = { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) };
const SALON_MASTER_CARD: MockRoutes = {
  ...SALON_CARD,
  'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
};
const CATALOG: MockRoutes = {
  ...SALON_CARD,
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut', 'beard_and_mustache'],
    specializations: ['barber'],
    serviceCurrencies: ['MDL'],
  }),
  'GET /admin/salons/s1/services': apiOk({ items: [service()], bookingCounts: {} }),
};
const MASTER_SCHEDULE: MockRoutes = {
  ...SALON_MASTER_CARD,
  'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
  'GET /admin/salons/s1/masters/m2/schedule': SCHEDULE,
};

const typeAndSave = async (
  page: Page,
  open: string,
  field: string,
  value: string,
  save: string,
) => {
  await page.getByTestId(open).click();
  await page.getByTestId(field).fill(value);
  await page.getByTestId(save).click();
};
const saveMonday = async (page: Page): Promise<void> => {
  await page.getByTestId('hours-edit').click();
  await page.getByTestId('hours-edit-day').first().getByTestId('hours-end').fill('20:00');
  await page.getByTestId('hours-save').click();
};
const saveRotation = async (page: Page): Promise<void> => {
  await page.getByTestId('rotation-edit').click();
  await page.getByTestId('rotation-save').click();
};
const fileAbsence = async (page: Page): Promise<void> => {
  await page.getByTestId('time-off-add').click();
  await fillDay(page.getByTestId('time-off-from'), '2026-12-14');
  await fillDay(page.getByTestId('time-off-to'), '2026-12-15');
  await page.getByTestId('time-off-save').click();
};

type Language = (typeof LANGUAGES)[number]['code'];

type SaveCase = {
  name: string;
  path: string;
  routes: MockRoutes;
  /** The route of the save. */
  save: string;
  press: (page: Page) => Promise<void>;
  /** The profile of the card the form is on. */
  named: string;
  saved: MockResponse;
  refused: MockResponse;
  /** The sentence of the form for a save, and the reason of the refusal. */
  told: Record<Language, { saved: string; reason: string }>;
};

const CHANGES_SAVED = {
  uk: 'Зміни збережено.',
  ru: 'Изменения сохранены.',
  ro: 'Modificările au fost salvate.',
};
const NOT_SAVED = {
  uk: 'Зміни не збережено.',
  ru: 'Изменения не сохранены.',
  ro: 'Modificările nu au fost salvate.',
};
const CHANGED_MEANWHILE = {
  uk: 'Дані тим часом змінив хтось інший.',
  ru: 'Данные тем временем изменил кто-то другой.',
  ro: 'Între timp, datele au fost modificate de altcineva.',
};
const told = (saved: Record<Language, string>, reason: Record<Language, string>) => ({
  uk: { saved: saved.uk, reason: reason.uk },
  ru: { saved: saved.ru, reason: reason.ru },
  ro: { saved: saved.ro, reason: reason.ro },
});

const SAVES: SaveCase[] = [
  {
    name: 'профіль Салону',
    path: '/salons/s1/profile',
    routes: SALON_CARD,
    save: 'PATCH /admin/salons/s1/profile',
    press: (page) => typeAndSave(page, 'profile-edit', 'edit-description', 'Nails', 'edit-save'),
    named: 'Beauty Lab',
    saved: apiOk(salon({ description: 'Nails', updatedAt: FRESH })),
    refused: CONFLICT,
    told: told(CHANGES_SAVED, CHANGED_MEANWHILE),
  },
  {
    name: 'профіль Незалежного майстра',
    path: '/independent-masters/m1/profile',
    routes: { 'GET /admin/me': ME, 'GET /admin/masters/m1': apiOk(master()) },
    save: 'PATCH /admin/masters/m1',
    press: (page) => typeAndSave(page, 'profile-edit', 'edit-description', 'Barber', 'edit-save'),
    named: 'Vlad Popa',
    saved: apiOk(master({ description: 'Barber', updatedAt: FRESH })),
    refused: CONFLICT,
    told: told(CHANGES_SAVED, CHANGED_MEANWHILE),
  },
  {
    name: 'Майстер салону',
    path: '/salons/s1/masters/m2/profile',
    routes: SALON_MASTER_CARD,
    save: 'PATCH /admin/salons/s1/masters/m2',
    press: (page) => typeAndSave(page, 'master-edit', 'edit-commissionPercent', '50', 'edit-save'),
    named: 'Ion Ceban',
    saved: apiOk(
      salonMaster({
        commissionProposal: {
          proposalId: 'p1',
          percent: 50,
          proposedBy: 'salon',
          viaAdmin: true,
          proposedAt: FRESH,
        },
        updatedAt: FRESH,
      }),
    ),
    refused: CONFLICT,
    told: told(
      {
        uk: 'Комісію 50% запропоновано Майстру. Доки він не погодиться, діє 40%.',
        ru: 'Комиссия 50 % предложена Мастеру. Пока он не согласится, действует 40 %.',
        ro: 'Comisionul de 50 % a fost propus Maestrului. Până la acordul lui se aplică 40 %.',
      },
      CHANGED_MEANWHILE,
    ),
  },
  {
    name: 'позиція Каталогу послуг',
    path: '/salons/s1/services',
    routes: CATALOG,
    save: 'PATCH /admin/salons/s1/services/svc1',
    press: (page) => typeAndSave(page, 'service-edit', 'service-price', '600', 'service-save'),
    named: 'Beauty Lab',
    saved: apiOk(service({ price: 600, updatedAt: FRESH })),
    refused: CONFLICT,
    told: told(CHANGES_SAVED, CHANGED_MEANWHILE),
  },
  {
    name: 'Копія майстра',
    path: '/salons/s1/masters/m2/services',
    routes: {
      ...SALON_MASTER_CARD,
      'GET /admin/salons/s1/services': CATALOG['GET /admin/salons/s1/services'],
      'GET /admin/salons/s1/masters/m2/services': apiOk({ items: [copy()] }),
    },
    save: 'PATCH /admin/salons/s1/masters/m2/services/svc1',
    press: (page) => typeAndSave(page, 'copy-edit', 'copy-price', '800', 'copy-save'),
    named: 'Ion Ceban',
    saved: apiOk(copy({ price: 800, updatedAt: FRESH })),
    refused: apiError(404, 'NOT_FOUND'),
    told: told(CHANGES_SAVED, {
      uk: 'Копію послуги «Haircut» уже прибрано.',
      ru: 'Копия услуги «Haircut» уже убрана.',
      ro: 'Copia serviciului „Haircut” a fost deja eliminată.',
    }),
  },
  {
    name: 'Години роботи Салону',
    path: '/salons/s1/hours',
    routes: { ...SALON_CARD, 'GET /admin/salons/s1/hours': apiOk({ days: WEEK }) },
    save: 'PUT /admin/salons/s1/hours',
    press: saveMonday,
    named: 'Beauty Lab',
    saved: apiOk({ days: WEEK }),
    // The first of the two sentences says enough.
    refused: apiError(409, 'ROSTER_HOURS_OUTSIDE_SALON_HOURS', 'Outside', {
      masters: [
        { masterId: 'm2', masterName: 'Ion Ceban', dayOfWeek: 1 },
        { masterId: 'm3', masterName: 'Olga Rusu', dayOfWeek: 2 },
      ],
    }),
    told: told(
      {
        uk: 'Години роботи збережено.',
        ru: 'Часы работы сохранены.',
        ro: 'Programul de lucru a fost salvat.',
      },
      {
        uk: 'Робочий графік Майстра Ion Ceban виходить за нові Години роботи (понеділок). Спершу змініть його графік.',
        ru: 'Рабочий график Мастера Ion Ceban выходит за новые Часы работы (понедельник). Сначала измените его график.',
        ro: 'Programul Maestrului Ion Ceban iese din noul Program de lucru (luni). Modificați mai întâi programul lui.',
      },
    ),
  },
  {
    name: 'тижневі години Майстра салону',
    path: '/salons/s1/masters/m2/schedule',
    routes: MASTER_SCHEDULE,
    save: 'PUT /admin/salons/s1/masters/m2/hours',
    press: saveMonday,
    named: 'Ion Ceban',
    saved: apiOk({ days: WEEK }),
    refused: apiError(400, 'MASTER_HOURS_OUTSIDE_SALON_HOURS', 'Outside', {
      dayOfWeek: 1,
      outsideSlot: { start: '09:00', end: '20:00' },
      salonSlots: [{ start: '09:00', end: '18:00' }],
    }),
    told: told(
      {
        uk: 'Тижневі години збережено.',
        ru: 'Недельные часы сохранены.',
        ro: 'Orele săptămânale au fost salvate.',
      },
      {
        uk: 'Понеділок: 09:00 – 20:00 виходить за Години роботи Салону (09:00 – 18:00).',
        ru: 'Понедельник: 09:00 – 20:00 выходит за Часы работы Салона (09:00 – 18:00).',
        ro: 'Luni: 09:00 – 20:00 iese din Programul de lucru al Salonului (09:00 – 18:00).',
      },
    ),
  },
  {
    name: 'Ротація',
    path: '/salons/s1/masters/m2/schedule',
    routes: MASTER_SCHEDULE,
    save: 'PUT /admin/salons/s1/masters/m2/schedule-pattern',
    press: saveRotation,
    named: 'Ion Ceban',
    saved: apiOk({
      schedulePattern: { anchorDate: '2026-12-10', cycleLength: 4, workingOffsets: [0, 1] },
    }),
    refused: apiError(409, 'SCHEDULE_CHANGE_HAS_APPOINTMENTS', 'Booked', {
      dates: ['2026-12-17'],
      appointmentCount: 1,
      appointments: [],
    }),
    told: told(
      { uk: 'Ротацію збережено.', ru: 'Ротация сохранена.', ro: 'Rotația a fost salvată.' },
      {
        uk: 'Після зміни заброньовані Записи опиняться поза робочим часом.',
        ru: 'После изменения забронированные Записи окажутся вне рабочего времени.',
        ro: 'După modificare, Programările rezervate ar ajunge în afara orelor de lucru.',
      },
    ),
  },
  {
    name: 'Відсутність',
    path: '/salons/s1/masters/m2/schedule',
    routes: MASTER_SCHEDULE,
    save: 'POST /admin/salons/s1/masters/m2/time-off',
    press: fileAbsence,
    named: 'Ion Ceban',
    saved: apiOk({ ...ABSENCE, groupId: 'g9' }),
    refused: apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked', {
      dates: ['2026-12-14'],
      appointmentCount: 1,
      appointments: [],
    }),
    told: told(
      { uk: 'Відсутність створено.', ru: 'Отсутствие создано.', ro: 'Absența a fost creată.' },
      {
        uk: 'У цьому періоді вже є активні Записи.',
        ru: 'В этом периоде уже есть активные Записи.',
        ro: 'În această perioadă există deja Programări active.',
      },
    ),
  },
];
const saveOf = (name: string): SaveCase => SAVES.find((save) => save.name === name)!;

const toasts = (page: Page) => page.locator('.p-toast-message');
const tab = (page: Page, path: string) =>
  page.locator(`a[data-testid="card-tab"][href$="/${path}"]`);

/** To another section, by the menu. */
const leaveByMenu = async (page: Page): Promise<void> => {
  await page.getByTestId('sidebar').locator('a[href="/audit-log"]').click();
  await expect(page.getByTestId('audit-empty')).toBeVisible();
};
/** To another tab of the same card. */
const leaveTheTab = async (page: Page): Promise<void> => {
  await tab(page, 'history').click();
  await expect(page.getByTestId('history-empty')).toBeVisible();
};

test.describe('a save whose form is left before its answer', () => {
  const ways = [
    ...LANGUAGES.map(({ code, name }) => ({
      way: `by the menu, in ${name}`,
      code,
      leave: leaveByMenu,
    })),
    { way: 'for another tab of the card', code: 'uk' as const, leave: leaveTheTab },
  ];
  for (const save of SAVES) {
    for (const { way, code, leave } of ways) {
      for (const [ends, answer, words] of [
        ['done', save.saved, `${save.told[code].saved} ${save.named}`],
        ['refused', save.refused, `${NOT_SAVED[code]} ${save.named} ${save.told[code].reason}`],
      ] as const) {
        test(`${save.name}, ${way}: ${ends}, it is told once, with the name`, async ({
          page,
          mockBackend,
        }) => {
          await page.addInitScript(
            (language) => localStorage.setItem('bookme.admin.language', language),
            code,
          );
          const held = holdResponse(answer);
          const mock = await mockBackend(ADMIN, {
            ...save.routes,
            [save.save]: held.respond,
            'GET /admin/audit': NO_ENTRIES,
          });
          await signIn(page, ADMIN, save.path);
          await save.press(page);
          await held.requested;

          // Nothing is asked: what was typed is on its way already.
          await leave(page);
          expect(await toasts(page).count()).toBe(0);
          await held.release();

          await expect(toasts(page)).toHaveText([words]);
          expect(mock.bodies[save.save]).toHaveLength(1);
        });
      }
    }
  }

  for (const { name, refused, reason } of [
    {
      name: 'профіль Салону',
      refused: SERVER_ERROR,
      reason: 'Помилка на сервері. Спробуйте пізніше.',
    },
    {
      name: 'Години роботи Салону',
      refused: SERVER_ERROR,
      reason: 'Помилка на сервері. Спробуйте пізніше.',
    },
    {
      name: 'Відсутність',
      refused: NO_ANSWER,
      reason:
        'Відповідь не надійшла. Можливо, зміну вже збережено: перевірте, перш ніж повторювати.',
    },
  ]) {
    test(`${name}: a refusal the form never words is told as everywhere, with the name: ${reason}`, async ({
      page,
      mockBackend,
    }) => {
      const save = saveOf(name);
      const held = holdResponse(refused);
      await mockBackend(ADMIN, {
        ...save.routes,
        [save.save]: held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, save.path);
      await save.press(page);
      await held.requested;
      await leaveByMenu(page);
      await held.release();

      await expect(toasts(page)).toHaveText([`Помилка ${save.named} ${reason}`]);
    });
  }

  for (const { name, what, refused, reason } of [
    {
      name: 'Години роботи Салону',
      what: 'a rule of the week',
      refused: apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
        body: { 'salonHours.1.slots.0.end': ['slot must cover at least one hour'] },
      }),
      reason: 'Понеділок: вікно має тривати щонайменше 60 хвилин.',
    },
    {
      name: 'Години роботи Салону',
      what: 'a week changed meanwhile',
      refused: CONFLICT,
      reason: CHANGED_MEANWHILE.uk,
    },
    {
      name: 'Ротація',
      what: 'a Ротація changed meanwhile',
      refused: CONFLICT,
      reason: CHANGED_MEANWHILE.uk,
    },
    {
      name: 'Відсутність',
      what: 'an older Відсутність',
      refused: apiError(409, 'TIME_OFF_OVERLAPS', 'Held', {
        dates: ['2026-12-14'],
        timeOff: [ABSENCE],
      }),
      reason: 'На ці дні вже подано іншу Відсутність.',
    },
    {
      name: 'Відсутність',
      what: 'an end too far ahead',
      refused: apiError(400, 'BOOKING_DATE_TOO_FAR', 'Too far', { maxDate: '2026-12-14' }),
      reason: 'Період має закінчитися до 14 груд. 2026 р. включно.',
    },
  ]) {
    test(`${name}: refused for ${what}, the reason is told`, async ({ page, mockBackend }) => {
      const save = saveOf(name);
      const held = holdResponse(refused);
      await mockBackend(ADMIN, {
        ...save.routes,
        [save.save]: held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, save.path);
      await save.press(page);
      await held.requested;
      await leaveByMenu(page);
      await held.release();

      await expect(toasts(page)).toHaveText([`${NOT_SAVED.uk} ${save.named} ${reason}`]);
    });
  }

  for (const [ends, answer, words] of [
    [
      'is there',
      apiOk(
        service({
          name: 'Beard trim',
          category: 'beard_and_mustache',
          durationMinutes: 20,
          price: 250,
        }),
      ),
      'Зміни збережено. Beauty Lab',
    ],
    [
      'may be there',
      NO_ANSWER,
      'Помилка Beauty Lab Відповідь не надійшла. Можливо, зміну вже збережено: перевірте, перш ніж повторювати.',
    ],
  ] as const) {
    test(`a new послуга ${ends}: only the toast tells it`, async ({ page, mockBackend }) => {
      const held = holdResponse(answer);
      const mock = await mockBackend(ADMIN, {
        ...CATALOG,
        'POST /admin/salons/s1/services': held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, '/salons/s1/services');
      await fillNewService(page);
      await page.getByTestId('service-save').click();
      await held.requested;
      await leaveByMenu(page);
      await held.release();

      await expect(toasts(page)).toHaveText([words]);
      expect(mock.bodies['POST /admin/salons/s1/services']).toHaveLength(1);
    });
  }

  test('the card still takes the saved profile in when only its tab was left', async ({
    page,
    mockBackend,
  }) => {
    const held = holdResponse(
      apiOk(salon({ name: 'Hair Lab', description: 'Nails', updatedAt: FRESH })),
    );
    await mockBackend(ADMIN, {
      ...SALON_CARD,
      'PATCH /admin/salons/s1/profile': held.respond,
      'GET /admin/audit': NO_ENTRIES,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await saveOf('профіль Салону').press(page);
    await held.requested;
    await leaveTheTab(page);
    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
    await held.release();

    await expect(page.getByTestId('card-title')).toHaveText('Hair Lab');
    // The name of the moment he pressed «Зберегти».
    await expect(toasts(page)).toHaveText(['Зміни збережено. Beauty Lab']);
    await tab(page, 'profile').click();
    await expect(page.getByTestId('field-description')).toHaveText('Nails');
  });

  test('Години роботи of one Салон leave the next one’s form alone', async ({
    page,
    mockBackend,
  }) => {
    const held = holdResponse(saveOf('Години роботи Салону').saved);
    const noon = WEEK.map((day) => ({
      ...day,
      slots: day.isOpen ? [{ start: '12:00', end: '15:00' }] : [],
    }));
    await mockBackend(ADMIN, {
      ...saveOf('Години роботи Салону').routes,
      'PUT /admin/salons/s1/hours': held.respond,
      'GET /admin/salons/s2': apiOk(salon({ salonId: 's2', name: 'Nail Studio' })),
      'GET /admin/salons/s2/hours': apiOk({ days: noon }),
    });
    await signIn(page, ADMIN, '/salons/s1/hours');
    await saveMonday(page);
    await held.requested;

    await goBackTo(page, '/salons/s2/hours');
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
    await expect(page.getByTestId('hours-form')).toHaveCount(0);
    await page.getByTestId('hours-edit').click();
    const monday = page.getByTestId('hours-edit-day').first().getByTestId('hours-end');
    await monday.fill('16:00');
    await held.release();

    await expect(toasts(page)).toHaveText(['Години роботи збережено. Beauty Lab']);
    await expect(monday).toHaveValue('16:00');
    await expect(page.getByTestId('hours-save')).toBeEnabled();
    await page.getByTestId('hours-cancel').click();
    await expect(page.getByTestId('hours-day').first()).toContainText('12:00 – 15:00');
  });
});

test.describe('a change made at once, its tab left before the answer', () => {
  const WAITING = salonMaster({
    commissionProposal: {
      proposalId: 'p1',
      percent: 50,
      proposedBy: 'salon',
      viaAdmin: true,
      proposedAt: SEEN,
    },
    updatedAt: SEEN,
  });
  const inactive = {
    ...CATALOG,
    'GET /admin/salons/s1/services': apiOk({ items: [service({ isActive: false })] }),
  };
  const removeAbsence = async (page: Page): Promise<void> => {
    await page.getByTestId('time-off-remove').click();
    await page.getByTestId('time-off-remove-confirm').click();
  };
  const CHANGES: {
    name: string;
    path: string;
    routes: MockRoutes;
    change: string;
    press: (page: Page) => Promise<void>;
    answers: [string, MockResponse, string][];
  }[] = [
    {
      name: '«Деактивувати»',
      path: '/salons/s1/services',
      routes: CATALOG,
      change: 'DELETE /admin/salons/s1/services/svc1',
      press: (page) => page.getByTestId('service-deactivate').click(),
      answers: [
        ['done', apiOk(service({ isActive: false })), 'Послугу деактивовано. Beauty Lab'],
        ['refused', SERVER_ERROR, 'Помилка Beauty Lab Помилка на сервері. Спробуйте пізніше.'],
      ],
    },
    {
      name: '«Активувати»',
      path: '/salons/s1/services',
      // No route for a read of `svc1`: asked for, it would fail the test as unmatched.
      routes: inactive,
      change: 'PATCH /admin/salons/s1/services/svc1',
      press: (page) => page.getByTestId('service-activate').click(),
      answers: [
        ['done', apiOk(service()), 'Послугу активовано. Beauty Lab'],
        [
          'refused for a change made meanwhile',
          CONFLICT,
          `${NOT_SAVED.uk} Beauty Lab ${CHANGED_MEANWHILE.uk}`,
        ],
      ],
    },
    {
      name: 'видалення Відсутності',
      path: '/salons/s1/masters/m2/schedule',
      routes: MASTER_SCHEDULE,
      change: 'DELETE /admin/salons/s1/masters/m2/time-off/g1',
      press: removeAbsence,
      answers: [
        ['done', apiOk({ removed: true }), 'Відсутність видалено. Ion Ceban'],
        ['refused', apiError(404, 'NOT_FOUND'), 'Помилка Ion Ceban Не знайдено.'],
      ],
    },
    {
      name: 'прибирання Копії',
      path: '/salons/s1/masters/m2/services',
      routes: saveOf('Копія майстра').routes,
      change: 'DELETE /admin/salons/s1/masters/m2/services/svc1',
      press: async (page) => {
        await page.getByTestId('copy-remove').click();
        await page.getByTestId('reason-confirm').click();
      },
      answers: [['done', apiOk({ removed: true, serviceId: 'svc1' }), 'Копію прибрано. Ion Ceban']],
    },
  ];
  for (const { name, path, routes, change, press, answers } of CHANGES) {
    for (const [ends, answer, words] of answers) {
      for (const [where, leave] of [
        ['on another page', leaveByMenu],
        // «Назад»: the dialog of a removal covers the tabs while it is on its way.
        [
          'on another tab',
          async (page: Page) => {
            await goBackTo(page, path.replace(/[^/]+$/, 'history'));
            await expect(page.getByTestId('history-empty')).toBeVisible();
          },
        ],
      ] as const) {
        if (where === 'on another page' && name === 'прибирання Копії') {
          // In reason-action.spec.ts, with the other dialogs.
          continue;
        }
        test(`${name}: ${ends}, it is told ${where}, with the name`, async ({
          page,
          mockBackend,
        }) => {
          const held = holdResponse(answer);
          const mock = await mockBackend(ADMIN, {
            ...routes,
            [change]: held.respond,
            'GET /admin/audit': NO_ENTRIES,
          });
          await signIn(page, ADMIN, path);
          await press(page);
          await held.requested;
          await leave(page);
          await held.release();

          await expect(toasts(page)).toHaveText([words]);
          expect(mock.bodies[change]).toHaveLength(1);
        });
      }
    }
  }

  for (const [ends, answer, words] of [
    [
      'lands',
      apiOk(service({ isActive: false, updatedAt: FRESH })),
      `${NOT_SAVED.uk} Beauty Lab ${CHANGED_MEANWHILE.uk}`,
    ],
    ['fails', SERVER_ERROR, 'Помилка Beauty Lab Помилка на сервері. Спробуйте пізніше.'],
  ] as const) {
    test(`«Активувати» refused, left while its row is read anew: the read ${ends}, one toast says so, with the name`, async ({
      page,
      mockBackend,
    }) => {
      const fresh = holdResponse(answer);
      await mockBackend(ADMIN, {
        ...inactive,
        'PATCH /admin/salons/s1/services/svc1': CONFLICT,
        'GET /admin/salons/s1/services/svc1': fresh.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, '/salons/s1/services');
      await page.getByTestId('service-activate').click();
      await fresh.requested;
      await leaveByMenu(page);
      await fresh.release();

      await expect(toasts(page)).toHaveText([words]);
    });
  }

  const NOT_WITHDRAWN =
    'Не вдалося відкликати: на пропозицію вже відповіли, її відкликали чи замінили або змінились дані Майстра.';
  for (const [ends, answer, words] of [
    [
      'done',
      apiOk(salonMaster({ commissionProposal: null, updatedAt: FRESH })),
      ['Пропозицію відкликано. Діє 40%.'],
    ],
    ['refused for a change made meanwhile', CONFLICT, ['Помилка', NOT_WITHDRAWN]],
    [
      'refused for an answer of the Майстер',
      apiError(409, 'COMMISSION_PROPOSAL_CHANGED', 'Gone', { reason: 'GONE' }),
      ['Помилка', NOT_WITHDRAWN],
    ],
  ] as const) {
    // It is an action of the card, as a Блокування is: on another tab the card still says whose.
    for (const [where, leave, name] of [
      ['on another page', leaveByMenu, 'Ion Ceban'],
      ['on another tab', leaveTheTab, null],
    ] as const) {
      test(`відкликання Комісії: ${ends}, it is told ${where}`, async ({ page, mockBackend }) => {
        const held = holdResponse(answer);
        await mockBackend(ADMIN, {
          ...SALON_MASTER_CARD,
          'GET /admin/salons/s1/masters/m2': apiOk(WAITING),
          'PATCH /admin/salons/s1/masters/m2': held.respond,
          'GET /admin/audit': NO_ENTRIES,
        });
        await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
        await page.getByTestId('commission-withdraw').click();
        await held.requested;
        await leave(page);
        await held.release();

        const [title, reason] = words;
        await expect(toasts(page)).toHaveText([
          [title, name, reason].filter((line) => !!line).join(' '),
        ]);
      });
    }
  }
});

test.describe('a save ends with the session', () => {
  const DASHBOARD: MockRoutes = {
    'GET /admin/stats/basic': EMPTY_STATS,
    'GET /admin/stats/detailed': NO_DETAILED_STATS,
    'GET /admin/audit': NO_ENTRIES,
  };

  const signOut = async (page: Page): Promise<void> => {
    await page.getByTestId('sign-out').click();
    await expect(page.getByTestId('login-email')).toBeVisible();
  };
  /** Signs in on the form that is open, and reads a page after whatever was let go before it. */
  const signInAgain = async (page: Page): Promise<void> => {
    await submitPassword(page, ADMIN.email);
    await expect(page.getByTestId('login-totp')).toBeVisible();
    expect(await toasts(page).count(), 'nothing on the form').toBe(0);
    await submitTotp(page, VALID_TOTP);
    await expect(page.getByTestId('tile-salons-total')).toBeVisible();
    await leaveByMenu(page);
    expect(await toasts(page).count()).toBe(0);
  };

  for (const name of ['профіль Салону', 'Години роботи Салону']) {
    const save = saveOf(name);
    for (const [ends, answer] of [
      ['done', save.saved],
      ['refused', save.refused],
      ['refused for its token', apiError(401, 'UNAUTHORIZED')],
    ] as const) {
      test(`${name}: ${ends} after «Вийти», it is not told`, async ({ page, mockBackend }) => {
        const held = holdResponse(answer);
        const mock = await mockBackend(ADMIN, {
          ...save.routes,
          ...DASHBOARD,
          [save.save]: held.respond,
        });
        await signIn(page, ADMIN, save.path);
        await save.press(page);
        await held.requested;
        await signOut(page);
        await held.release();

        await signInAgain(page);
        expect(mock.bodies[save.save], 'nor sent again').toHaveLength(1);
      });
    }

    test(`${name}: one that waits for its token is sent after the page is left`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...save.routes,
        [save.save]: save.saved,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, save.path);
      await expect(page.getByTestId(/-edit$/).first()).toBeVisible();
      const renewal = await holdRenewal(page);
      await save.press(page);
      await renewal.asked();
      await page.getByTestId('sidebar').locator('a[href="/audit-log"]').click();
      await expect(page).toHaveURL(/\/audit-log$/);
      expect(mock.bodies[save.save]).toBeUndefined();
      renewal.letGo();

      await expect(toasts(page)).toHaveText([`${save.told.uk.saved} Beauty Lab`]);
      expect(mock.bodies[save.save]).toHaveLength(1);
    });

    test(`${name}: one that waits for its token is not sent after «Вийти»`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...save.routes,
        ...DASHBOARD,
        [save.save]: save.saved,
      });
      await signIn(page, ADMIN, save.path);
      await expect(page.getByTestId(/-edit$/).first()).toBeVisible();
      const renewal = await holdRenewal(page);
      await save.press(page);
      await renewal.asked();

      await signOut(page);
      renewal.letGo();
      await signInAgain(page);

      expect(mock.bodies[save.save]).toBeUndefined();
    });
  }
});
