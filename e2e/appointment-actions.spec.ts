import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdAfterFirst,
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
import {
  expectEveryAction,
  expectNotBegun,
  expectOnlyCancellation,
  NOT_BEGUN,
} from './fixtures/appointment-offers';
import { MARIA_ROUTES } from './fixtures/client';
import {
  calendarOf,
  dayFirst,
  fillDay,
  focusedDay,
  openCalendar,
} from './fixtures/date-field';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { scrollOf, scrollPageTo } from './fixtures/scroll';
import { choose } from './fixtures/select';

/**
 * Дії над Записом from the card the Запис is read on: скасування with a mandatory reason, closing
 * a visit that happened, and перенесення onto an hour the backend has called free.
 *
 * What these specs are about: the dialog will not confirm a cancellation without a reason, the
 * body that goes out is exactly the action asked for, a refusal leaves the dialog standing with
 * everything as typed, and the row redraws from the answer rather than from hope. After a refusal
 * that says the Запис or the hour has changed, the screen shows it as it is now. The browser sits
 * far from the venue, so every hour on screen has to be the venue's.
 */

/**
 * The day of the Запис, of Chișinău's summer time, which every hour below is written for (UTC+3); the
 * browser's clock is pinned to it. Dated from the real clock, the Запис would fall in winter (UTC+2)
 * half the year and show 08:00 for 09:00.
 */
const DAY = '2026-09-25';
/** 09:00 in Chișinău (UTC+3) — and the previous evening where the browser sits. */
const START = `${DAY}T06:00:00Z`;
const END = `${DAY}T06:45:00Z`;
/** The visit is running, so every action stands over it, and 14:00 is still ahead. */
const NOW = `${DAY}T06:20:00Z`;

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

/** A route that answers each call with the next of `answers`, and every later one with the last. */
const inTurn = (...answers: MockResponse[]) => {
  let call = 0;
  return () => answers[Math.min(call++, answers.length - 1)];
};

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
    await mockBackend(ADMIN, routes({ [STATUS]: apiError(400, 'BAD_REQUEST') }));

    await openTheAppointment(page);
    await page.getByTestId('appointment-action-CANCELLED').click();
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();

    // The code is worded, not shown raw, and nothing about the Запис is claimed to have changed.
    await expect(page.getByText('Некоректний запит.')).toBeVisible();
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

    await expect
      .poll(() => mock.bodies[STATUS])
      .toEqual([{ status: 'COMPLETED', updatedAt: SEEN }]);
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

    await expect.poll(() => mock.bodies[STATUS]).toEqual([{ status: 'NO_SHOW', updatedAt: SEEN }]);
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Не з’явився');
  });

  for (const { language, status, mark } of [
    { language: 'Русский', status: 'Не явился', mark: 'Отметить неявку' },
    { language: 'Română', status: 'Neprezentare', mark: 'Marchează neprezentarea' },
  ]) {
    test(`calls a no-show «${status}», as the apps do, from the button to the filter`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, routes({ [STATUS]: apiOk(details({ status: 'NO_SHOW' })) }));
      await openTheAppointment(page);
      await switchLanguage(page, language);

      await expect(page.getByTestId('appointment-action-NO_SHOW')).toHaveText(status);
      await page.getByTestId('appointment-action-NO_SHOW').click();
      await expect(page.getByRole('dialog', { name: mark, exact: true })).toBeVisible();
      await expect(page.getByTestId('reason-confirm')).toHaveText(mark);
      await page.getByTestId('reason-confirm').click();

      await expect(page.getByTestId('appointment-row-status')).toHaveText(status);
      await choose(page.getByTestId('appointments-filter-status'), status);
    });
  }

  test('words «Завершено» and its dialog in Russian to fit «Запись»', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes());
    await openTheAppointment(page);

    await switchLanguage(page, 'Русский');

    // Waits for the redraw: «Завершено» is the Ukrainian label too, «Не явился» is only Russian.
    await expect(page.getByTestId('appointment-action-NO_SHOW')).toHaveText('Не явился');
    const complete = page.getByTestId('appointment-action-COMPLETED');
    await expect(complete).toHaveText('Завершено');
    await complete.click();

    await expect(
      page.getByRole('dialog', { name: 'Отметить как завершённую', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('reason-confirm')).toHaveText('Отметить завершённой');
  });
});

/** What the dialogs over the Запис of `details()` say; its start is 09:00 on the venue's clock. */
const DIALOGS = {
  uk: {
    when: '25 вер. 2026 р., 09:00',
    now: 'Зараз: 25 вер. 2026 р., 09:00',
    length: '45\u00a0хв',
    CANCELLED: 'Запис буде скасовано, слот звільниться.',
    COMPLETED:
      'Візит буде позначено як завершений. Скасувати цю дію не можна, а слот лишиться зайнятим.',
    NO_SHOW:
      'Візит буде позначено як «не з’явився». Скасувати цю дію не можна, а слот лишиться зайнятим.',
    app: 'Клієнт отримає сповіщення в застосунку.',
    sms: 'Клієнт без акаунта: йому може прийти лише SMS, якщо Салон їх надсилає.',
    none: 'Клієнт без акаунта й сповіщення не отримає: попередьте його телефоном.',
    reason: 'Причину видно лише в Журналі дій, її нікому не надсилають.',
  },
  ru: {
    when: '25 сент. 2026 г., 09:00',
    now: 'Сейчас: 25 сент. 2026 г., 09:00',
    length: '45\u00a0мин',
    CANCELLED: 'Запись будет отменена, слот освободится.',
    COMPLETED:
      'Визит будет отмечен как завершённый. Отменить это действие нельзя, а слот останется занятым.',
    NO_SHOW:
      'Визит будет отмечен как «не явился». Отменить это действие нельзя, а слот останется занятым.',
    app: 'Клиент получит уведомление в приложении.',
    sms: 'Клиент без аккаунта: ему может прийти только SMS, если Салон их отправляет.',
    none: 'Клиент без аккаунта и уведомления не получит: предупредите его по телефону.',
    reason: 'Причину видно только в Журнале действий, её никому не отправляют.',
  },
  ro: {
    when: '25 sept. 2026, 09:00',
    now: 'Acum: 25 sept. 2026, 09:00',
    length: '45\u00a0min',
    CANCELLED: 'Programarea va fi anulată, iar intervalul se eliberează.',
    COMPLETED:
      'Vizita va fi marcată ca finalizată. Acțiunea nu poate fi anulată, iar intervalul rămâne ocupat.',
    NO_SHOW:
      'Vizita va fi marcată ca neprezentare. Acțiunea nu poate fi anulată, iar intervalul rămâne ocupat.',
    app: 'Clientul va primi o notificare în aplicație.',
    sms: 'Client fără cont: poate primi doar un SMS, dacă Salonul le trimite.',
    none: 'Client fără cont: nu va primi nicio notificare, anunțați-l telefonic.',
    reason: 'Motivul se vede doar în Jurnalul de acțiuni și nu se trimite nimănui.',
  },
};

