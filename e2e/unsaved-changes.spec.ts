import type { Locator, Page } from '@playwright/test';
import { apiError, apiOk, holdResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { expectKeyboardKept } from './fixtures/dialog-keyboard';
import { forgetTokens, storedSession } from './fixtures/stored-session';
import { leaveUnsaved, stayUnsaved, unsavedQuestion } from './fixtures/unsaved';

/**
 * Leaving a card with something typed and not saved asks first, whatever the way out. What is typed
 * is what differs from the values the form opened on: a clean form, a value put back and the reason
 * for the Журнал alone are left without a question, and so is a form that is saved or cancelled.
 *
 * Where a spec has to show that nothing was asked, it waits for the page the way out leads to: with
 * a question open that page would not come.
 */

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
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
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 4.8,
  reviewCount: 12,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '#aa3366',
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

/** Another Салон of the same Власник: their profiles link to each other. */
const NAIL_STUDIO = { salonId: 's2', name: 'Nail Studio' };
const BEAUTY_LAB = { salonId: 's1', name: 'Beauty Lab' };

const LISTED = [BEAUTY_LAB, NAIL_STUDIO].map((names, index) => ({
  ...names,
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  email: 'ana@beautylab.md',
  phone: '+37360000001',
  rating: 4.8,
  reviewCount: 12,
  status: 'active',
  createdAt: `2026-01-0${2 - index}T22:30:00.000Z`,
}));

const SERVICE = {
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
};
const IN_CATALOG = { ...SERVICE, masterCopyCount: 0, masterCopies: [] };
const COPY = { ...SERVICE, catalog: { durationMinutes: 30, price: 500, isActive: true } };

const WEEK = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => {
  const isOpen = dayOfWeek > 0 && dayOfWeek < 6;
  return { dayOfWeek, isOpen, slots: isOpen ? [{ start: '09:00', end: '18:00' }] : [] };
});
const schedule = (overrides: Record<string, unknown> = {}) => ({
  weeklyHours: WEEK,
  schedulePattern: null,
  timeOff: [],
  appointments: [],
  todayDate: '2026-12-25',
  timezone: 'Europe/Chisinau',
  ...overrides,
});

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
  joinedAt: '2026-02-01T23:30:00.000Z',
  updatedAt: null,
};

const MASTER = {
  ...salon({ name: 'Olga Rusu', email: 'olga@bookme.md' }),
  masterId: 'm1',
  specialization: 'barber',
  salon: null,
};

const PANEL: MockRoutes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut', 'styling'],
    specializations: ['barber'],
    serviceCurrencies: ['MDL'],
  }),
  'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
  'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: LISTED }),
  'GET /admin/salons/s1': apiOk(salon({ otherSalons: [NAIL_STUDIO] })),
  'GET /admin/salons/s2': apiOk(salon({ ...NAIL_STUDIO, otherSalons: [BEAUTY_LAB] })),
  'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
  'GET /admin/salons/s1/services': apiOk({ items: [IN_CATALOG], bookingCounts: {} }),
  'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
  'GET /admin/salons/s1/masters/m2': apiOk(SALON_MASTER),
  'GET /admin/salons/s1/masters/m2/services': apiOk({ items: [COPY], bookingCounts: {} }),
  'GET /admin/salons/s1/masters/m2/schedule': apiOk(schedule()),
  'GET /admin/masters/m1': apiOk(MASTER),
};

const tab = (page: Page, path: string): Locator =>
  page.locator(`a[data-testid="card-tab"][href$="/${path}"]`);
const section = (page: Page, name: string): Locator =>
  page.getByTestId('sidebar').getByRole('link', { name });
const history = (page: Page): Locator => page.getByTestId('history-empty');

/** Notes every question the browser asks in its own words, and answers it with «Leave». */
function noteBrowserQuestions(page: Page): string[] {
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  return asked;
}

type Form = {
  what: string;
  path: string;
  /** Opens the form on the page that shows it. */
  open: (page: Page) => Promise<void>;
  /** The field typed into, what it opens with and what is typed instead. */
  field: (page: Page) => Locator;
  stored: string;
  typed: string;
};

