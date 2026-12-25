import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import {
  ADMIN,
  expect,
  goBackTo,
  LANGUAGES,
  signIn,
  switchLanguage,
  test,
} from './fixtures/app.fixture';
import { MARIA_ROUTES } from './fixtures/client';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { scrollOf, scrollPageTo } from './fixtures/scroll';

/**
 * Дії над Записом from the card the Запис is read on: скасування with a mandatory reason, closing
 * a visit that happened, and перенесення onto an hour the backend has called free.
 *
 * What these specs are about: the dialog will not confirm a cancellation without a reason, the
 * body that goes out is exactly the action asked for, a refusal leaves the dialog standing with
 * everything as typed, and the row redraws from the answer rather than from hope. The browser sits
 * far from the venue, so every hour on screen has to be the venue's.
 */

/**
 * A day of Chișinău's summer time, which every hour below is written for (UTC+3); the browser's
 * clock is pinned to it. Dated from the real clock, the Запис would fall in winter (UTC+2) half the
 * year and show 08:00 for 09:00.
 */
const NOW = '2026-09-23T09:00:00Z';

test.use({ timezoneId: 'America/Los_Angeles' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(NOW));
});

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SALON_LIST = 'GET /admin/salons/s1/appointments';
const DETAILS = 'GET /admin/appointments/a1';
const STATUS = 'PATCH /admin/appointments/a1';
const RESCHEDULE = 'PATCH /admin/appointments/a1/reschedule';
const SLOTS = 'GET /admin/appointments/a1/available-slots';

/** Two days after `NOW`, so «у минулому» never decides a spec. */
const DAY = '2026-09-25';
/** 09:00 in Chișinău (UTC+3) — and the previous evening where the browser sits. */
const START = `${DAY}T06:00:00Z`;
const END = `${DAY}T06:45:00Z`;

const salon = {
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
  bufferMinutes: 0,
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
  startTime: START,
  endTime: END,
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

/** The clock the card shows — every action has to send exactly this back. */
const SEEN = '2026-09-20T10:00:00.000Z';

const details = (overrides: Record<string, unknown> = {}) => ({
  ...appointment(),
  updatedAt: SEEN,
  timezone: 'Europe/Chisinau',
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  ...overrides,
});

const listOf = (items: unknown[]): MockResponse => apiOk({ timezone: 'Europe/Chisinau', items });

/** A day of the Майстер's calendar: three offers, one of them already taken. */
const slotsPage = apiOk({
  timezone: 'Europe/Chisinau',
  slotOptions: [
    { date: DAY, localTime: '09:00', startAtUtc: START, utcOffset: '+03:00', status: 'available' },
    {
      date: DAY,
      localTime: '11:00',
      startAtUtc: `${DAY}T08:00:00Z`,
      utcOffset: '+03:00',
      status: 'booked',
    },
    {
      date: DAY,
      localTime: '14:00',
      startAtUtc: `${DAY}T11:00:00Z`,
      utcOffset: '+03:00',
      status: 'available',
    },
  ],
});

const routes = (extra: MockRoutes = {}): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon),
  'GET /admin/salons/s1/masters': apiOk({ items: [rosterMaster] }),
  [SALON_LIST]: listOf([appointment()]),
  [DETAILS]: apiOk(details()),
  ...extra,
});

const toasts = (page: Page) => page.locator('.p-toast-message');
const toggles = (page: Page) => page.getByTestId('appointment-row-toggle');
/** What has the focus in the details of the open Запис. */
const focusedInDetails = (page: Page) => page.getByTestId('appointment-details').locator(':focus');

/** Enter on a button, once it can be pressed: a disabled one would not take the focus. */
const pressEnter = async (button: Locator): Promise<void> => {
  await expect(button).toBeEnabled();
  await button.press('Enter');
};

/** Opens the Салон's tab and expands the one Запис on it. */
async function openTheAppointment(page: Page): Promise<void> {
  await signIn(page, ADMIN, '/salons/s1/appointments');
  await page.getByTestId('appointment-row').first().click();
  await expect(page.getByTestId('appointment-actions')).toBeVisible();
}