test.describe('the dialogs over a Запис', () => {
  for (const { code, name, close } of LANGUAGES) {
    test(`say which visit it is and who hears of it, and are left by «${close}»: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await mockBackend(
        ADMIN,
        routes({
          [DETAILS]: apiOk(
            details({
              services: [
                { serviceId: 'svc1', name: 'Стрижка', durationMinutes: 30, price: 300 },
                { serviceId: 'svc2', name: 'Укладка', durationMinutes: 15, price: 50 },
              ],
            }),
          ),
          [SLOTS]: slotsPage,
        }),
      );
      await openTheAppointment(page);
      const said = DIALOGS[code];

      for (const { status, texts } of [
        { status: 'CANCELLED', texts: [`${said.CANCELLED} ${said.app}`, said.reason] },
        { status: 'COMPLETED', texts: [said.COMPLETED] },
        { status: 'NO_SHOW', texts: [said.NO_SHOW] },
      ]) {
        await page.getByTestId(`appointment-action-${status}`).click();
        await expect(page.getByTestId('reason-message').locator('p')).toHaveText([
          `Maria Client · ${said.when} · Стрижка, Укладка`,
          ...texts,
        ]);
        await expect(page.getByTestId('reason-cancel')).toHaveText(close);
        await page.getByTestId('reason-cancel').click();
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      }

      await page.getByTestId('appointment-action-reschedule').click();
      await expect(page.getByTestId('reschedule-visit')).toHaveText(
        new RegExp(`^Maria Client · Стрижка, Укладка · ${said.length}$`),
      );
      await expect(page.getByTestId('reschedule-current')).toHaveText(said.now);
      await expect(page.getByTestId('reschedule-notice')).toHaveText(said.app);
      await expect(page.getByTestId('reschedule-reason')).toHaveAccessibleDescription(said.reason);
      await expect(page.getByTestId('reschedule-cancel')).toHaveText(close);
      await page.getByTestId('reschedule-cancel').click();
      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
    });
  }

  const walkIn = { clientId: null, clientStatus: null };
  const independent = { salonId: null, salonName: null };
  for (const { who, told, overrides } of [
    { who: 'a walk-in of a Салон', told: 'sms', overrides: walkIn },
    {
      who: 'a Клієнт of a Салон who has deleted his account',
      told: 'sms',
      overrides: { clientStatus: 'deleted' },
    },
    {
      who: 'a walk-in of a Незалежний майстер',
      told: 'none',
      overrides: { ...walkIn, ...independent },
    },
    {
      who: 'a Клієнт of a Незалежний майстер who has deleted his account, and his name with it',
      told: 'none',
      overrides: { clientStatus: 'deleted', clientName: '', ...independent },
    },
  ] as const) {
    test(`do not promise ${who} a notice in the app`, async ({ page, mockBackend }) => {
      await mockBackend(
        ADMIN,
        routes({ [DETAILS]: apiOk(details(overrides)), [SLOTS]: slotsPage }),
      );
      await openTheAppointment(page);
      const client = 'clientName' in overrides ? 'Видалений клієнт' : 'Maria Client';

      await page.getByTestId('appointment-action-CANCELLED').click();
      await expect(page.getByTestId('reason-message').locator('p')).toHaveText([
        `${client} · ${DIALOGS.uk.when} · Стрижка`,
        `${DIALOGS.uk.CANCELLED} ${DIALOGS.uk[told]}`,
        DIALOGS.uk.reason,
      ]);
      await page.getByTestId('reason-cancel').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

      await page.getByTestId('appointment-action-reschedule').click();
      await expect(page.getByTestId('reschedule-visit')).toHaveText(`${client} · Стрижка · 45 хв`);
      await expect(page.getByTestId('reschedule-notice')).toHaveText(DIALOGS.uk[told]);
    });
  }

  test('say over a Видалений Салон that a walk-in is told nothing', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({ [DETAILS]: apiOk(details({ ...walkIn, venueStatus: 'deleted' })) }),
    );
    await openTheAppointment(page);

    await page.getByTestId('appointment-action-CANCELLED').click();
    await expect(page.getByTestId('reason-message')).toContainText(DIALOGS.uk.none);
  });

  test('leave the reason and both buttons in reach of the longest text on a phone', async ({
    page,
    mockBackend,
  }) => {
    await page.addInitScript(() => localStorage.setItem('bookme.admin.language', 'ro'));
    await mockBackend(
      ADMIN,
      routes({
        [DETAILS]: apiOk(
          details({
            ...walkIn,
            clientName: 'Alexandra-Magdalena Constantinescu-Gheorghiu',
            services: ['Tunsoare și coafură', 'Vopsire pe toată lungimea', 'Tratament'].map(
              (name, i) => ({ serviceId: `svc${i}`, name, durationMinutes: 15, price: 100 }),
            ),
          }),
        ),
        [SLOTS]: slotsPage,
      }),
    );
    await openTheAppointment(page);

    // On the lower screen the dialog's text and the reason scroll; the buttons stay under them.
    for (const height of [844, 600]) {
      await page.setViewportSize({ width: 390, height });
      for (const { action, last, text, reason, buttons } of [
        {
          action: 'CANCELLED',
          last: DIALOGS.ro.reason,
          text: 'reason-message',
          reason: 'reason-input',
          buttons: ['reason-cancel', 'reason-confirm'],
        },
        {
          action: 'reschedule',
          last: DIALOGS.ro.sms,
          text: 'reschedule-notice',
          reason: 'reschedule-reason',
          buttons: ['reschedule-cancel', 'reschedule-confirm'],
        },
      ]) {
        await page.getByTestId(`appointment-action-${action}`).click();
        await expect(page.getByTestId(text)).toContainText(last);
        await page.getByTestId(reason).scrollIntoViewIfNeeded();
        for (const part of [reason, ...buttons]) {
          // A scroll may stop a part of a pixel short of the field's edge.
          await expect(page.getByTestId(part), `${part} at ${height}px`).toBeInViewport({
            ratio: 0.98,
          });
        }
        await expect
          .poll(() => page.getByRole('dialog').evaluate((it) => it.scrollWidth - it.clientWidth))
          .toBe(0);
        await page.getByTestId(buttons[0]).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
    }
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
    await expect(page.getByTestId('reschedule-day')).toHaveValue(dayFirst(DAY));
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

    await expect
      .poll(() => mock.bodies[RESCHEDULE])
      .toEqual([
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
    // First what is wrong, then the dialog's own word about the reason.
    await expectMarked(reason, /^Не більше 500 символів\. Причину видно/);
    await expect(reason).toHaveAccessibleName('Причина (необов’язково)');
    await expect(confirm).toBeDisabled();

    await paste(reason, 'Сторони домовились');
    await expectUnmarked(reason, DIALOGS.uk.reason);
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
      await page
        .locator('.p-dialog-header')
        .getByRole('button', { name: close, exact: true })
        .click();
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
    // Another day drops the question about the last one, also one that has not left yet.
    await expect.poll(() => asked).toEqual([DAY]);
    await fillDay(page.getByTestId('reschedule-day'), nextDay);

    await expect.poll(() => asked).toEqual([DAY, nextDay]);
    // A new day starts the choice over: nothing picked from the last one can be confirmed.
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();

    await page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }).click();
    await page.getByTestId('reschedule-confirm').click();

    await expect
      .poll(() => mock.bodies[RESCHEDULE])
      .toEqual([{ startDateTime: `${DAY}T11:00:00Z`, updatedAt: SEEN }]);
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

const slot = (page: Page, hour: string) =>
  page.getByTestId('reschedule-slot').filter({ hasText: hour });

const hourOf = (localTime: string, startAtUtc: string, status: string) => ({
  date: DAY,
  localTime,
  startAtUtc,
  utcOffset: '+03:00',
  status,
});

/** The same day read again: 14:00 is taken, or no hour any more; 15:00 has become free. */
const hoursNow = (taken: boolean) =>
  apiOk({
    timezone: 'Europe/Chisinau',
    slotOptions: [
      hourOf('09:00', START, 'available'),
      ...(taken ? [hourOf('14:00', `${DAY}T11:00:00Z`, 'booked')] : []),
      hourOf('15:00', `${DAY}T12:00:00Z`, 'available'),
    ],
  });

test.describe('an hour that has gone since the grid was read', () => {
  for (const { refusal, told, taken } of [
    {
      refusal: apiError(409, 'SLOT_UNAVAILABLE'),
      told: 'Цей слот уже зайнятий. Оберіть інший.',
      taken: true,
    },
    {
      refusal: apiError(400, 'OUTSIDE_WORKING_HOURS'),
      told: 'Цей час поза Робочим графіком Майстра.',
      taken: false,
    },
    {
      refusal: apiError(400, 'APPOINTMENT_IN_THE_PAST'),
      told: 'Перенести Запис у минуле не можна.',
      taken: false,
    },
  ]) {
    test(`is neither free nor picked after the refusal: ${told}`, async ({ page, mockBackend }) => {
      const hours = holdAfterFirst((_, call) => (call === 0 ? slotsPage : hoursNow(taken)));
      const mock = await mockBackend(
        ADMIN,
        routes({
          [SLOTS]: hours.respond,
          [RESCHEDULE]: inTurn(refusal, apiOk(details({ startTime: `${DAY}T12:00:00Z` }))),
        }),
      );
      await openTheAppointment(page);
      await page.getByTestId('appointment-action-reschedule').click();
      await slot(page, '14:00').click();
      await page.getByTestId('reschedule-reason').fill('Сторони домовились');
      await page.getByTestId('reschedule-confirm').click();

      // The old hours stay in sight while they are read again, and nothing can be done with them.
      await expect(toasts(page)).toHaveText([`Помилка ${told}`]);
      await expect.poll(() => hours.held.length).toBe(1);
      await expect(page.getByTestId('reschedule-cancel')).toBeEnabled();
      await expect(page.getByTestId('reschedule-slot')).toHaveCount(3);
      await expect(slot(page, '09:00')).toBeDisabled();
      await expect(slot(page, '14:00')).toBeDisabled();
      await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();

      await hours.held[0].release();

      await expect(slot(page, '15:00')).toBeEnabled();
      if (taken) {
        await expect(slot(page, '14:00')).toBeDisabled();
        await expect(slot(page, '14:00')).toHaveAttribute('aria-pressed', 'false');
      } else {
        await expect(slot(page, '14:00')).toHaveCount(0);
      }
      await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();
      await expect(page.getByTestId('reschedule-day')).toHaveValue(dayFirst(DAY));
      await expect(page.getByTestId('reschedule-reason')).toHaveValue('Сторони домовились');

      await slot(page, '15:00').click();
      await page.getByTestId('reschedule-confirm').click();

      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
      expect(mock.bodies[RESCHEDULE]).toEqual([
        { startDateTime: `${DAY}T11:00:00Z`, updatedAt: SEEN, reason: 'Сторони домовились' },
        { startDateTime: `${DAY}T12:00:00Z`, updatedAt: SEEN, reason: 'Сторони домовились' },
      ]);
      expect(hours.held, 'read once').toHaveLength(1);
      expect(mock.bodies[DETAILS], 'the Запис itself has not changed').toHaveLength(1);
    });
  }

  test('is not offered from the old hours when they could not be read again', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({
        [SLOTS]: inTurn(slotsPage, apiError(400, 'BAD_REQUEST'), slotsPage),
        [RESCHEDULE]: apiError(409, 'SLOT_UNAVAILABLE'),
      }),
    );
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    await slot(page, '14:00').click();
    await page.getByTestId('reschedule-confirm').click();

    await expect(page.getByTestId('reschedule-slots-failed')).toBeVisible();
    await expect(page.getByTestId('reschedule-slot')).toHaveCount(0);
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();

    // Another day is still to be had.
    await fillDay(page.getByTestId('reschedule-day'), '2026-09-26');
    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(page.getByTestId('reschedule-slots-failed')).toHaveCount(0);
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();
  });
});

/** Today in Chișinău for the specs of the day: two days before that of the Запис. */
const TODAY = '2026-09-23';
/** The last day `TODAY` can be booked up to, which only the backend knows. */
const LAST_DAY = '2027-09-23';

const dayField = (page: Page) => page.getByTestId('reschedule-day');
/** What stands in the place of the hours, by its reason. */
const noHours = (page: Page, reason: string) => page.getByTestId(`reschedule-slots-${reason}`);

/** Answers the hours of any day with `answer`; each day asked for lands in `asked`. */
const slotsAsked = (asked: string[], answer: (day: string) => MockResponse = () => slotsPage) => ({
  [SLOTS]: (url: URL) => {
    const day = url.searchParams.get('date') ?? '';
    asked.push(day);
    return answer(day);
  },
});

const daySlots = (...slotOptions: ReturnType<typeof hourOf>[]) =>
  apiOk({ timezone: 'Europe/Chisinau', slotOptions });

test.describe('the day of a move', () => {
  test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(`${TODAY}T09:00:00Z`)));

  for (const { language, passed, tooFar } of [
    {
      language: 'Українська',
      passed: 'Цей день уже минув.',
      tooFar: 'Записи приймають до 23 вер. 2027 р. включно.',
    },
    {
      language: 'Русский',
      passed: 'Этот день уже прошёл.',
      tooFar: 'Записи принимают до 23 сент. 2027 г. включительно.',
    },
    {
      language: 'Română',
      passed: 'Această zi a trecut deja.',
      tooFar: 'Programările se acceptă până la 23 sept. 2027 inclusiv.',
    },
  ]) {
    test(`says itself that it has passed or is too far ahead: ${language}`, async ({
      page,
      mockBackend,
    }) => {
      const asked: string[] = [];
      const refusal = apiError(400, 'BOOKING_DATE_TOO_FAR', 'Too far', { maxDate: LAST_DAY });
      await mockBackend(
        ADMIN,
        routes(slotsAsked(asked, (day) => (day > LAST_DAY ? refusal : slotsPage))),
      );
      await openTheAppointment(page);
      await switchLanguage(page, language);
      await page.getByTestId('appointment-action-reschedule').click();
      await expect(slot(page, '14:00')).toBeEnabled();

      await fillDay(dayField(page), '2026-09-22');
      await expect(noHours(page, 'passed')).toHaveText(passed);
      await expect(dayField(page)).toHaveAccessibleDescription(new RegExp(passed));
      await expect(page.getByTestId('reschedule-slot')).toHaveCount(0);

      await fillDay(dayField(page), '2027-09-24');
      await expect(noHours(page, 'tooFar')).toHaveText(tooFar);
      await expect(page.getByTestId('reschedule-slot')).toHaveCount(0);

      // Neither is a failure: there is no toast, and asking again would answer the same.
      await expect(toasts(page)).toHaveCount(0);
      await expect(page.getByTestId('reschedule-slots-retry')).toHaveCount(0);
      expect(asked, 'the passed day is not asked for').toEqual([DAY, '2027-09-24']);
    });
  }

  test('is today for a Запис whose own day has passed', async ({ page, mockBackend }) => {
    const asked: string[] = [];
    const past = { startTime: '2026-09-20T06:00:00Z', endTime: '2026-09-20T06:45:00Z' };
    await mockBackend(
      ADMIN,
      routes({
        [SALON_LIST]: listOf([appointment(past)]),
        [DETAILS]: apiOk(details(past)),
        ...slotsAsked(asked),
      }),
    );
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();

    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(dayField(page)).toHaveValue(dayFirst(TODAY));
    await expect(page.getByTestId('reschedule-current')).toContainText('20 вер. 2026');
    expect(asked).toEqual([TODAY]);
  });

  test('is the new today in a tab left open past midnight', async ({ page, mockBackend }) => {
    const asked: string[] = [];
    await mockBackend(ADMIN, routes(slotsAsked(asked)));
    await openTheAppointment(page);
    const reschedule = page.getByTestId('appointment-action-reschedule');
    await reschedule.click();
    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(dayField(page)).toHaveValue(dayFirst(DAY));
    await page.getByTestId('reschedule-cancel').click();
    await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);

    // 00:30 of the 26th in Chișinău: the day of the Запис is over.
    await page.clock.setFixedTime(new Date(`${DAY}T21:30:00Z`));
    await reschedule.click();

    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(dayField(page)).toHaveValue('26.09.2026');
    expect(asked).toEqual([DAY, '2026-09-26']);

    // And the calendar offers nothing before it.
    await openCalendar(dayField(page));
    await expect(focusedDay(page)).toHaveText('субота, 26 вересня 2026 р.');
    await page.keyboard.press('ArrowLeft');
    await expect(focusedDay(page)).toHaveText('субота, 26 вересня 2026 р.');
  });

  test('can be asked for again after its hours were not read', async ({ page, mockBackend }) => {
    const asked: string[] = [];
    const answers = inTurn(apiError(500, 'INTERNAL_SERVER_ERROR'), slotsPage);
    await mockBackend(ADMIN, routes(slotsAsked(asked, answers)));
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();

    await expect(noHours(page, 'failed')).toHaveText(
      'Не вдалося прочитати вільні слоти цього дня.',
    );
    const retry = page.getByTestId('reschedule-slots-retry');
    await expect(retry).toHaveAccessibleName('Спробувати ще раз');
    await pressEnter(retry);

    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(noHours(page, 'failed')).toHaveCount(0);
    await expect(dayField(page)).toBeFocused();
    expect(asked).toEqual([DAY, DAY]);
  });

  test('has nothing to ask again when the Запис itself is gone', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, routes({ [SLOTS]: apiError(404, 'NOT_FOUND') }));
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();

    await expect(noHours(page, 'gone')).toHaveText('Не знайдено.');
    await expect(page.getByTestId('reschedule-slots-retry')).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(0);
  });

  test('comes back into a field that was emptied, and its hours stay', async ({
    page,
    mockBackend,
  }) => {
    const other = '2026-09-26';
    const asked: string[] = [];
    await mockBackend(ADMIN, routes(slotsAsked(asked)));
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(dayField(page)).toBeFocused();
    await fillDay(dayField(page), other);
    await expect.poll(() => asked).toEqual([DAY, other]);
    await slot(page, '14:00').click();

    await dayField(page).fill('');
    await expect(dayField(page)).toHaveValue('');
    // Until something else is pressed: the hours are of the day in sight again.
    await slot(page, '14:00').click();
    await expect(dayField(page)).toHaveValue(dayFirst(other));
    await expect(slot(page, '14:00')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reschedule-confirm')).toBeEnabled();
    expect(asked, 'the day itself has not changed').toEqual([DAY, other]);
  });

  test('can be typed key by key after a Backspace', async ({ page, mockBackend }) => {
    const asked: string[] = [];
    await mockBackend(ADMIN, routes(slotsAsked(asked)));
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    await expect(slot(page, '14:00')).toBeEnabled();
    // Once the dialog has opened, it puts the focus there itself. Before that a key would be lost.
    await expect(dayField(page)).toBeFocused();

    // At the pace of a person: a burst of keys would be over before the screen has redrawn once.
    await page.keyboard.press('End');
    for (let left = DAY.length; left > 0; left--) {
      await page.keyboard.press('Backspace');
    }
    await page.keyboard.type('31.10.2026', { delay: 40 });

    // Its hours are there without a key more: they are what the day is typed for.
    await expect.poll(() => asked).toEqual([DAY, '2026-10-31']);
    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(dayField(page)).toHaveValue('31.10.2026');
    await expect(toasts(page)).toHaveCount(0);

    // Left with the year only begun, the field shows the day the hours are of again.
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(dayField(page)).toHaveValue('31.10.20');
    await expect(slot(page, '14:00')).toBeEnabled();
    await slot(page, '14:00').click();
    await expect(dayField(page)).toHaveValue('31.10.2026');
    await expect(slot(page, '14:00')).toHaveAttribute('aria-pressed', 'true');
    expect(asked).toEqual([DAY, '2026-10-31']);
  });

  test('is picked in a calendar that opens on demand only, and an Escape shuts the calendar alone', async ({
    page,
    mockBackend,
  }) => {
    const asked: string[] = [];
    await mockBackend(ADMIN, routes(slotsAsked(asked)));
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    const dialog = page.getByTestId('reschedule-dialog');
    await expect(slot(page, '14:00')).toBeEnabled();
    await expect(dayField(page)).toBeFocused();
    await expect(calendarOf(page)).toHaveCount(0);

    await openCalendar(dayField(page));
    await page.keyboard.press('Escape');
    await expect(calendarOf(page)).toHaveCount(0);
    await expect(dayField(page)).toBeFocused();
    await expect(dialog).toBeVisible();

    // With the focus back in the field while the calendar is still open.
    await openCalendar(dayField(page));
    await dayField(page).click();
    await page.keyboard.press('Escape');
    await expect(calendarOf(page)).toHaveCount(0);
    await expect(dialog).toBeVisible();

    await openCalendar(dayField(page));
    await expect(focusedDay(page)).toHaveText('пʼятниця, 25 вересня 2026 р.');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(dayField(page)).toHaveValue('26.09.2026');
    await expect(dayField(page)).toBeFocused();
    await expect.poll(() => asked).toEqual([DAY, '2026-09-26']);

    // With no calendar to shut, it is the dialog's.
    await expect(calendarOf(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});

test.describe('the hours of a day to move to', () => {
  test('mark the one the Запис stands on, and offer those beside it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(
      ADMIN,
      routes({
        // Written without the milliseconds the Запис has: the same instant all the same.
        [DETAILS]: apiOk(details({ startTime: `${DAY}T06:00:00.000Z` })),
        [SLOTS]: daySlots(
          hourOf('08:45', `${DAY}T05:45:00Z`, 'available'),
          hourOf('09:00', START, 'available'),
          hourOf('09:15', `${DAY}T06:15:00Z`, 'available'),
        ),
        [RESCHEDULE]: apiOk(details({ startTime: `${DAY}T06:15:00Z` })),
      }),
    );
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();

    await expect(page.getByRole('button', { name: '09:00, зараз', exact: true })).toBeDisabled();
    await expect(slot(page, '09:00').getByText('зараз')).toBeVisible();
    await expect(page.getByRole('button', { name: '08:45', exact: true })).toBeEnabled();
    await expect(page.getByTestId('reschedule-legend')).toHaveCount(0);

    await page.getByRole('button', { name: '09:15', exact: true }).click();
    await page.getByTestId('reschedule-confirm').click();

    await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
    expect(mock.bodies[RESCHEDULE]).toEqual([
      { startDateTime: `${DAY}T06:15:00Z`, updatedAt: SEEN },
    ]);
  });

  test('say why each grey one cannot be picked, in sight and by name', async ({
    page,
    mockBackend,
  }) => {
    const free = '2026-09-26';
    const grey = daySlots(
      hourOf('10:00', `${DAY}T07:00:00Z`, 'available'),
      hourOf('10:15', `${DAY}T07:15:00Z`, 'too_short'),
      hourOf('11:00', `${DAY}T08:00:00Z`, 'booked'),
    );
    const allFree = daySlots(hourOf('10:00', `${free}T07:00:00Z`, 'available'));
    await mockBackend(ADMIN, routes(slotsAsked([], (day) => (day === free ? allFree : grey))));
    await openTheAppointment(page);

    for (const { language, names, legend } of [
      {
        language: 'Українська',
        names: ['10:15, замало часу', '11:00, зайнято'],
        legend: [
          'Закреслені години зайняті.',
          'Сірі незакреслені: до наступного Запису замало часу для цього візиту (45 хв).',
        ],
      },
      {
        language: 'Русский',
        names: ['10:15, мало времени', '11:00, занято'],
        legend: [
          'Зачёркнутые часы заняты.',
          'Серые незачёркнутые: до следующей Записи мало времени для этого визита (45 мин).',
        ],
      },
      {
        language: 'Română',
        names: ['10:15, prea puțin timp', '11:00, ocupat'],
        legend: [
          'Orele tăiate sunt ocupate.',
          'Cele gri netăiate: până la următoarea Programare e prea puțin timp pentru această vizită (45 min).',
        ],
      },
    ]) {
      await switchLanguage(page, language);
      await page.getByTestId('appointment-action-reschedule').click();

      await expect(page.getByRole('button', { name: '10:00', exact: true })).toBeEnabled();
      for (const name of names) {
        await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
      }
      await expect(page.getByTestId('reschedule-legend').locator('p')).toHaveText(legend);

      await fillDay(dayField(page), free);
      await expect(page.getByTestId('reschedule-slot')).toHaveCount(1);
      await expect(page.getByTestId('reschedule-legend')).toHaveCount(0);
      await page.getByTestId('reschedule-cancel').click();
      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
    }
  });

  test('stand still when one of them is picked', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, routes({ [SLOTS]: slotsPage }));
    await openTheAppointment(page);
    await page.getByTestId('appointment-action-reschedule').click();
    const slots = page.getByTestId('reschedule-slot');
    await expect(slots).toHaveCount(3);
    // Of the grid, not of the window: the dialog may still be opening.
    const places = () =>
      slots.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = node as HTMLElement;
          return [offsetLeft, offsetTop, offsetWidth, offsetHeight];
        }),
      );
    await page.evaluate(() => document.fonts.ready);
    const before = await places();

    await slot(page, '14:00').click();
    await expect(slot(page, '14:00')).toHaveAttribute('aria-pressed', 'true');

    expect(await places()).toEqual(before);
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
    COMPLETED: 'Візит позначено як завершений.',
    NO_SHOW: 'Візит позначено як «не з’явився».',
    moved: 'Запис перенесено на 25 вер. 2026 р., 15:00.',
  },
  ru: {
    CANCELLED: 'Запись отменена.',
    COMPLETED: 'Визит отмечен как завершённый.',
    NO_SHOW: 'Визит отмечен как «не явился».',
    moved: 'Запись перенесена на 25 сент. 2026 г., 15:00.',
  },
  ro: {
    CANCELLED: 'Programarea a fost anulată.',
    COMPLETED: 'Vizita a fost marcată ca finalizată.',
    NO_SHOW: 'Vizita a fost marcată ca neprezentare.',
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

  test('leaves its details saying that the Клієнт and the venue are Заблоковані', async ({
    page,
    mockBackend,
  }) => {
    const blocked = { ...TBILISI, clientStatus: 'blocked', venueStatus: 'blocked' };
    await mockBackend(
      ADMIN,
      routes({
        [DETAILS]: apiOk(details(blocked)),
        [SLOTS]: slotInTbilisi,
        [RESCHEDULE]: apiOk(details({ ...blocked, startTime: MOVED })),
        [STATUS]: (_, body) => apiOk(details({ ...blocked, ...(body as object) })),
      }),
    );
    const expectBothSaid = async (): Promise<void> => {
      for (const who of ['client', 'salon']) {
        await expect(page.getByTestId(`appointment-details-${who}-state`)).toHaveText(
          'Заблокований',
        );
      }
    };
    await openTheAppointment(page);
    await expectBothSaid();

    await page.getByTestId('appointment-action-reschedule').click();
    await page.getByTestId('reschedule-slot').click();
    await page.getByTestId('reschedule-confirm').click();
    await expect(page.getByTestId('appointment-details-when')).toContainText('15:00');
    await expectBothSaid();

    for (const [status, words] of [
      ['CANCELLED', 'Скасовано'],
      ['COMPLETED', 'Завершено'],
      ['NO_SHOW', 'Не з’явився'],
    ]) {
      // The mock's list holds the Запис booked again.
      await page.reload();
      await page.getByTestId('appointment-row').first().click();
      await page.getByTestId(`appointment-action-${status}`).click();
      await page.getByTestId('reason-input').fill('Салон не відповідає');
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('appointment-details-status')).toHaveText(words);
      await expectBothSaid();
    }
  });
});

const CLOSED = 'Запис уже закритий — діяти над ним не можна.';

/** As many Записи as asked for, `a1` first, each answering for itself. */
const several = (count: number, own: (index: number) => object = () => ({})) => {
  const ids = Array.from({ length: count }, (_, index) => `a${index + 1}`);
  const rows = ids.map((appointmentId, index) =>
    appointment({
      appointmentId,
      venueName: 'Beauty Lab',
      timezone: 'Europe/Chisinau',
      ...own(index),
    }),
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
  {
    name: 'a day of /appointments',
    path: `/appointments?date=${DAY}`,
    routesOf: (rows) => ({
      'GET /admin/salons': NOBODY,
      'GET /admin/masters': NOBODY,
      'GET /admin/clients': NOBODY,
      'GET /admin/appointments/day': apiOk({
        run: null,
        result: {
          runId: 'r1',
          date: DAY,
          builtAt: SEEN,
          timeZone: 'Europe/Chisinau',
          scannedItems: 5,
          items: rows,
        },
      }),
    }),
  },
];

test.describe('a visit that has not begun', () => {
  /** The evening before it, in Chișinău. */
  const BEFORE = '2026-09-24T18:00:00Z';

  for (const { name, path, routesOf } of LISTS) {
    test(`cannot be closed yet, and the panel says from when it can: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.clock.setFixedTime(new Date(BEFORE));
      const { rows, answers } = several(1);
      await mockBackend(ADMIN, routes({ ...routesOf(rows), ...answers }));
      await signIn(page, ADMIN, path);
      await page.getByTestId('appointment-row').click();
      await expect(page.getByTestId('appointment-actions')).toBeVisible();

      for (const { code, name: language } of LANGUAGES) {
        await switchLanguage(page, language);
        await expectNotBegun(page, code);
      }
    });
  }

  test('says nothing of it over a Видалений Салон, where it is only ever cancelled', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date(BEFORE));
    await mockBackend(ADMIN, routes({ [DETAILS]: apiOk(details({ venueStatus: 'deleted' })) }));
    await openTheAppointment(page);

    await expectOnlyCancellation(page);
  });

  /** Opens the Запис before its visit, which then begins under the open details. */
  const openBeforeItBegins = async (page: Page): Promise<void> => {
    await page.clock.setFixedTime(new Date(BEFORE));
    await openTheAppointment(page);
    await expectNotBegun(page);
    await page.clock.setFixedTime(new Date(START));
  };

  for (const { answer, action, refusal, reread } of [
    {
      answer: 'a refused cancellation',
      action: 'CANCELLED',
      refusal: apiError(400, 'BAD_REQUEST'),
      reread: null,
    },
    {
      answer: 'a refused move',
      action: 'reschedule',
      refusal: apiError(400, 'BAD_REQUEST'),
      reread: null,
    },
    {
      answer: 'a refusal after which it is read anew',
      action: 'CANCELLED',
      refusal: apiError(409, 'EDIT_CONFLICT'),
      reread: apiOk(details({ updatedAt: '2026-09-25T05:59:00.000Z' })),
    },
    {
      answer: 'a refusal after which it could not be read anew',
      action: 'CANCELLED',
      refusal: apiError(409, 'EDIT_CONFLICT'),
      reread: apiError(500, 'INTERNAL_SERVER_ERROR'),
    },
  ]) {
    test(`can be closed after ${answer}, if it has begun under its open details`, async ({
      page,
      mockBackend,
    }) => {
      const held = holdResponse(refusal);
      const mock = await mockBackend(
        ADMIN,
        routes({
          [DETAILS]: inTurn(apiOk(details()), ...(reread ? [reread] : [])),
          [SLOTS]: slotsPage,
          [STATUS]: held.respond,
          [RESCHEDULE]: held.respond,
        }),
      );
      await openBeforeItBegins(page);
      await confirmAction(page, action);
      await held.requested;
      // Not by itself, and not by the press: the clock is read with the answer.
      await expectNotBegun(page);

      await held.release();

      await expectEveryAction(page);
      await expect(toasts(page)).toHaveCount(1);
      const reason = action === 'reschedule' ? 'reschedule-reason' : 'reason-input';
      await expect(page.getByTestId(reason)).toHaveValue('Салон не відповідає');
      expect(mock.bodies[DETAILS]).toHaveLength(reread ? 2 : 1);
    });
  }

  test('can be closed once it is opened again, if it has begun meanwhile', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes());
    await openBeforeItBegins(page);

    await page.getByTestId('appointment-row').click();
    await expect(page.getByTestId('appointment-details')).toHaveCount(0);
    await page.getByTestId('appointment-row').click();

    await expectEveryAction(page);
  });

  for (const { when, now } of [
    { when: 'at its very start', now: START },
    { when: 'while it runs', now: NOW },
    { when: 'three days after its end', now: '2026-09-28T06:45:00Z' },
  ]) {
    test(`is one no more ${when}: every action stands`, async ({ page, mockBackend }) => {
      await page.clock.setFixedTime(new Date(now));
      await mockBackend(ADMIN, routes());
      await openTheAppointment(page);

      await expectEveryAction(page);
    });
  }

  for (const { code, name } of LANGUAGES) {
    test(`is told by the same sentence if the backend refuses to close it: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      // The clock of this browser is ahead of the backend's.
      const mock = await mockBackend(
        ADMIN,
        routes({
          [STATUS]: apiError(
            409,
            'APPOINTMENT_NOT_EDITABLE',
            'This appointment cannot be changed this way',
            { reason: 'NOT_STARTED' },
          ),
        }),
      );
      await openTheAppointment(page);
      await confirmAction(page, 'COMPLETED');

      const mistake = { uk: 'Помилка', ru: 'Ошибка', ro: 'Eroare' }[code];
      await expect(toasts(page)).toHaveText([`${mistake} ${NOT_BEGUN[code]}`]);
      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(page.getByTestId('reason-input')).toHaveValue('Салон не відповідає');
      expect(mock.bodies[DETAILS], 'nothing has changed that could be read anew').toHaveLength(1);
    });
  }

  test('once another has moved it ahead, is no longer offered to be closed, nor in the dialog', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({
        [DETAILS]: inTurn(apiOk(details()), apiOk(details(MOVED_ELSEWHERE))),
        [STATUS]: apiError(409, 'EDIT_CONFLICT'),
      }),
    );
    await openTheAppointment(page);
    await expectEveryAction(page);
    await confirmAction(page, 'COMPLETED');

    await expect(toasts(page)).toHaveText([`Помилка ${SHOWN_NOW}`]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectNotBegun(page);
    await expect(page.locator('app-appointment-actions')).toBeFocused();
  });
});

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
    const move = async (hour: string) => {
      await pressEnter(reschedule);
      await expect(page.getByTestId('reschedule-day')).toBeFocused();
      await pressEnter(page.getByTestId('reschedule-slot').filter({ hasText: hour }));
      await pressEnter(page.getByTestId('reschedule-confirm'));
    };

    await move('14:00');
    await expect(reschedule).toBeFocused();

    status = 'COMPLETED';
    // The Запис stands on 14:00 by now.
    await move('09:00');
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

test.describe('a Запис that goes to another place of its list', () => {
  // Wide enough for the headings of the table to stay in view over its rows.
  test.use({ viewport: { width: 1440, height: 800 } });

  /** What tells the row of `a1` from the others on every list. */
  const ONE = { masterName: 'Ana Rusu' };
  /** More than the window holds, five minutes apart: `a1` at 09:00, and all before 14:00. */
  const { rows, answers } = several(30, (index) => ({
    startTime: new Date(Date.parse(START) + index * 5 * 60_000).toISOString(),
  }));

  const openRow = (page: Page) =>
    page.getByTestId('appointment-row').filter({ has: page.locator('[aria-expanded="true"]') });
  /** `a1` is at `place` of the list now, and on the screen with all of its details. */
  const expectShownAt = async (page: Page, place: number): Promise<void> => {
    await expect(page.getByTestId('appointment-row').nth(place)).toContainText(ONE.masterName);
    await expect(openRow(page)).toContainText(ONE.masterName);
    await expect(page.getByTestId('appointment-actions')).toBeVisible();
    await expect(openRow(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('appointment-details')).toBeInViewport({ ratio: 1 });
    // Not under the headings, which stay over the rows.
    const headings = (await page.locator('.appointments-table > thead').boundingBox())!;
    const row = (await openRow(page).boundingBox())!;
    expect(row.y).toBeGreaterThanOrEqual(headings.y + headings.height);
  };

  const [card, client, platform] = LISTS;
  for (const { name, path, routesOf, from, to } of [
    { ...card, from: 0, to: 29 },
    { ...client, from: 29, to: 0 },
    { ...platform, from: 0, to: 29 },
  ]) {
    const list = [{ ...rows[0], ...ONE }, ...rows.slice(1)];
    const routesWith = (extra: MockRoutes): MockRoutes =>
      routes({
        ...routesOf(from === 0 ? list : [...list].reverse()),
        ...answers,
        [DETAILS]: apiOk(details(ONE)),
        [SLOTS]: slotsPage,
        ...extra,
      });

    test(`is on the screen there once moved, with the focus on «Перенести»: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(
        ADMIN,
        routesWith({ [RESCHEDULE]: apiOk(details({ ...ONE, startTime: MOVED })) }),
      );
      await signIn(page, ADMIN, path);
      await toggles(page).nth(from).press('Enter');
      await pressEnter(page.getByTestId('appointment-action-reschedule'));
      await pressEnter(slot(page, '14:00'));
      await pressEnter(page.getByTestId('reschedule-confirm'));

      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
      await expect(page.getByTestId('appointment-action-reschedule')).toBeFocused();
      await expectShownAt(page, to);
    });

    test(`takes the dialog open over it along, with the focus in it: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(
        ADMIN,
        routesWith({
          [DETAILS]: inTurn(
            apiOk(details(ONE)),
            apiOk(details({ ...ONE, ...MOVED_ELSEWHERE })),
          ),
          [STATUS]: apiError(409, 'EDIT_CONFLICT'),
        }),
      );
      await signIn(page, ADMIN, path);
      await toggles(page).nth(from).press('Enter');
      await pressEnter(page.getByTestId('appointment-action-CANCELLED'));
      const reason = page.getByTestId('reason-input');
      await expect(reason).toBeFocused();
      await page.keyboard.insertText('Салон не відповідає');
      await pressEnter(page.getByTestId('reason-confirm'));

      await expect(toasts(page)).toHaveText([`Помилка ${SHOWN_NOW}`]);
      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(reason).toBeFocused();
      await expect(reason).toHaveValue('Салон не відповідає');
      await page.keyboard.press('Escape');

      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByTestId('appointment-action-CANCELLED')).toBeFocused();
      await expectShownAt(page, to);
    });

    test(`is on the screen there once unfolded, if another has moved it: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(
        ADMIN,
        routesWith({ [DETAILS]: apiOk(details({ ...ONE, ...MOVED_ELSEWHERE })) }),
      );
      await signIn(page, ADMIN, path);
      await toggles(page).nth(from).press('Enter');

      await expectShownAt(page, to);
      await expect(openRow(page).getByTestId('appointment-row-toggle')).toBeFocused();
    });
  }
});

