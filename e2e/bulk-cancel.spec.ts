import type { Page } from '@playwright/test';
import { listenTo } from './fixtures/announcements';
import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const BLOCKED = { blockedAt: '2026-09-22T08:00:00.000Z', blockedReason: 'Fraud reports' };

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: 'Chișinău',
  addressZipCode: 'MD-2012',
  addressCountry: 'MD',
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

const master = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  name: 'Ion Popa',
  description: 'Barber',
  addressStreet: 'Strada Mihai',
  addressHouseNumber: '4',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: 'Chișinău',
  addressZipCode: 'MD-2012',
  addressCountry: 'MD',
  locationLatitude: null,
  locationLongitude: null,
  phone: '+37360000002',
  email: 'ion@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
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

/** The two kinds of profile that have Записи of their own to cancel. */
const KINDS = [
  { kind: 'Салон', path: '/salons/s1/profile', api: '/admin/salons/s1', card: salon },
  {
    kind: 'Незалежний майстер',
    path: '/independent-masters/m1/profile',
    api: '/admin/masters/m1',
    card: master,
  },
];

const toasts = (page: Page) => page.locator('.p-toast-message');

const SALON_COUNT = 'GET /admin/salons/s1/appointments/upcoming-count';
const SALON_CANCEL = 'POST /admin/salons/s1/appointments/cancel-upcoming';

const COUNTING = 'Рахуємо майбутні Записи…';
const NOT_COUNTED = 'Не вдалося дізнатися, скільки в профілю майбутніх Записів.';
const NONE_LEFT = 'Майбутніх Записів не залишилось.';

/** What becomes of the Записи: `stand` as the dialog of a Блокування says it, and the two banners. */
const FATE = {
  uk: {
    stand: 'Наявні Записи лишаються чинними',
    blocked:
      'Майбутніх Записів: 4. Вони лишаються чинними, а Клієнтів про Блокування не сповіщено. Якщо Клієнтів не можна прийняти, скасуйте ці Записи.',
    deleted:
      'Майбутніх Записів: 4. Профіль недоступний — якщо їх не скасувати, Клієнти прийдуть до зачинених дверей.',
  },
  ru: {
    stand: 'Существующие Записи остаются в силе',
    blocked:
      'Будущих Записей: 4. Они остаются в силе, а Клиенты о Блокировке не уведомлены. Если Клиентов принять нельзя, отмените эти Записи.',
    deleted:
      'Будущих Записей: 4. Профиль недоступен — если их не отменить, Клиенты придут к закрытым дверям.',
  },
  ro: {
    stand: 'Programările existente rămân valabile',
    blocked:
      'Programări viitoare: 4. Ele rămân valabile, iar Clienții nu au fost anunțați despre Blocare. Dacă Clienții nu pot fi primiți, anulați aceste Programări.',
    deleted:
      'Programări viitoare: 4. Profilul este indisponibil — dacă nu sunt anulate, Clienții vor ajunge la ușa închisă.',
  },
};