test.describe('cancelling a Запис', () => {
  test('will not confirm without a reason, then sends the one that was typed', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(
      ADMIN,
      routes({ [STATUS]: apiOk(details({ status: 'CANCELLED' })) }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-CANCELLED').click();

    // The heavy action is owed an explanation: nothing goes out until there is one.
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    expect(mock.bodies[STATUS]).toEqual([
      { status: 'CANCELLED', updatedAt: SEEN, reason: 'Салон не відповідає' },
    ]);
  });

  test('redraws the row from the answer, and stops offering actions over a closed Запис', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes({ [STATUS]: apiOk(details({ status: 'CANCELLED' })) }));

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-CANCELLED').click();
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();

    // The list is not re-read: the row it already shows is the one the answer describes.
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(page.getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expect(page.getByTestId('appointment-actions')).toHaveCount(0);
    await expect(page.getByTestId('appointment-actions-closed')).toBeVisible();
  });

  test('keeps the dialog and the typed reason when the backend refuses', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({ [STATUS]: apiError(409, 'APPOINTMENT_ALREADY_CANCELLED') }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-CANCELLED').click();
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();

    // The code is worded, not shown raw, and nothing about the Запис is claimed to have changed.
    await expect(page.getByText('Запис уже скасовано. Оновіть сторінку.')).toBeVisible();
    await expect(toasts(page)).toHaveCount(1);
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Салон не відповідає');
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Заброньовано');
  });
});