/** The clock of the Запис once somebody else has changed it. */
const CHANGED_AT = '2026-09-23T08:59:00.000Z';
/** The Запис as the business has moved it meanwhile: to 17:00 of another day. */
const MOVED_ELSEWHERE = {
  startTime: '2026-09-30T14:00:00Z',
  endTime: '2026-09-30T14:45:00Z',
  updatedAt: CHANGED_AT,
};
const NOW_AT = '30 вер. 2026 р., 17:00';
const SHOWN_NOW = 'Запис тим часом змінився. Тепер показано його теперішній стан.';

/** One Запис on each list, which another has changed since the list was read. */
const changedOn = (routesOf: (rows: unknown[]) => MockRoutes, extra: MockRoutes): MockRoutes =>
  routes({
    ...routesOf([appointment({ venueName: 'Beauty Lab', timezone: 'Europe/Chisinau' })]),
    ...extra,
  });

/** Confirms an action over the open Запис, with a reason. */
const confirmAction = async (page: Page, action: string): Promise<void> => {
  await page.getByTestId(`appointment-action-${action}`).click();
  if (action === 'reschedule') {
    await slot(page, '14:00').click();
    await page.getByTestId('reschedule-reason').fill('Салон не відповідає');
    await page.getByTestId('reschedule-confirm').click();
  } else {
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();
  }
};