/** These three are left in every way there is, the others by a tab. */
const PROFILE: Form = {
  what: 'a profile',
  path: '/salons/s1/profile',
  open: (page) => page.getByTestId('profile-edit').click(),
  field: (page) => page.getByTestId('edit-name'),
  stored: 'Beauty Lab',
  typed: 'Hair Lab',
};
const CATALOG_SERVICE: Form = {
  what: 'a service',
  path: '/salons/s1/services',
  open: (page) => page.getByTestId('service-edit').click(),
  field: (page) => page.getByTestId('service-price'),
  stored: '500',
  typed: '600',
};
const OPENING_HOURS: Form = {
  what: 'the week hours',
  path: '/salons/s1/hours',
  open: (page) => page.getByTestId('hours-edit').click(),
  field: (page) => page.getByTestId('hours-start').first(),
  stored: '09:00',
  typed: '10:00',
};
const WALKED = [
  {
    ...PROFILE,
    reason: 'edit-reason',
    cancel: 'edit-cancel',
    save: 'edit-save',
    saved: { 'PATCH /admin/salons/s1/profile': apiOk(salon({ name: 'Hair Lab' })) } as MockRoutes,
  },
  {
    ...CATALOG_SERVICE,
    reason: 'service-reason',
    cancel: 'service-cancel',
    save: 'service-save',
    saved: {
      'PATCH /admin/salons/s1/services/svc1': apiOk({ ...IN_CATALOG, price: 600 }),
    } as MockRoutes,
  },
  {
    ...OPENING_HOURS,
    reason: 'hours-reason',
    cancel: 'hours-cancel',
    save: 'hours-save',
    saved: { 'PUT /admin/salons/s1/hours': apiOk({ days: WEEK }) } as MockRoutes,
  },
];

const SCHEDULE_TAB = '/salons/s1/masters/m2/schedule';
const MASTER_WEEK: Form = {
  what: 'the week of a Робочий графік',
  path: SCHEDULE_TAB,
  open: (page) => page.getByTestId('hours-edit').click(),
  field: (page) => page.getByTestId('hours-end').first(),
  stored: '18:00',
  typed: '17:00',
};
const ROTATION: Form = {
  what: 'a Ротація',
  path: SCHEDULE_TAB,
  open: (page) => page.getByTestId('rotation-edit').click(),
  field: (page) => page.getByTestId('rotation-length'),
  stored: '4',
  typed: '5',
};
const OTHERS: Form[] = [
  {
    what: 'a new service',
    path: '/salons/s1/services',
    open: (page) => page.getByTestId('service-new').click(),
    field: (page) => page.getByTestId('service-name'),
    stored: '',
    typed: 'Styling',
  },
  {
    what: 'a price that is no number',
    path: '/salons/s1/services',
    open: (page) => page.getByTestId('service-new').click(),
    field: (page) => page.getByTestId('service-price'),
    stored: '',
    typed: '7,5',
  },
  {
    what: 'a Незалежний майстер',
    path: '/independent-masters/m1/profile',
    open: (page) => page.getByTestId('profile-edit').click(),
    field: (page) => page.getByTestId('edit-name'),
    stored: 'Olga Rusu',
    typed: 'Olga Popa',
  },
  {
    what: 'a Майстер салону',
    path: '/salons/s1/masters/m2/profile',
    open: (page) => page.getByTestId('master-edit').click(),
    field: (page) => page.getByTestId('edit-commissionPercent'),
    stored: '40',
    typed: '45',
  },
  {
    what: 'a Копія майстра',
    path: '/salons/s1/masters/m2/services',
    open: (page) => page.getByTestId('copy-edit').click(),
    field: (page) => page.getByTestId('copy-price'),
    stored: '500',
    typed: '650',
  },
  MASTER_WEEK,
  ROTATION,
  {
    what: 'a Відсутність',
    path: SCHEDULE_TAB,
    open: (page) => page.getByTestId('time-off-add').click(),
    field: (page) => page.getByTestId('time-off-reason'),
    stored: '',
    typed: 'Concediu',
  },
];