test.describe('попередження «N майбутніх Записів»', () => {
  test('stands on a Заблокований Салон and cancels them all with one reason', async ({
    page,
    mockBackend,
  }) => {
    let count = 4;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => apiOk({ count }),
      [SALON_CANCEL]: () => {
        count = 0;
        return apiOk({ cancelled: 4, failed: 0, remaining: 0 });
      },
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('card-upcoming-count')).toContainText('4');
    await page.getByTestId('upcoming-cancel-open').click();
    // The heavy action owes an explanation, as every other one does.
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(page.getByTestId('reason-dialog')).toContainText('Beauty Lab');
    await page.getByTestId('reason-input').fill('  Салон заблоковано ');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    // The answer says what is left, so the warning goes without a second read.
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    await expect(page.getByText('Скасовано Записів: 4.')).toBeVisible();
    expect(mock.bodies[SALON_CANCEL]).toEqual([{ reason: 'Салон заблоковано' }]);
    // One read for the banner, one for the dialog — the answer replaced it afterwards.
    expect(mock.bodies[SALON_COUNT]).toHaveLength(2);
  });

  test('is counted anew when the dialog opens, and nothing is confirmed before the number is there', async ({
    page,
    mockBackend,
  }) => {
    const fresh = holdResponse(apiOk({ count: 3 }));
    let reads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => (reads++ === 0 ? apiOk({ count: 2 }) : fresh.respond()),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await expect(page.getByTestId('card-upcoming-count')).toContainText('2');

    const cancelAll = page.getByTestId('upcoming-cancel-open');
    await cancelAll.click();
    await fresh.requested;
    const message = page.getByTestId('reason-message');
    await expect(message).toHaveText(COUNTING);
    await page.getByTestId('reason-input').fill('Салон заблоковано');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    // The button stands where it was, for the focus to come back to.
    await expect(cancelAll).toBeAttached();

    const heard = await listenTo(page.getByRole('dialog').getByRole('status'));
    await fresh.release();
    await expect(message).toHaveText(
      'Усі майбутні Записи профілю «Beauty Lab» — зараз їх 3 — буде скасовано, слоти звільняться. Клієнти з акаунтом отримають сповіщення в застосунку, без акаунта — щонайбільше SMS. Відмінити цю дію не можна.',
    );
    await expect.poll(heard).toEqual([expect.stringContaining('зараз їх 3')]);
    await expect(page.getByTestId('card-upcoming-count')).toContainText('3');
    await expect(page.getByTestId('reason-input')).toHaveValue('Салон заблоковано');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(cancelAll).toBeFocused();
  });

  test('offers nothing to confirm when none are left by the time the dialog opens', async ({
    page,
    mockBackend,
  }) => {
    let count = 2;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => apiOk({ count }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await expect(page.getByTestId('card-upcoming-count')).toContainText('2');

    count = 0;
    await page.getByTestId('upcoming-cancel-open').click();
    await expect(page.getByTestId('reason-message')).toHaveText(NONE_LEFT);
    await page.getByTestId('reason-input').fill('Салон заблоковано');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);

    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
  });

  for (const { kind, path, api, card } of [
    {
      kind: 'Заблокований Салон',
      path: '/salons/s1/profile',
      api: '/admin/salons/s1',
      card: salon({ status: 'blocked', ...BLOCKED }),
    },
    {
      kind: 'Видалений Незалежний майстер',
      path: '/independent-masters/m1/profile',
      api: '/admin/masters/m1',
      card: master({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
    },
  ]) {
    test(`says on a ${kind} that the number could not be read, and reads it again`, async ({
      page,
      mockBackend,
    }) => {
      const fresh = holdResponse(apiOk({ count: 3 }));
      let reads = 0;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: apiOk(card),
        [`GET ${api}/appointments/upcoming-count`]: () =>
          reads++ === 0 ? apiError(500, 'INTERNAL_SERVER_ERROR') : fresh.respond(),
      });
      await signIn(page, ADMIN, path);

      const banner = page.getByTestId('card-upcoming-banner');
      await expect(banner.getByTestId('upcoming-failed')).toHaveText(NOT_COUNTED);
      await expect(banner.getByRole('button')).toHaveText(['Спробувати ще раз']);

      await banner.getByTestId('upcoming-failed-retry').click();
      await fresh.requested;
      await expect(banner).toHaveText(COUNTING);
      await fresh.release();

      await expect(banner.getByTestId('card-upcoming-count')).toContainText('3');
      await expect(banner.getByRole('button')).toHaveText(['Скасувати всі майбутні Записи']);
    });
  }

  test('is asked for again from the dialog, which keeps the keyboard and the typed reason', async ({
    page,
    mockBackend,
  }) => {
    const answers = [
      apiOk({ count: 2 }),
      apiError(500, 'INTERNAL_SERVER_ERROR'),
      apiOk({ count: 3 }),
    ];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => answers.shift()!,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('upcoming-cancel-open').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('upcoming-failed')).toHaveText(NOT_COUNTED);
    // The dialog gives the field the focus once it has opened: nothing takes it back after that.
    await expect(dialog.getByTestId('reason-input')).toBeFocused();
    await dialog.getByTestId('reason-input').fill('Салон заблоковано');
    await expect(dialog.getByTestId('reason-confirm')).toBeDisabled();

    await dialog.getByTestId('upcoming-failed-retry').press('Enter');
    await expect(dialog.getByTestId('reason-message')).toContainText('зараз їх 3');
    await expect(dialog.getByTestId('reason-input')).toHaveValue('Салон заблоковано');
    await expect(dialog.getByTestId('reason-confirm')).toBeEnabled();
    await expect(dialog).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('upcoming-cancel-open')).toBeFocused();
  });

  for (const { ends, answer } of [
    { ends: 'as none', answer: apiOk({ count: 0 }) },
    { ends: 'as a failure', answer: apiError(500, 'INTERNAL_SERVER_ERROR') },
  ]) {
    test(`leaves the keyboard on the page when a count that outlived its dialog ends ${ends}`, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(answer);
      let reads = 0;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
        [SALON_COUNT]: () => (reads++ === 0 ? apiOk({ count: 2 }) : late.respond()),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');

      const cancelAll = page.getByTestId('upcoming-cancel-open');
      await cancelAll.click();
      await late.requested;
      await expect(page.getByTestId('reason-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(cancelAll).toBeFocused();

      await late.release();
      await expect(cancelAll).toHaveCount(0);
      await expect(page.getByRole('main')).toBeFocused();
    });
  }

  test('stands on a Видалений Салон too — cancelling is allowed there', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
      ),
      [SALON_COUNT]: apiOk({ count: 2 }),
      [SALON_CANCEL]: apiOk({ cancelled: 2, failed: 0, remaining: 0 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
    // Блокування is not offered on a Видалений profile; this action still is.
    await expect(page.getByTestId('block-open')).toHaveCount(0);
    await expect(page.getByTestId('card-upcoming-count')).toContainText('зачинених дверей');
    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Салон видалено');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    expect(mock.bodies[SALON_CANCEL]).toEqual([{ reason: 'Салон видалено' }]);
  });

  for (const { kind, path, api, card } of KINDS) {
    test(`says that the Записи of a Заблокований ${kind} stand, as the dialog of the Блокування does`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: apiOk(card()),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 4 }),
        [`POST ${api}/block`]: apiOk(card({ status: 'blocked', ...BLOCKED })),
      });
      await signIn(page, ADMIN, path);

      const dialog = page.getByRole('dialog');
      for (const { code, name } of LANGUAGES) {
        await switchLanguage(page, name);
        await page.getByTestId('block-open').click();
        await expect(dialog.getByTestId('reason-message')).toContainText(FATE[code].stand);
        await dialog.getByTestId('reason-cancel').click();
        await expect(dialog).toHaveCount(0);
      }

      await page.getByTestId('block-open').click();
      await dialog.getByTestId('reason-input').fill('Fraud reports');
      await dialog.getByTestId('reason-confirm').click();
      await expect(dialog).toHaveCount(0);
      for (const { code, name } of LANGUAGES) {
        await switchLanguage(page, name);
        await expect(page.getByTestId('card-upcoming-count')).toHaveText(FATE[code].blocked);
      }
    });

    test(`warns of closed doors on a Видалений ${kind}, also one that was Заблокований before`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: apiOk(
          card({ status: 'deleted', deletedAt: '2026-10-01T12:00:00.000Z', ...BLOCKED }),
        ),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 4 }),
      });
      await signIn(page, ADMIN, path);

      await expect(page.getByTestId('card-blocked-banner')).toBeVisible();
      for (const { code, name } of LANGUAGES) {
        await switchLanguage(page, name);
        await expect(page.getByTestId('card-upcoming-count')).toHaveText(FATE[code].deleted);
      }
    });
  }

  for (const { code, name, message } of [
    {
      code: 'uk',
      name: 'Українська',
      message:
        'Усі майбутні Записи цього профілю — зараз їх 2 — буде скасовано, слоти звільняться. Клієнти з акаунтом отримають сповіщення в застосунку, без акаунта — щонайбільше SMS. Відмінити цю дію не можна.',
    },
    {
      code: 'ru',
      name: 'Русский',
      message:
        'Все будущие Записи этого профиля — сейчас их 2 — будут отменены, слоты освободятся. Клиенты с аккаунтом получат уведомление в приложении, без аккаунта — в лучшем случае SMS. Отменить это действие нельзя.',
    },
    {
      code: 'ro',
      name: 'Română',
      message:
        'Toate Programările viitoare ale acestui profil — acum sunt 2 — vor fi anulate, intervalele se eliberează. Clienții cu cont vor primi o notificare în aplicație, cei fără cont — cel mult un SMS. Acțiunea nu poate fi anulată.',
    },
  ]) {
    test(`leaves out the name a Видалений Незалежний майстер no longer has: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/masters/m1': apiOk(
          master({ name: ' ', status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
        ),
        'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 2 }),
      });
      await signIn(page, ADMIN, '/independent-masters/m1/profile');

      await page.getByTestId('upcoming-cancel-open').click();
      await expect(page.getByTestId('reason-message')).toHaveText(message);
    });
  }

  test('leaves the reason and both buttons in reach of the longest text on a phone', async ({
    page,
    mockBackend,
  }) => {
    await page.addInitScript(() => localStorage.setItem('bookme.admin.language', 'ro'));
    const name = 'Salonul de înfrumusețare Constantinescu-Gheorghiu';
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ name, status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: apiOk({ count: 1284 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    // On the lower screen the dialog's text and the reason scroll; the buttons stay under them.
    for (const height of [844, 600]) {
      await page.setViewportSize({ width: 390, height });
      await page.getByTestId('upcoming-cancel-open').click();
      await expect(page.getByTestId('reason-message')).toContainText(`„${name}” — acum sunt 1284`);
      await page.getByTestId('reason-input').scrollIntoViewIfNeeded();
      for (const part of ['reason-input', 'reason-cancel', 'reason-confirm']) {
        // A scroll may stop a part of a pixel short of the field's edge.
        await expect(page.getByTestId(part), `${part} at ${height}px`).toBeInViewport({
          ratio: 0.98,
        });
      }
      await page.getByTestId('reason-cancel').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    }
  });

  test('says what is left when a run does not finish, and lets it be run again', async ({
    page,
    mockBackend,
  }) => {
    const answers = [
      { cancelled: 200, failed: 0, remaining: 30 },
      { cancelled: 30, failed: 0, remaining: 0 },
    ];
    let count = 230;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => apiOk({ count }),
      [SALON_CANCEL]: () => {
        const answer = answers.shift()!;
        count = answer.remaining;
        return apiOk(answer);
      },
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Салон заблоковано');
    await page.getByTestId('reason-confirm').click();

    await expect(
      page.getByText('Скасовано Записів: 200. Лишилось: 30 — запустіть дію ще раз.'),
    ).toBeVisible();
    // The banner stays, now naming what is left — the action is idempotent, so pressing again is
    // exactly the remedy.
    await expect(page.getByTestId('card-upcoming-count')).toContainText('30');

    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Салон заблоковано');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    expect(mock.bodies[SALON_CANCEL]).toHaveLength(2);
  });

  test('keeps the dialog and the typed reason when the backend refuses', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: apiOk({ count: 3 }),
      [SALON_CANCEL]: apiError(404, 'NOT_FOUND'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Салон заблоковано');
    await page.getByTestId('reason-confirm').click();

    // The refusal has come: what follows would hold before it too.
    await expect(page.locator('.p-toast-message')).toContainText('Не знайдено.');
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Салон заблоковано');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await expect(page.getByTestId('card-upcoming-count')).toContainText('3');
    // Refused, it has cancelled nothing: the number stands.
    expect(mock.bodies[SALON_COUNT]).toHaveLength(2);
  });

  for (const { kind, path, api, card } of KINDS) {
    test(`ends with the banner on a ${kind} whose Блокування another tab has lifted`, async ({
      page,
      mockBackend,
    }) => {
      const countRoute = `GET ${api}/appointments/upcoming-count`;
      const cancelRoute = `POST ${api}/appointments/cancel-upcoming`;
      let reads = 0;
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: () => apiOk(card(reads++ === 0 ? { status: 'blocked', ...BLOCKED } : {})),
        [countRoute]: apiOk({ count: 3 }),
        [cancelRoute]: apiError(409, 'PROFILE_NOT_BLOCKED'),
      });
      await signIn(page, ADMIN, path);

      await page.getByTestId('upcoming-cancel-open').click();
      await page.getByTestId('reason-input').fill('Профіль заблоковано');
      await page.getByTestId('reason-confirm').click();

      await expect(toasts(page)).toHaveText(['Записи не скасовано: Блокування вже знято.']);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
      await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
      // The button has gone with the banner, so the keyboard goes on from the page.
      await expect(page.locator('main')).toBeFocused();
      expect(mock.bodies[cancelRoute]).toEqual([{ reason: 'Профіль заблоковано' }]);
      // By the banner and by the dialog: an active profile states no number.
      expect(mock.bodies[countRoute]).toHaveLength(2);
    });
  }

  test('ends likewise when its dialog was open as the card itself turned active', async ({
    page,
    mockBackend,
  }) => {
    const lifted = holdResponse(apiOk(salon({ updatedAt: '2026-09-23T09:00:00.000Z' })));
    let reads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': () =>
        reads++ === 0 ? apiOk(salon({ status: 'blocked', ...BLOCKED })) : lifted.respond(),
      [SALON_COUNT]: apiOk({ count: 3 }),
      [SALON_CANCEL]: apiError(409, 'PROFILE_NOT_BLOCKED'),
      'PATCH /admin/salons/s1/profile': apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    // A refused save has the card read the profile again, behind whatever is open by then.
    await page.getByTestId('profile-edit').click();
    await page.getByTestId('edit-bufferMinutes').fill('25');
    await page.getByTestId('edit-save').click();
    await lifted.requested;
    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Салон заблоковано');

    await lifted.release();
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    await expect(page.getByTestId('reason-input')).toHaveValue('Салон заблоковано');
    await page.getByTestId('reason-confirm').click();

    await expect(toasts(page)).toHaveText(['Записи не скасовано: Блокування вже знято.']);
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
  });

  for (const { read, now } of [
    { read: 'fails', now: apiError(500, 'INTERNAL_SERVER_ERROR') },
    { read: 'shows it still Заблокований', now: apiOk(salon({ status: 'blocked', ...BLOCKED })) },
  ]) {
    test(`keeps the dialog and the reason when the Салон, read anew, ${read}`, async ({
      page,
      mockBackend,
    }) => {
      let reads = 0;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': () =>
          reads++ === 0 ? apiOk(salon({ status: 'blocked', ...BLOCKED })) : now,
        [SALON_COUNT]: apiOk({ count: 3 }),
        [SALON_CANCEL]: apiError(409, 'PROFILE_NOT_BLOCKED'),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');

      await page.getByTestId('upcoming-cancel-open').click();
      await page.getByTestId('reason-input').fill('Салон заблоковано');
      await page.getByTestId('reason-confirm').click();

      await expect(toasts(page)).toHaveText(['Помилка Профіль не заблоковано. Оновіть сторінку.']);
      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(page.getByTestId('reason-input')).toHaveValue('Салон заблоковано');
      await expect(page.getByTestId('card-upcoming-count')).toContainText('3');
    });
  }

  // API Gateway gives up on a run that goes on, and the last write of a finished one can fail.
  for (const { answer, lost } of [
    {
      answer: 'the gateway’s own 504',
      lost: { status: 504, body: { message: 'Endpoint request timed out' } },
    },
    { answer: 'a 500', lost: apiError(500, 'INTERNAL_SERVER_ERROR') },
  ]) {
    test(`is counted again when ${answer} stands in place of the result`, async ({
      page,
      mockBackend,
    }) => {
      let count = 5;
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
        [SALON_COUNT]: () => apiOk({ count }),
        [SALON_CANCEL]: () => {
          count = count === 5 ? 1 : 0;
          return lost;
        },
      });
      await signIn(page, ADMIN, '/salons/s1/profile');

      await page.getByTestId('upcoming-cancel-open').click();
      const message = page.getByTestId('reason-message');
      await expect(message).toContainText('зараз їх 5');
      await page.getByTestId('reason-input').fill('Салон заблоковано');
      await page.getByTestId('reason-confirm').click();

      // Some went. The dialog stays, with the reason, so the rest are one press away.
      await expect(message).toContainText('зараз їх 1');
      await expect(page.getByTestId('card-upcoming-count')).toContainText('1');
      await expect(page.getByTestId('reason-input')).toHaveValue('Салон заблоковано');
      await page.getByTestId('reason-confirm').click();

      // All went, though nobody said so.
      await expect(message).toHaveText(NONE_LEFT);
      await expect(page.getByTestId('reason-confirm')).toBeDisabled();
      await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
      expect(mock.bodies[SALON_CANCEL]).toHaveLength(2);
    });
  }

  test('is not known while the connection is gone, and is counted again once it is back', async ({
    page,
    mockBackend,
  }) => {
    let count = 5;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => apiOk({ count }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('upcoming-cancel-open').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('reason-message')).toContainText('зараз їх 5');
    await expect(dialog.getByTestId('reason-input')).toBeFocused();

    // The run reaches the backend and cancels them all; its answer and the count after it are lost.
    const lost = /\/salons\/s1\/appointments\/(cancel-upcoming|upcoming-count)$/;
    await page.route(lost, async (route) => {
      count = 0;
      await route.abort();
    });
    await dialog.getByTestId('reason-input').fill('Салон заблоковано');
    await dialog.getByTestId('reason-confirm').click();
    await expect(dialog.getByTestId('upcoming-failed')).toHaveText(NOT_COUNTED);
    await expect(dialog.getByTestId('reason-confirm')).toBeDisabled();
    await expect(dialog.getByTestId('reason-input')).toHaveValue('Салон заблоковано');

    await page.unroute(lost);
    await dialog.getByTestId('upcoming-failed-retry').click();
    await expect(dialog.getByTestId('reason-message')).toHaveText(NONE_LEFT);
    await expect(dialog.getByTestId('reason-confirm')).toBeDisabled();
  });

  test('is not offered on an active Салон — its Записи are nobody’s problem yet', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    // Nothing shows the number, so nothing reads it either.
    expect(mock.bodies[SALON_COUNT]).toBeUndefined();
  });
});

test.describe('діалог Блокування', () => {
  test('states the number, blocks without cancelling anything, and leaves the action for after', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [SALON_COUNT]: apiOk({ count: 5 }),
      'POST /admin/salons/s1/block': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_CANCEL]: apiOk({ cancelled: 5, failed: 0, remaining: 0 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('block-upcoming')).toContainText('5');
    await page.getByTestId('reason-input').fill('Fraud reports');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    // Блокування cancelled nothing: the Записи are still there, now as a warning with its action.
    expect(mock.bodies[SALON_CANCEL]).toBeUndefined();
    await expect(page.getByTestId('card-upcoming-count')).toContainText('5');

    // The two decisions keep a confirmation and a reason each: the one typed above never travels.
    await page.getByTestId('upcoming-cancel-open').click();
    const bulk = page.getByRole('dialog', { name: 'Масове скасування Записів' });
    await expect(bulk.getByTestId('reason-input')).toHaveValue('');
    await expect(bulk.getByTestId('reason-confirm')).toBeDisabled();
    await bulk.getByTestId('reason-input').fill('Клієнтів треба попередити');
    await bulk.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    expect(mock.bodies['POST /admin/salons/s1/block']).toEqual([{ reason: 'Fraud reports' }]);
    expect(mock.bodies[SALON_CANCEL]).toEqual([{ reason: 'Клієнтів треба попередити' }]);
  });

  for (const { kind, path, api, card } of KINDS) {
    test(`leads only to the Блокування or back to an active ${kind}, never to the масове скасування`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: apiOk(card()),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 5 }),
      });
      await signIn(page, ADMIN, path);

      await page.getByTestId('block-open').click();
      const dialog = page.getByRole('dialog', { name: 'Блокування профілю' });
      await expect(dialog.getByTestId('block-upcoming')).toContainText('5');
      // The «×» and the two buttons under the reason: nothing beside the number acts on it.
      await expect(dialog.getByRole('button')).toHaveText(['', 'Закрити', 'Заблокувати']);
      await dialog.getByTestId('reason-cancel').click();
      await expect(dialog).toHaveCount(0);

      // The number is known now, and still nobody's problem: the profile takes Записи as before.
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
      await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    });
  }

  test('reads the number at every opening, and once more when the profile is Заблокований', async ({
    page,
    mockBackend,
  }) => {
    const second = holdResponse(apiOk({ count: 3 }));
    // The Клієнти go on booking until the profile is Заблокований.
    const answers = [
      () => apiOk({ count: 2 }),
      () => second.respond(),
      () => apiOk({ count: 4 }),
      () => apiOk({ count: 4 }),
    ];
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [SALON_COUNT]: () => answers.shift()!(),
      'POST /admin/salons/s1/block': apiOk(salon({ status: 'blocked', ...BLOCKED })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    const block = page.getByTestId('block-open');
    await block.click();
    await expect(page.getByTestId('block-upcoming')).toContainText('Майбутніх Записів: 2.');
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

    await block.click();
    await second.requested;
    await expect(page.getByTestId('upcoming-counting')).toHaveText(COUNTING);
    await expect(page.getByTestId('block-upcoming')).toHaveCount(0);
    // The Блокування does not depend on the number, so it does not wait for it.
    await page.getByTestId('reason-input').fill('Fraud reports');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await second.release();
    await expect(page.getByTestId('block-upcoming')).toContainText('Майбутніх Записів: 3.');

    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 4.');
    await page.getByTestId('upcoming-cancel-open').click();
    await expect(page.getByTestId('reason-message')).toContainText('зараз їх 4');
    await expect.poll(() => mock.bodies[SALON_COUNT]).toHaveLength(4);
  });

  test('says that the number could not be read, blocks without it, and asks for it again', async ({
    page,
    mockBackend,
  }) => {
    const REFUSED = apiError(500, 'INTERNAL_SERVER_ERROR');
    const answers = [REFUSED, REFUSED, apiOk({ count: 2 })];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [SALON_COUNT]: () => answers.shift()!,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    const block = page.getByTestId('block-open');
    const dialog = page.getByRole('dialog');

    await block.click();
    await expect(dialog.getByTestId('upcoming-failed')).toHaveText(NOT_COUNTED);
    await dialog.getByTestId('reason-input').fill('Fraud reports');
    await expect(dialog.getByTestId('reason-confirm')).toBeEnabled();
    await dialog.getByTestId('reason-cancel').click();
    await expect(dialog).toHaveCount(0);
    // The profile is active: its card says nothing of Записи, read or not.
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);

    await block.click();
    await expect(dialog.getByTestId('upcoming-failed')).toHaveText(NOT_COUNTED);
    await dialog.getByTestId('upcoming-failed-retry').click();
    await expect(dialog.getByTestId('block-upcoming')).toContainText('Майбутніх Записів: 2.');
    await expect(dialog.getByTestId('upcoming-failed')).toHaveCount(0);
  });

  test('states the Записи booked since a Блокування with none was lifted, and so does the banner', async ({
    page,
    mockBackend,
  }) => {
    let count = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => apiOk({ count }),
      'POST /admin/salons/s1/unblock': () => {
        count = 3;
        return apiOk(salon());
      },
      'POST /admin/salons/s1/block': apiOk(salon({ status: 'blocked', ...BLOCKED })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Documents received');
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');

    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('block-upcoming')).toContainText('Майбутніх Записів: 3.');
    await page.getByTestId('reason-input').fill('Fraud reports');
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 3.');
    await expect(page.getByTestId('upcoming-cancel-open')).toBeEnabled();
  });

  test('says nothing about Записи when there are none, and nothing when lifting a Блокування', async ({
    page,
    mockBackend,
  }) => {
    const none = holdResponse(apiOk({ count: 0 }));
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: () => none.respond(),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await none.release();

    // Nothing ahead: no banner, and no line inside the dialog that lifts the Блокування either.
    await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('block-upcoming')).toHaveCount(0);
    await expect(page.getByTestId('upcoming-counting')).toHaveCount(0);
    // The one read is the banner's.
    expect(mock.bodies[SALON_COUNT]).toHaveLength(1);
  });
});

test.describe('Незалежний майстер', () => {
  test('carries the same warning and the same action on his own card', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master({ status: 'blocked', ...BLOCKED })),
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 2 }),
      'POST /admin/masters/m1/appointments/cancel-upcoming': apiOk({
        cancelled: 1,
        failed: 1,
        remaining: 1,
      }),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await expect(page.getByTestId('card-upcoming-count')).toContainText('2');
    await page.getByTestId('upcoming-cancel-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Ion Popa');
    await page.getByTestId('reason-input').fill('Майстер не працює');
    await page.getByTestId('reason-confirm').click();

    // One refused: the warning stays, naming what is still standing.
    await expect(
      page.getByText('Скасовано Записів: 1. Лишилось: 1 — запустіть дію ще раз.'),
    ).toBeVisible();
    await expect(page.getByTestId('card-upcoming-count')).toContainText('1');
    expect(mock.bodies['POST /admin/masters/m1/appointments/cancel-upcoming']).toEqual([
      { reason: 'Майстер не працює' },
    ]);
  });
});

test.describe('Журнал дій', () => {
  test('reads a bulk row with every Запис it touched', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      [SALON_COUNT]: apiOk({ count: 0 }),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'salon',
            targetId: 's1',
            salonId: 's1',
            action: 'appointment.bulk-cancel',
            createdAt: '2026-09-22T09:00:00.000Z',
            changes: [
              { field: 'appointments.appt-1.status', before: 'BOOKED', after: 'CANCELLED' },
              { field: 'appointments.appt-2.status', before: 'BOOKED', after: 'CANCELLED' },
            ],
            reason: 'Салон заблоковано',
            affected: [
              { type: 'appointment', id: 'appt-1' },
              { type: 'appointment', id: 'appt-2' },
            ],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    await expect(page.getByTestId('history-entry')).toContainText('Масове скасування Записів');
    // Each Запис by name, with its state worded rather than printed as the backend spells it.
    const changes = page.getByTestId('history-change');
    await expect(changes).toHaveCount(2);
    await expect(changes.first()).toContainText('Запис appt-1');
    await expect(changes.first()).toContainText('Заброньовано');
    await expect(changes.first()).toContainText('Скасовано');
    await expect(page.getByTestId('history-reason')).toContainText('Салон заблоковано');
    await expect(page.getByTestId('history-affected-entity')).toHaveCount(2);
    await expect(page.getByTestId('history-affected-entity').first()).toHaveText('Запис appt-1');
  });

  for (const { screen, path } of [
    { screen: '«Історія»', path: '/salons/s1/history' },
    { screen: 'Журнал дій', path: '/audit-log' },
  ]) {
    test(`names each Запис of a bulk row, no two of them alike, in ${screen}`, async ({
      page,
      mockBackend,
    }) => {
      const visit = (overrides: Record<string, unknown> = {}) => ({
        startTime: '2026-12-31T11:00:00.000Z',
        timezone: 'Europe/Chisinau',
        clientId: 'c1',
        clientName: 'Роман Пʼятко',
        masterName: 'Ion Popa',
        ...overrides,
      });
      const walkIn = visit({ clientId: null, clientName: 'Walk-in' });
      const ids = ['appt-1', 'appt-2', 'appt-3', 'appt-4', 'appt-5'];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
        [SALON_COUNT]: apiOk({ count: 0 }),
        'GET /admin/audit': apiOk({
          items: [
            {
              auditId: 'a1',
              adminId: 'e2e-user-sub',
              adminEmail: ADMIN.email,
              targetType: 'salon',
              targetId: 's1',
              salonId: 's1',
              action: 'appointment.bulk-cancel',
              createdAt: '2026-09-22T09:00:00.000Z',
              changes: ids.map((id) => ({
                field: `appointments.${id}.status`,
                before: 'BOOKED',
                after: 'CANCELLED',
              })),
              appointments: {
                'appt-1': visit(),
                // The same hour and Клієнт: only the Майстер differs.
                'appt-2': visit({ masterName: 'Nina Lupu' }),
                // Two that nothing tells apart but the id.
                'appt-3': walkIn,
                'appt-4': walkIn,
                // The fifth is gone.
              },
              reason: 'Салон заблоковано',
              affected: ids.map((id) => ({ type: 'appointment', id })),
            },
          ],
          nextCursor: null,
        }),
      });
      await signIn(page, ADMIN, path);
      if (path === '/audit-log') {
        await page.getByTestId('audit-row-toggle').click();
      }

      const names = [
        'Запис 31 груд. 2026 р., 13:00, Роман Пʼятко · Майстер: Ion Popa',
        'Запис 31 груд. 2026 р., 13:00, Роман Пʼятко · Майстер: Nina Lupu',
        'Запис 31 груд. 2026 р., 13:00, Walk-in · Майстер: Ion Popa · appt-3',
        'Запис 31 груд. 2026 р., 13:00, Walk-in · Майстер: Ion Popa · appt-4',
        'Запис appt-5',
      ];
      const changes = page.getByTestId('history-change');
      await expect(changes.locator('td:first-child')).toHaveText(
        names.map((name) => `${name} · Статус`),
      );
      const affected = page.getByTestId('history-affected-entity');
      await expect(affected).toHaveText(names);
      // Only a registered Клієнт has a card to lead to.
      for (const list of [changes, affected]) {
        await expect(list.getByRole('link')).toHaveText(['Роман Пʼятко', 'Роман Пʼятко']);
        await expect(list.getByRole('link').first()).toHaveAttribute('href', '/clients/c1');
      }
    });
  }
});