test.describe('a Запис that has changed since it was opened', () => {
  for (const { name, path, routesOf } of LISTS) {
    test(`is shown as it is after one refusal, and the next try goes through: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const days: (string | null)[] = [];
      const mock = await mockBackend(
        ADMIN,
        changedOn(routesOf, {
          [DETAILS]: inTurn(apiOk(details()), apiOk(details(MOVED_ELSEWHERE))),
          [SLOTS]: (url) => {
            days.push(url.searchParams.get('date'));
            return slotsPage;
          },
          [RESCHEDULE]: inTurn(
            apiError(409, 'EDIT_CONFLICT'),
            apiOk(details({ startTime: MOVED, endTime: `${DAY}T11:45:00Z` })),
          ),
        }),
      );
      await signIn(page, ADMIN, path);
      await page.getByTestId('appointment-row').click();
      await confirmAction(page, 'reschedule');

      await expect(toasts(page)).toHaveText([`Помилка ${SHOWN_NOW}`]);
      await expect(page.getByTestId('reschedule-current')).toHaveText(`Зараз: ${NOW_AT}`);
      await expect(page.getByTestId('appointment-details-when')).toContainText(NOW_AT);
      await expect(page.getByTestId('appointment-row-when')).toHaveText(NOW_AT);
      // What was chosen and typed stands, on the day in sight, whose hours are read again.
      await expect.poll(() => days).toEqual([DAY, DAY]);
      await expect(page.getByTestId('reschedule-day')).toHaveValue(dayFirst(DAY));
      await expect(slot(page, '14:00')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('reschedule-reason')).toHaveValue('Салон не відповідає');

      await page.getByTestId('reschedule-confirm').click();

      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
      await expect(page.getByTestId('appointment-row-when')).toContainText('14:00');
      expect((mock.bodies[RESCHEDULE] as { updatedAt: string }[]).map((b) => b.updatedAt)).toEqual([
        SEEN,
        CHANGED_AT,
      ]);
      expect(mock.bodies[DETAILS], 'read once after the refusal').toHaveLength(2);
      // The focus goes back past the fresh details to the button that opened the dialog.
      await expect(page.getByTestId('appointment-action-reschedule')).toBeFocused();
    });

    test(`cancelled by another, it is so in its row and details, without its dialog: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(
        ADMIN,
        changedOn(routesOf, {
          [DETAILS]: inTurn(
            apiOk(details()),
            apiOk(details({ status: 'CANCELLED', updatedAt: CHANGED_AT })),
          ),
          [STATUS]: apiError(409, 'APPOINTMENT_ALREADY_CANCELLED'),
        }),
      );
      await signIn(page, ADMIN, path);
      await page.getByTestId('appointment-row').click();
      await confirmAction(page, 'CANCELLED');

      await expect(toasts(page)).toHaveText(['Помилка Запис уже скасовано.']);
      await expect(page.getByTestId('appointment-row-status')).toHaveText('Скасовано');
      await expect(page.getByTestId('appointment-details-status')).toHaveText('Скасовано');
      await expect(page.getByTestId('appointment-actions')).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(focusedInDetails(page)).toHaveText(CLOSED);
    });

    test(`corrects its row once it is unfolded: ${name}`, async ({ page, mockBackend }) => {
      await mockBackend(
        ADMIN,
        changedOn(routesOf, {
          [DETAILS]: apiOk(details({ ...MOVED_ELSEWHERE, status: 'COMPLETED' })),
        }),
      );
      await signIn(page, ADMIN, path);
      await expect(page.getByTestId('appointment-row-when')).toContainText('09:00');

      await page.getByTestId('appointment-row').click();

      await expect(page.getByTestId('appointment-row-when')).toHaveText(NOW_AT);
      await expect(page.getByTestId('appointment-row-status')).toHaveText('Завершено');
      await expect(page.getByTestId('appointment-details-when')).toContainText(NOW_AT);
    });
  }

  for (const { action, refusal, told, status, shown } of [
    {
      action: 'COMPLETED',
      refusal: apiError(409, 'APPOINTMENT_STATUS_TRANSITION_NOT_ALLOWED'),
      told: 'Запис уже закритий — змінити його статус не можна.',
      status: 'CANCELLED',
      shown: 'Скасовано',
    },
    {
      action: 'CANCELLED',
      refusal: apiError(400, 'APPOINTMENT_NOT_CANCELLABLE'),
      told: 'Скасувати можна лише заброньований Запис.',
      status: 'NO_SHOW',
      shown: 'Не з’явився',
    },
    {
      action: 'reschedule',
      refusal: apiError(400, 'APPOINTMENT_NOT_RESCHEDULABLE'),
      told: 'Перенести можна лише заброньований Запис.',
      status: 'COMPLETED',
      shown: 'Завершено',
    },
  ]) {
    test(`${shown} by another, it closes the dialog of ${action}`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(
        ADMIN,
        routes({
          [DETAILS]: inTurn(apiOk(details()), apiOk(details({ status, updatedAt: CHANGED_AT }))),
          [SLOTS]: slotsPage,
          [STATUS]: refusal,
          [RESCHEDULE]: refusal,
        }),
      );
      await openTheAppointment(page);
      await confirmAction(page, action);

      await expect(toasts(page)).toHaveText([`Помилка ${told}`]);
      await expect(page.getByTestId('appointment-row-status')).toHaveText(shown);
      await expect(page.getByTestId('appointment-details-status')).toHaveText(shown);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(focusedInDetails(page)).toHaveText(CLOSED);
      expect(mock.bodies[SLOTS] ?? [], 'no hours for a closed Запис').toHaveLength(
        action === 'reschedule' ? 1 : 0,
      );
    });
  }

  for (const { code, name } of LANGUAGES) {
    test(`is told in ${name}, with no word of reloading`, async ({ page, mockBackend }) => {
      const told = {
        uk: [`Помилка ${SHOWN_NOW}`, 'Помилка Запис уже скасовано.'],
        ru: [
          'Ошибка Запись тем временем изменилась. Теперь показано её текущее состояние.',
          'Ошибка Запись уже отменена.',
        ],
        ro: [
          'Eroare Programarea s-a schimbat între timp. Acum este afișată starea ei actuală.',
          'Eroare Programarea este deja anulată.',
        ],
      }[code];
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await mockBackend(
        ADMIN,
        routes({
          [DETAILS]: inTurn(
            apiOk(details()),
            apiOk(details({ updatedAt: CHANGED_AT })),
            apiOk(details({ status: 'CANCELLED', updatedAt: CHANGED_AT })),
          ),
          [STATUS]: inTurn(
            apiError(409, 'EDIT_CONFLICT'),
            apiError(409, 'APPOINTMENT_ALREADY_CANCELLED'),
          ),
        }),
      );
      await openTheAppointment(page);
      await confirmAction(page, 'CANCELLED');
      await expect(toasts(page)).toHaveText([told[0]]);
      await expect(page.getByTestId('reason-input')).toHaveValue('Салон не відповідає');

      await page.getByTestId('reason-confirm').click();

      await expect(toasts(page)).toHaveText(told);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    });
  }

  test('holds the action back until it has been read, and says nothing of it if it was not', async ({
    page,
    mockBackend,
  }) => {
    const reads = holdAfterFirst((_, call) =>
      call === 0 ? apiOk(details()) : apiError(500, 'INTERNAL_SERVER_ERROR'),
    );
    const mock = await mockBackend(
      ADMIN,
      routes({ [DETAILS]: reads.respond, [STATUS]: apiError(409, 'EDIT_CONFLICT') }),
    );
    await openTheAppointment(page);
    await confirmAction(page, 'CANCELLED');
    await expect.poll(() => reads.held.length).toBe(1);

    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await page.getByTestId('reason-confirm').dispatchEvent('click');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    expect(await toasts(page).count(), 'not worded before the read').toBe(0);

    await reads.held[0].release();

    await expect(toasts(page)).toHaveText([
      'Помилка Дані змінились. Перезавантажте форму й спробуйте ще раз.',
    ]);
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await expect(page.getByTestId('reason-input')).toHaveValue('Салон не відповідає');
    await expect(page.getByTestId('appointment-row-status')).toHaveText('Заброньовано');
    await expect(page.getByTestId('appointment-actions')).toBeVisible();
    expect(mock.bodies[STATUS]).toEqual([
      { status: 'CANCELLED', updatedAt: SEEN, reason: 'Салон не відповідає' },
    ]);
    expect(reads.held, 'and not read a second time').toHaveLength(1);
  });

  const VENUE_GONE = apiOk(details({ venueStatus: 'deleted', updatedAt: CHANGED_AT }));
  for (const action of ['COMPLETED', 'NO_SHOW', 'reschedule']) {
    test(`over a Салон Видалений meanwhile, the dialog of ${action} closes`, async ({
      page,
      mockBackend,
    }) => {
      const refusal = apiError(409, 'SALON_DELETED');
      const mock = await mockBackend(
        ADMIN,
        routes({
          [DETAILS]: inTurn(apiOk(details()), VENUE_GONE),
          [SLOTS]: slotsPage,
          [STATUS]: refusal,
          [RESCHEDULE]: refusal,
        }),
      );
      await openTheAppointment(page);
      await confirmAction(page, action);

      await expect(toasts(page)).toHaveText(['Помилка Салон видалено — змінювати його не можна.']);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expectOnlyCancellation(page);
      await expect(page.locator('app-appointment-actions')).toBeFocused();
      expect(mock.bodies[SLOTS] ?? [], 'no hours that cannot be used').toHaveLength(
        action === 'reschedule' ? 1 : 0,
      );
    });
  }

  test('over a Салон Видалений meanwhile, a cancellation stays with its reason and goes through', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(
      ADMIN,
      routes({
        [DETAILS]: inTurn(apiOk(details()), VENUE_GONE),
        [STATUS]: inTurn(
          apiError(409, 'EDIT_CONFLICT'),
          apiOk(details({ venueStatus: 'deleted', status: 'CANCELLED' })),
        ),
      }),
    );
    await openTheAppointment(page);
    await confirmAction(page, 'CANCELLED');

    await expect(toasts(page)).toHaveText([`Помилка ${SHOWN_NOW}`]);
    await expectOnlyCancellation(page);
    await expect(page.getByTestId('reason-input')).toHaveValue('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('appointment-row-status')).toHaveText('Скасовано');
    expect(mock.bodies[STATUS]).toEqual(
      [SEEN, CHANGED_AT].map((updatedAt) => ({
        status: 'CANCELLED',
        updatedAt,
        reason: 'Салон не відповідає',
      })),
    );
  });

  test('gone altogether, it says so in the place of its details', async ({ page, mockBackend }) => {
    const gone = apiError(404, 'NOT_FOUND');
    await mockBackend(ADMIN, routes({ [DETAILS]: inTurn(apiOk(details()), gone), [STATUS]: gone }));
    await openTheAppointment(page);
    await confirmAction(page, 'CANCELLED');

    await expect(page.getByTestId('appointment-details-gone')).toHaveText('Не знайдено.');
    await expect(toasts(page)).toHaveText(['Помилка Не знайдено.']);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('main')).toBeFocused();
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