/** What somebody else has saved under the open form, and what the form shows once it is reloaded. */
const OVERTAKEN = [
  {
    ...PROFILE,
    save: 'edit-save',
    reload: 'edit-reload',
    write: 'PATCH /admin/salons/s1/profile',
    read: 'GET /admin/salons/s1',
    before: apiOk(salon()),
    after: apiOk(salon({ name: 'Nail Lab', updatedAt: '2026-05-03T09:00:00.000Z' })),
    fresh: 'Nail Lab',
  },
  {
    ...MASTER_WEEK,
    save: 'hours-save',
    reload: 'hours-reload',
    write: 'PUT /admin/salons/s1/masters/m2/hours',
    read: 'GET /admin/salons/s1/masters/m2/schedule',
    before: apiOk(schedule()),
    after: apiOk(
      schedule({
        weeklyHours: WEEK.map((day) =>
          day.isOpen ? { ...day, slots: [{ start: '09:00', end: '19:00' }] } : day,
        ),
      }),
    ),
    fresh: '19:00',
  },
  {
    ...ROTATION,
    save: 'rotation-save',
    reload: 'rotation-reload',
    write: 'PUT /admin/salons/s1/masters/m2/schedule-pattern',
    read: 'GET /admin/salons/s1/masters/m2/schedule',
    before: apiOk(schedule()),
    after: apiOk(
      schedule({
        schedulePattern: { anchorDate: '2026-12-21', cycleLength: 6, workingOffsets: [0, 1, 2] },
      }),
    ),
    fresh: '6',
  },
];

/** The question in the other two languages: title, text, «Залишитися», «Піти без збереження». */
const WORDED = [
  [
    'Русский',
    'Есть несохранённые изменения',
    'Введённое в форме будет потеряно.',
    'Остаться',
    'Уйти без сохранения',
  ],
  [
    'Română',
    'Aveți modificări nesalvate',
    'Datele introduse în formular se vor pierde.',
    'Rămâi pe pagină',
    'Renunță la modificări',
  ],
];