test.describe('closing a visit that happened', () => {
  test('asks first, but takes no reason — and sends none', async ({ page, mockBackend }) => {
    const mock = await mockBackend(
      ADMIN,
      routes({ [STATUS]: apiOk(details({ status: 'COMPLETED' })) }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-COMPLETED').click();

    // Not owed an explanation, so the confirmation stands ready with the field blank.
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-confirm').click();

    expect(mock.bodies[STATUS]).toEqual([{ status: 'COMPLETED', updatedAt: SEEN }]);
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Завершено');
  });

  test('offers «не з’явився» the same way', async ({ page, mockBackend }) => {
    const mock = await mockBackend(
      ADMIN,
      routes({ [STATUS]: apiOk(details({ status: 'NO_SHOW' })) }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-NO_SHOW').click();
    await page.getByTestId('reason-confirm').click();

    expect(mock.bodies[STATUS]).toEqual([{ status: 'NO_SHOW', updatedAt: SEEN }]);
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Не з’явився');
  });

  test('words «Завершено» and its dialog in Russian to fit «Запись»', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes());
    await openTheAppointment(page);

    const switcher = page.getByTestId('language-switcher');
    await expect(async () => {
      await switcher.click({ timeout: 2_000 });
      await page.getByRole('option', { name: 'Русский' }).click({ timeout: 2_000 });
      await expect(switcher).toContainText('Русский', { timeout: 2_000 });
    }).toPass();

    // Waits for the redraw: «Завершено» is the Ukrainian label too, «Не пришёл» is only Russian.
    await expect(page.getByTestId('appointment-action-NO_SHOW')).toHaveText('Не пришёл');
    const complete = page.getByTestId('appointment-action-COMPLETED');
    await expect(complete).toHaveText('Завершено');
    await complete.click();

    await expect(
      page.getByRole('dialog', { name: 'Отметить как завершённую', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('reason-confirm')).toHaveText('Отметить завершённой');
  });
});

test.describe('moving a Запис', () => {
  test('opens on the Запис’s own day, offers only free hours and sends the picked one', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    const mock = await mockBackend(
      ADMIN,
      routes({
        [SLOTS]: (url) => {
          asked.push(url.searchParams);
          return slotsPage;
        },
        [RESCHEDULE]: apiOk(details({ startTime: `${DAY}T11:00:00Z`, endTime: `${DAY}T11:45:00Z` })),
      }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();

    // The dialog opens on the day the Запис is on — on the venue's clock, not the browser's.
    await expect(page.getByTestId('reschedule-day')).toHaveValue(DAY);
    await expect.poll(() => asked.map((params) => params.get('date'))).toEqual([DAY]);
    await expect(page.getByTestId('reschedule-current')).toContainText('09:00');
    // The focus starts on the day, past that line: a screen reader reads it with the field.
    await expect(page.getByTestId('reschedule-day')).toHaveAccessibleDescription(/09:00/);

    const slots = page.getByTestId('reschedule-slot');
    await expect(slots).toHaveCount(3);
    // A taken hour is shown rather than hidden — "why can I not pick 11:00" is the question the
    // dialog exists to answer — but it cannot be chosen.
    await expect(slots.filter({ hasText: '11:00' })).toBeDisabled();
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();

    await slots.filter({ hasText: '14:00' }).click();
    await page.getByTestId('reschedule-reason').fill('Сторони домовились');
    await page.getByTestId('reschedule-confirm').click();

    expect(mock.bodies[RESCHEDULE]).toEqual([
      { startDateTime: `${DAY}T11:00:00Z`, updatedAt: SEEN, reason: 'Сторони домовились' },
    ]);
    await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
    await expect(page.getByTestId('appointment-row-when')).toContainText('14:00');
  });

  test('does not cut a reason too long for the Журнал, and takes no other while it is being sent', async ({
    page,
    mockBackend,
  }) => {
    const refusal = holdResponse(apiError(409, 'SLOT_UNAVAILABLE'));
    const mock = await mockBackend(
      ADMIN,
      routes({ [SLOTS]: slotsPage, [RESCHEDULE]: refusal.respond }),
    );
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    await page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }).click();
    const reason = page.getByTestId('reschedule-reason');
    const confirm = page.getByTestId('reschedule-confirm');
    await expect(confirm).toBeEnabled();

    await paste(reason, 'a'.repeat(501));
    await expect(reason).toHaveValue('a'.repeat(501));
    await expectMarked(reason, 'Не більше 500 символів.');
    await expect(reason).toHaveAccessibleName('Причина (необов’язково)');
    await expect(confirm).toBeDisabled();

    await paste(reason, 'Сторони домовились');
    await expectUnmarked(reason);
    await confirm.click();
    await refusal.requested;
    await expect(reason).not.toBeEditable();
    await reason.focus();
    await page.keyboard.insertText('!');
    await expect(reason).toHaveValue('Сторони домовились');
    await expect(reason).toBeFocused();

    await refusal.release();
    await expect(page.getByText('Цей слот уже зайнятий. Оберіть інший.')).toBeVisible();
    await expect(reason).toBeEditable();
    expect(mock.bodies[RESCHEDULE]).toEqual([
      { startDateTime: `${DAY}T11:00:00Z`, updatedAt: SEEN, reason: 'Сторони домовились' },
    ]);
  });

  test('names the «×» of the dialog in the language of the panel', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes({ [SLOTS]: slotsPage }));
    await openTheAppointment(page);

    for (const { name, close } of LANGUAGES) {
      await switchLanguage(page, name);
      await page.getByTestId('appointment-action-reschedule').click();
      await page.getByRole('dialog').getByRole('button', { name: close, exact: true }).click();
      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
    }
  });

  test('re-asks for another day and sends no reason when none was typed', async ({
    page,
    mockBackend,
  }) => {
    const nextDay = '2026-09-26';
    const asked: string[] = [];
    const mock = await mockBackend(
      ADMIN,
      routes({
        [SLOTS]: (url) => {
          asked.push(url.searchParams.get('date') ?? '');
          return slotsPage;
        },
        [RESCHEDULE]: apiOk(details({ startTime: `${DAY}T11:00:00Z`, endTime: `${DAY}T11:45:00Z` })),
      }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    await page.getByTestId('reschedule-day').fill(nextDay);

    await expect.poll(() => asked).toEqual([DAY, nextDay]);
    // A new day starts the choice over: nothing picked from the last one can be confirmed.
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();

    await page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }).click();
    await page.getByTestId('reschedule-confirm').click();

    expect(mock.bodies[RESCHEDULE]).toEqual([{ startDateTime: `${DAY}T11:00:00Z`, updatedAt: SEEN }]);
  });

  test('says so in the dialog when the day offers nothing', async ({ page, mockBackend }) => {
    await mockBackend(
      ADMIN,
      routes({
        [SLOTS]: apiOk({ timezone: 'Europe/Chisinau', slotOptions: [] }),
      }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();

    await expect(page.getByTestId('reschedule-no-slots')).toBeVisible();
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();
  });

  test('keeps the dialog standing when the slot is taken between the grid and the write', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({ [SLOTS]: slotsPage, [RESCHEDULE]: apiError(409, 'SLOT_UNAVAILABLE') }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    await page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }).click();
    await page.getByTestId('reschedule-confirm').click();

    await expect(page.getByText('Цей слот уже зайнятий. Оберіть інший.')).toBeVisible();
    await expect(toasts(page)).toHaveCount(1);
    await expect(page.getByTestId('reschedule-dialog')).toBeVisible();
    await expect(page.getByTestId('appointment-row-when')).toContainText('09:00');
  });
});

/** The hour every move below goes to: 14:00 in Chișinău, 04:00 in the browser. */
const MOVED = `${DAY}T11:00:00Z`;
/** A venue on a clock that is neither the browser's nor the platform's: the same hour is 15:00 there. */
const TBILISI = { timezone: 'Asia/Tbilisi' };
const slotInTbilisi = apiOk({
  ...TBILISI,
  slotOptions: [
    {
      date: DAY,
      localTime: '15:00',
      startAtUtc: MOVED,
      utcOffset: '+04:00',
      status: 'available',
    },
  ],
});

/** How each action is told, once the backend has agreed to it. */
const TOLD = {
  uk: {
    CANCELLED: 'Запис скасовано.',
    COMPLETED: 'Візит закрито як завершений.',
    NO_SHOW: 'Візит закрито як «не з’явився».',
    moved: 'Запис перенесено на 25 вер. 2026 р., 15:00.',
  },
  ru: {
    CANCELLED: 'Запись отменена.',
    COMPLETED: 'Визит закрыт как завершённый.',
    NO_SHOW: 'Визит закрыт как «не явился».',
    moved: 'Запись перенесена на 25 сент. 2026 г., 15:00.',
  },
  ro: {
    CANCELLED: 'Programarea a fost anulată.',
    COMPLETED: 'Vizita a fost închisă ca finalizată.',
    NO_SHOW: 'Vizita a fost închisă ca neprezentare.',
    moved: 'Programarea a fost mutată pe 25 sept. 2026, 15:00.',
  },
};

test.describe('an action the backend has agreed to', () => {
  for (const { code, name } of LANGUAGES) {
    test(`is told by one toast, whichever it is: ${name}`, async ({ page, mockBackend }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await mockBackend(
        ADMIN,
        routes({
          [DETAILS]: apiOk(details(TBILISI)),
          [SLOTS]: slotInTbilisi,
          [RESCHEDULE]: apiOk(details({ ...TBILISI, startTime: MOVED })),
          [STATUS]: (_, body) => apiOk(details({ ...TBILISI, ...(body as object) })),
        }),
      );
      await openTheAppointment(page);

      await page.getByTestId('appointment-action-reschedule').click();
      await page.getByTestId('reschedule-slot').click();
      await page.getByTestId('reschedule-confirm').click();
      await expect(toasts(page)).toHaveText([TOLD[code].moved]);

      for (const status of ['CANCELLED', 'COMPLETED', 'NO_SHOW'] as const) {
        // The mock's list holds the Запис booked again, and the last toast is gone.
        await page.reload();
        await page.getByTestId('appointment-row').first().click();
        await page.getByTestId(`appointment-action-${status}`).click();
        await page.getByTestId('reason-input').fill('Салон не відповідає');
        await page.getByTestId('reason-confirm').click();
        await expect(toasts(page)).toHaveText([TOLD[code][status]]);
      }
    });
  }
});

const CLOSED = 'Запис уже закритий — діяти над ним не можна.';

/** As many Записи as asked for, `a1` first, each answering for itself. */
const several = (count: number) => {
  const ids = Array.from({ length: count }, (_, index) => `a${index + 1}`);
  const rows = ids.map((appointmentId) =>
    appointment({ appointmentId, venueName: 'Beauty Lab', timezone: 'Europe/Chisinau' }),
  );
  const answers: MockRoutes = {};
  for (const appointmentId of ids) {
    answers[`GET /admin/appointments/${appointmentId}`] = apiOk(details({ appointmentId }));
    answers[`PATCH /admin/appointments/${appointmentId}`] = (_, body) =>
      apiOk(details({ appointmentId, ...(body as object) }));
  }
  return { rows, answers };
};

const NOBODY = apiOk({ builtAt: SEEN, items: [] });

/** Every list a Запис is opened in. */
const LISTS: { name: string; path: string; routesOf: (rows: unknown[]) => MockRoutes }[] = [
  {
    name: '«Записи» of a card',
    path: '/salons/s1/appointments',
    routesOf: (rows) => ({ [SALON_LIST]: listOf(rows) }),
  },
  {
    name: '«Записи» of a Клієнт',
    path: '/clients/c1/appointments',
    routesOf: (rows) => ({
      ...MARIA_ROUTES,
      'GET /admin/clients/c1/appointments': apiOk({ items: rows, nextCursor: null }),
    }),
  },
  {
    name: '/appointments',
    path: '/appointments?salonId=s1',
    routesOf: (rows) => ({
      'GET /admin/salons': NOBODY,
      'GET /admin/masters': NOBODY,
      'GET /admin/clients': NOBODY,
      'GET /admin/appointments': apiOk({ items: rows }),
    }),
  },
];

test.describe('the focus once the action has taken its button away', () => {
  for (const { name, path, routesOf } of LISTS) {
    test(`stays in the details of the Запис, and Tab goes on to the next row: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { rows, answers } = several(4);
      await mockBackend(ADMIN, routes({ ...routesOf(rows), ...answers }));
      await signIn(page, ADMIN, path);
      await toggles(page).first().focus();

      for (const [row, status] of ['COMPLETED', 'NO_SHOW', 'CANCELLED'].entries()) {
        await expect(toggles(page).nth(row)).toBeFocused();
        await page.keyboard.press('Enter');
        await pressEnter(page.getByTestId(`appointment-action-${status}`));
        await expect(page.getByTestId('reason-input')).toBeFocused();
        await page.keyboard.insertText('Салон не відповідає');
        await pressEnter(page.getByTestId('reason-confirm'));

        await expect(focusedInDetails(page)).toHaveText(CLOSED);
        await expect(focusedInDetails(page)).toHaveCSS('outline-style', 'solid');
        await page.keyboard.press('Tab');
        await expect(toggles(page).nth(row + 1)).toBeFocused();
      }
    });
  }

  test('neither scrolls the page nor draws a frame after a mouse click', async ({
    page,
    mockBackend,
  }) => {
    const { rows, answers } = several(30);
    await mockBackend(ADMIN, routes({ [SALON_LIST]: listOf(rows), ...answers }));
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await page.getByTestId('appointment-row').nth(14).click();
    const complete = page.getByTestId('appointment-action-COMPLETED');
    await expect(complete).toBeEnabled();
    // The buttons stand at the lower edge with only their upper part on the screen, so that whatever
    // brings the focused element into view moves the page.
    const below = await complete.evaluate((button) => {
      const workspace = button.closest('main')!.getBoundingClientRect();
      return button.getBoundingClientRect().top + 8 - workspace.bottom;
    });
    const place = Math.round((await scrollOf(page)) + below);
    await scrollPageTo(page, place);
    const { x, y } = (await complete.boundingBox())!;
    await page.mouse.click(x + 8, y + 4);
    await page.getByTestId('reason-input').pressSequentially('Прийшов');
    await page.getByTestId('reason-confirm').click();

    await expect(focusedInDetails(page)).toHaveText(CLOSED);
    await expect(focusedInDetails(page)).toHaveCSS('outline-style', 'none');
    expect(await scrollOf(page)).toBe(place);
  });

  test('is not pulled back by an answer that comes after another list was opened', async ({
    page,
    mockBackend,
  }) => {
    const { rows, answers } = several(2);
    const late = holdResponse(apiOk(details({ status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      routes({ [SALON_LIST]: listOf(rows), ...answers, [STATUS]: late.respond }),
    );
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await toggles(page).first().press('Enter');
    await pressEnter(page.getByTestId('appointment-action-CANCELLED'));
    await expect(page.getByTestId('reason-input')).toBeFocused();
    await page.keyboard.insertText('Салон не відповідає');
    await pressEnter(page.getByTestId('reason-confirm'));
    await late.requested;

    const { from, to } = Object.fromEntries(new URL(page.url()).searchParams);
    await goBackTo(page, `/salons/s1/appointments?from=${from}&to=${to}&status=BOOKED`);
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    // The place it would have gone back to went with the last list.
    await expect(page.locator('main')).toBeFocused();
    await toggles(page).nth(1).press('Enter');
    await expect(page.getByTestId('appointment-actions')).toBeVisible();

    await late.release();

    await expect(toasts(page)).toHaveText([TOLD.uk.CANCELLED]);
    await expect(toggles(page).nth(1)).toBeFocused();
  });

  test('is on «Перенести» again after a move, and in the details if the answer took that away too', async ({
    page,
    mockBackend,
  }) => {
    let status = 'BOOKED';
    await mockBackend(
      ADMIN,
      routes({
        [SLOTS]: slotsPage,
        [RESCHEDULE]: () => apiOk(details({ startTime: MOVED, status })),
      }),
    );
    await openTheAppointment(page);
    const reschedule = page.getByTestId('appointment-action-reschedule');
    const move = async () => {
      await pressEnter(reschedule);
      await expect(page.getByTestId('reschedule-day')).toBeFocused();
      await pressEnter(page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }));
      await pressEnter(page.getByTestId('reschedule-confirm'));
    };

    await move();
    await expect(reschedule).toBeFocused();

    status = 'COMPLETED';
    await move();
    await expect(focusedInDetails(page)).toHaveText(CLOSED);
  });
});

test.describe('the «Історія» after an action', () => {
  test('names the Запис it was taken over, as the Журнал дій does', async ({
    page,
    mockBackend,
  }) => {
    const entry = (auditId: string, action: string, changes: unknown[]) => ({
      auditId,
      adminId: 'e2e-user-sub',
      adminEmail: ADMIN.email,
      targetType: 'salon',
      targetId: 's1',
      salonId: 's1',
      action,
      createdAt: NOW,
      changes,
      appointments: {
        a1: {
          startTime: START,
          timezone: 'Europe/Chisinau',
          clientId: 'c1',
          clientName: 'Maria Client',
          masterName: 'Ion Popa',
        },
      },
      reason: null,
      affected: [],
    });
    const status = (after: string) => [
      { field: 'appointments.a1.status', before: 'BOOKED', after },
    ];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon),
      'GET /admin/audit': apiOk({
        items: [
          entry('h3', 'appointment.cancel', status('CANCELLED')),
          entry('h2', 'appointment.status.update', status('NO_SHOW')),
          entry('h1', 'appointment.reschedule', [
            {
              field: 'appointments.a1.endTime',
              before: `${DAY}T07:45:00Z`,
              after: `${DAY}T08:45:00Z`,
            },
            {
              field: 'appointments.a1.startTime',
              before: `${DAY}T07:00:00Z`,
              after: `${DAY}T08:00:00Z`,
            },
          ]),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    await expect(page.getByTestId('history-change')).toHaveText([
      /^\s*Запис 25 вер\. 2026 р\., 09:00, Maria Client · Майстер: Ion Popa · Статус\s*Заброньовано\s*Скасовано/,
      /^\s*Запис 25 вер\. 2026 р\., 09:00, Maria Client · Майстер: Ion Popa · Статус\s*Заброньовано\s*Не з’явився/,
      // By the hour it was moved to, though it stands at another one now.
      /^\s*Запис 25 вер\. 2026 р\., 11:00, Maria Client · Майстер: Ion Popa · Початок\s*25 вер\. 2026 р\., 10:00\s*25 вер\. 2026 р\., 11:00/,
      /^\s*Запис 25 вер\. 2026 р\., 11:00, Maria Client · Майстер: Ion Popa · Кінець\s*25 вер\. 2026 р\., 10:45\s*25 вер\. 2026 р\., 11:45/,
    ]);
    await expect(page.getByTestId('history-client').first()).toHaveAttribute('href', '/clients/c1');
  });
});

test.describe('a card that has gone stale', () => {
  test('is refused rather than overwriting, and says to reload', async ({ page, mockBackend }) => {
    const mock = await mockBackend(
      ADMIN,
      routes({ [STATUS]: apiError(409, 'EDIT_CONFLICT') }),
    );

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-CANCELLED').click();
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();

    // The clock the card was drawn from travels with the action — that is what the backend
    // compares against, and what makes the refusal possible at all.
    expect(mock.bodies[STATUS]).toEqual([
      { status: 'CANCELLED', updatedAt: SEEN, reason: 'Салон не відповідає' },
    ]);
    await expect(page.getByText('Дані змінились. Перезавантажте форму й спробуйте ще раз.')).toBeVisible();
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Заброньовано');
  });
});

test.describe('a Запис nobody may act on', () => {
  test('offers nothing over one that is already closed', async ({ page, mockBackend }) => {
    await mockBackend(
      ADMIN,
      routes({
        [SALON_LIST]: listOf([appointment({ status: 'COMPLETED' })]),
        [DETAILS]: apiOk(details({ status: 'COMPLETED' })),
      }),
    );

    await signIn(page, ADMIN, '/salons/s1/appointments');
    await page.getByTestId('appointment-row').first().click();

    await expect(page.getByTestId('appointment-actions-closed')).toBeVisible();
    await expect(page.getByTestId('appointment-action-CANCELLED')).toHaveCount(0);
    await expect(page.getByTestId('appointment-action-reschedule')).toHaveCount(0);
  });
});