test.describe('a card left with something typed', () => {
  for (const { what, path, open, field, stored, typed } of [...WALKED, ...OTHERS]) {
    test(`asks once for ${what}, and keeps the page and the text or opens the other tab`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      await signIn(page, ADMIN, path);

      // Opened and not typed into, then typed into and put back.
      await open(page);
      await tab(page, 'history').click();
      await expect(history(page)).toBeVisible();
      await tab(page, path.split('/').at(-1)!).click();
      await open(page);
      await expect(field(page)).toHaveValue(stored);
      await field(page).fill(typed);
      await field(page).fill(stored);
      await tab(page, 'history').click();
      await expect(history(page)).toBeVisible();

      await tab(page, path.split('/').at(-1)!).click();
      await open(page);
      await field(page).fill(typed);
      await tab(page, 'history').click();
      await expect(unsavedQuestion(page)).toContainText('Введене у формі буде втрачено.');
      await stayUnsaved(page);
      await expect(page).toHaveURL(path);
      await expect(field(page)).toHaveValue(typed);
      await expect(field(page)).toBeFocused();

      await tab(page, 'history').click();
      await leaveUnsaved(page);
      await expect(history(page)).toBeVisible();
      await expect(page).toHaveURL(/\/history$/);
    });
  }

  for (const { what, path, open, field, typed, reason, cancel, save, saved } of WALKED) {
    test(`asks for ${what} on every way out of the card`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, PANEL);
      await signIn(page, ADMIN, path);
      await open(page);
      await field(page).fill(typed);

      for (const wayOut of [
        page.getByTestId('card-back'),
        section(page, 'Клієнти'),
        section(page, 'Салони'),
        page.getByTestId('sign-out'),
      ]) {
        await wayOut.click();
        await stayUnsaved(page);
        await expect(page).toHaveURL(path);
        await expect(field(page)).toHaveValue(typed);
        await expect(field(page)).toBeFocused();
      }

      await page.getByTestId('card-back').click();
      await leaveUnsaved(page);
      await expect(page.getByTestId('salon-row')).toHaveCount(2);
    });

    test(`asks nothing for ${what} with only the reason typed, cancelled or saved`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, { ...PANEL, ...saved });
      const browserAsked = noteBrowserQuestions(page);
      await signIn(page, ADMIN, path);
      const own = tab(page, path.split('/').at(-1)!);
      const leaveAndReturn = async () => {
        await tab(page, 'history').click();
        await expect(history(page)).toBeVisible();
        await own.click();
      };

      await open(page);
      await page.getByTestId(reason).fill('Asked by phone');
      await leaveAndReturn();

      await open(page);
      await field(page).fill(typed);
      await page.getByTestId(cancel).click();
      await expect(field(page)).toHaveCount(0);
      await leaveAndReturn();

      await open(page);
      await field(page).fill(typed);
      await page.getByTestId(save).click();
      await expect(field(page)).toHaveCount(0);
      await leaveAndReturn();
      await page.reload();
      await expect(page.getByTestId('card-title')).toBeVisible();
      expect(browserAsked).toEqual([]);
    });

    test(`asks nothing for ${what} while its save is on its way`, async ({ page, mockBackend }) => {
      const [[route, answer]] = Object.entries(saved);
      const late = holdResponse(answer as ReturnType<typeof apiOk>);
      await mockBackend(ADMIN, { ...PANEL, [route]: late.respond });
      await signIn(page, ADMIN, path);
      await open(page);
      await field(page).fill(typed);
      await page.getByTestId(save).click();
      await late.requested;

      await tab(page, 'history').click();
      await expect(history(page)).toBeVisible();
      await late.release();
    });

    test(`has the browser ask for ${what} before a reload, and only then`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      const browserAsked = noteBrowserQuestions(page);
      await signIn(page, ADMIN, path);
      await open(page);
      await page.reload();
      await expect(page.getByTestId('card-title')).toBeVisible();
      expect(browserAsked).toEqual([]);

      await open(page);
      await field(page).fill(typed);
      await page.reload();
      await expect(page.getByTestId('card-title')).toBeVisible();
      expect(browserAsked).toEqual(['beforeunload']);
      await expect(field(page)).toHaveCount(0);
    });

    test(`asks for ${what} on Back, and staying leaves the history as it was`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      await signIn(page, ADMIN, '/audit-log');
      await expect(page.getByTestId('audit-empty')).toBeVisible();
      await section(page, 'Салони').click();
      await page.getByTestId('salon-name').first().click();
      await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
      const entries = ['/audit-log', '/salons', PROFILE.path];
      if (path !== PROFILE.path) {
        await tab(page, path.split('/').at(-1)!).click();
        entries.push(path);
      }
      await open(page);
      await field(page).fill(typed);

      await page.goBack();
      await stayUnsaved(page);
      await expect(page).toHaveURL(path);
      await expect(field(page)).toHaveValue(typed);
      await expect(field(page)).toBeFocused();

      await page.goBack();
      await leaveUnsaved(page);
      await expect(page).toHaveURL(entries.at(-2)!);
      await expect(field(page)).toHaveCount(0);
      // One step each: no entry was written over or skipped.
      await page.goBack();
      await expect(page).toHaveURL(entries.at(-3)!);
      await page.goForward();
      await expect(page).toHaveURL(entries.at(-2)!);
      await page.goForward();
      await expect(page).toHaveURL(path);
    });

    test(`asks nothing for ${what} when the session ends in another tab`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      await signIn(page, ADMIN, '/salons');
      await expect(page.getByTestId('salon-row')).toHaveCount(2);
      const otherTab = await page.context().newPage();
      const browserAsked = noteBrowserQuestions(otherTab);
      await otherTab.goto(path);
      await open(otherTab);
      await field(otherTab).fill(typed);

      await page.getByTestId('sign-out').click();

      await expect(otherTab).toHaveURL(`/login?returnUrl=${encodeURIComponent(path)}`);
      await expect(otherTab.getByTestId('login-email')).toBeVisible();
      expect(browserAsked).toEqual([]);
    });

    test(`asks nothing for ${what} when the session has expired, and the sign-in returns to it`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      const browserAsked = noteBrowserQuestions(page);
      await signIn(page, ADMIN, path);
      await open(page);
      await field(page).fill(typed);

      await forgetTokens(page);
      await page.getByTestId('block-open').click();

      await expect(page).toHaveURL(
        `/login?returnUrl=${encodeURIComponent(path)}&reason=sessionExpired`,
      );
      await expect(page.getByTestId('login-email')).toBeVisible();
      await signIn(page, ADMIN, page.url());
      await expect(page).toHaveURL(path);
      await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
      expect(browserAsked).toEqual([]);
    });

    test(`keeps ${what} when the language is switched, and asks in the new one`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      await signIn(page, ADMIN, path);
      await open(page);
      await field(page).fill(typed);

      for (const [language, title, text, stay, leave] of WORDED) {
        await switchLanguage(page, language);
        await expect(field(page)).toHaveValue(typed);
        await tab(page, 'history').click();
        const question = page.getByRole('dialog', { name: title });
        await expect(question).toContainText(text);
        await expect(question.getByRole('button', { name: leave })).toBeVisible();
        await question.getByRole('button', { name: stay }).click();
        await expect(question).toHaveCount(0);
      }
    });
  }

  for (const { what, path, open, field, typed, save, reload, fresh, ...api } of OVERTAKEN) {
    test(`asks for ${what} refused over another’s change, and nothing once it is reloaded`, async ({
      page,
      mockBackend,
    }) => {
      let overtaken = false;
      await mockBackend(ADMIN, {
        ...PANEL,
        [api.read]: () => (overtaken ? api.after : api.before),
        [api.write]: () => {
          overtaken = true;
          return apiError(409, 'EDIT_CONFLICT');
        },
      });
      await signIn(page, ADMIN, path);
      await open(page);
      await field(page).fill(typed);
      await page.getByTestId(save).click();
      await expect(page.getByTestId(reload)).toBeVisible();

      await tab(page, 'history').click();
      await stayUnsaved(page);
      await expect(field(page)).toHaveValue(typed);

      await page.getByTestId(reload).click();
      await expect(field(page)).toHaveValue(fresh);
      await tab(page, 'history').click();
      await expect(history(page)).toBeVisible();
    });
  }

  test('has the browser ask before the tab is closed', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, PROFILE.path);
    const asked = page.waitForEvent('dialog');
    await PROFILE.open(page);
    await PROFILE.field(page).fill(PROFILE.typed);

    await page.close({ runBeforeUnload: true });
    const question = await asked;
    expect(question.type()).toBe('beforeunload');
    // «Cancel»: the tab stays, with what was typed.
    await question.dismiss();
    await expect(PROFILE.field(page)).toHaveValue(PROFILE.typed);
  });

  test('puts the focus on «Залишитися», which Escape, the «×» and a click beside it do too', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, PROFILE.path);
    await PROFILE.open(page);
    await PROFILE.field(page).fill(PROFILE.typed);
    const stay = unsavedQuestion(page).getByRole('button', { name: 'Залишитися' });

    for (const close of [
      () => page.keyboard.press('Escape'),
      () => page.keyboard.press('Enter'),
      () => unsavedQuestion(page).getByRole('button', { name: 'Закрити' }).click(),
      () => page.mouse.click(5, 5),
    ]) {
      await tab(page, 'history').click();
      await expect(stay).toBeFocused();
      await expect(stay).toHaveAccessibleDescription('Введене у формі буде втрачено.');
      await close();
      await expect(unsavedQuestion(page)).toHaveCount(0);
      await expect(page).toHaveURL(PROFILE.path);
      await expect(PROFILE.field(page)).toHaveValue(PROFILE.typed);
      await expect(PROFILE.field(page)).toBeFocused();
    }
  });

  test('keeps the keyboard in the question wherever in it one clicks', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, PROFILE.path);
    await PROFILE.open(page);
    await PROFILE.field(page).fill(PROFILE.typed);
    const question = unsavedQuestion(page);

    for (const part of [
      question.locator('.p-dialog-title'),
      page.getByTestId('unsaved-text'),
      question.locator('.p-dialog-footer'),
    ]) {
      await tab(page, 'history').press('Enter');
      await expect(page.getByTestId('unsaved-stay')).toBeFocused();
      await expectKeyboardKept(question, part, {
        first: question.getByRole('button', { name: 'Закрити' }),
        last: page.getByTestId('unsaved-leave'),
      });
      await expect(question).toHaveCSS('outline-style', 'none');
      await page.keyboard.press('Escape');
      await expect(question).toHaveCount(0);
      await expect(page).toHaveURL(PROFILE.path);
      await expect(PROFILE.field(page)).toBeFocused();
    }
  });

  test('asks once on the way to «Записи», whose address is completed on the way', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime('2026-12-24T10:00:00.000Z');
    await mockBackend(ADMIN, {
      ...PANEL,
      'GET /admin/masters': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
      'GET /admin/clients': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
      'GET /admin/appointments/day': apiOk({ run: null, result: null }),
    });
    await signIn(page, ADMIN, PROFILE.path);
    await PROFILE.open(page);
    await PROFILE.field(page).fill(PROFILE.typed);
    const appointments = page
      .getByTestId('sidebar')
      .getByRole('link', { name: 'Записи', exact: true });

    await appointments.click();
    await stayUnsaved(page);
    await expect(page).toHaveURL(PROFILE.path);
    await expect(PROFILE.field(page)).toHaveValue(PROFILE.typed);

    await appointments.click();
    await leaveUnsaved(page);
    await expect(page).toHaveURL('/appointments?date=2026-12-24');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(PROFILE.path);
  });

  test('asks once with several forms open', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, SCHEDULE_TAB);
    await page.getByTestId('rotation-edit').click();
    await page.getByTestId('rotation-length').fill('5');
    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();

    await tab(page, 'history').click();
    await leaveUnsaved(page);

    await expect(history(page)).toBeVisible();
  });

  test('asks on Back and Forward from one Салон to another', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, '/salons/s1/profile');
    const title = page.getByTestId('card-title');
    const other = page.getByTestId('other-salon').getByRole('link');
    const typeName = async () => {
      await PROFILE.open(page);
      await PROFILE.field(page).fill(PROFILE.typed);
    };
    await other.click();
    await expect(title).toHaveText('Nail Studio');
    await typeName();

    await page.goBack();
    await stayUnsaved(page);
    await expect(page).toHaveURL('/salons/s2/profile');
    await expect(title).toHaveText('Nail Studio');
    await expect(PROFILE.field(page)).toHaveValue(PROFILE.typed);
    await page.goBack();
    await leaveUnsaved(page);
    await expect(page).toHaveURL('/salons/s1/profile');
    await expect(title).toHaveText('Beauty Lab');
    await expect(PROFILE.field(page)).toHaveCount(0);

    await typeName();
    await page.goForward();
    await stayUnsaved(page);
    await expect(page).toHaveURL('/salons/s1/profile');
    await expect(PROFILE.field(page)).toHaveValue(PROFILE.typed);
    await page.goForward();
    await leaveUnsaved(page);
    await expect(title).toHaveText('Nail Studio');
  });

  test('asks before «Вийти» ends the session: a save still goes through for whoever stays', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, { ...PANEL, ...WALKED[0].saved });
    const browserAsked = noteBrowserQuestions(page);
    await signIn(page, ADMIN, PROFILE.path);
    await PROFILE.open(page);
    await PROFILE.field(page).fill(PROFILE.typed);

    await page.getByTestId('sign-out').click();
    await stayUnsaved(page);
    expect(Object.keys(await storedSession(page))).not.toEqual([]);
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('field-name')).toHaveText('Hair Lab');
    await expect.poll(() => mock.bodies['PATCH /admin/salons/s1/profile']?.length).toBe(1);

    await PROFILE.open(page);
    await PROFILE.field(page).fill('Nail Lab');
    await page.getByTestId('sign-out').click();
    await leaveUnsaved(page);
    await expect(page).toHaveURL('/login');
    await expect(page.getByTestId('login-email')).toBeVisible();
    expect(await storedSession(page)).toEqual({});
    expect(browserAsked).toEqual([]);
  });
});
