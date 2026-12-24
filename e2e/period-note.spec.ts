import type { Page } from '@playwright/test';
import { apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';

/**
 * A period that is too long or ends before it starts is not shown as it was asked for: one line
 * under the filters says what became of it. `fill` hands a date over in one step, as the calendar
 * does; the dates typed key by key are in `typed-dates.spec.ts`.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const NO_PROFILES = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });
const NO_ENTRIES = apiOk({ items: [], nextCursor: null });
const PROFILE = {
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
};

const note = (page: Page) => page.getByTestId('period-note');

/** Picks a status, whatever closes the list meanwhile. */
const pickStatus = async (page: Page, name: string): Promise<void> => {
  const status = page.getByTestId('appointments-filter-status');
  await expect(async () => {
    await status.click({ timeout: 2_000 });
    await page.getByRole('option', { name }).click({ timeout: 2_000 });
    await expect(status).toContainText(name, { timeout: 2_000 });
  }).toPass();
  await expect(page.getByRole('listbox')).toBeHidden();
};

test.beforeEach(async ({ page }) => {
  // The end of a reversed period becomes a day counted from today.
  await page.clock.setFixedTime(new Date('2026-12-25T10:00:00Z'));
});

for (const { screen, path, list } of [
  {
    screen: 'the Записи of a Салон',
    path: '/salons/s1/appointments?',
    list: 'GET /admin/salons/s1/appointments',
  },
  {
    screen: 'the Записи of the platform',
    path: '/appointments?salonId=s1&',
    list: 'GET /admin/appointments',
  },
]) {
  test.describe(screen, () => {
    const TOO_LONG = 'Показано по 29 бер. 2027 р.: період може охоплювати щонайбільше 92 дні.';
    const REVERSED =
      'Показано по 24 січ. 2027 р.: кінець періоду був раніше за початок (28 груд. 2026 р.).';

    const ROUTES: MockRoutes = {
      'GET /admin/me': ME,
      'GET /admin/salons': NO_PROFILES,
      'GET /admin/masters': NO_PROFILES,
      'GET /admin/clients': NO_PROFILES,
      'GET /admin/salons/s1': apiOk({
        ...PROFILE,
        salonId: 's1',
        name: 'Beauty Lab',
        ownerName: 'Ana Rusu',
        addressCity: 'Chișinău',
        timezone: 'Europe/Chisinau',
        shortLinks: { random: null, handle: null },
      }),
      'GET /admin/salons/s1/masters': apiOk({ items: [] }),
      [list]: apiOk({ timezone: 'Europe/Chisinau', items: [] }),
    };

    test('say why a typed end is not the one shown, until the next filter', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, ROUTES);
      await signIn(page, ADMIN, `${path}from=2026-12-28&to=2026-12-28`);
      const to = page.getByTestId('appointments-filter-to');
      await expect(to).toHaveValue('2026-12-28');
      await expect(note(page)).toHaveRole('status');
      await expect(note(page)).toHaveText('');

      await to.fill('2027-06-30');
      await expect(note(page)).toHaveText(TOO_LONG);
      await expect(page).toHaveURL(/from=2026-12-28&to=2027-03-29/);
      await expect(to).toHaveValue('2027-03-29');

      await to.fill('2026-12-20');
      await expect(note(page)).toHaveText(REVERSED);
      await expect(page).toHaveURL(/from=2026-12-28&to=2027-01-24/);
      await expect(to).toHaveValue('2027-01-24');

      await to.fill('2026-12-30');
      await expect(page).toHaveURL(/from=2026-12-28&to=2026-12-30/);
      await expect(note(page)).toHaveText('');
    });

    test('say so for a link too, after its address is put right', async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, ROUTES);
      await signIn(page, ADMIN, `${path}from=2026-12-28&to=2027-06-30`);

      await expect(page).toHaveURL(/from=2026-12-28&to=2027-03-29/);
      await expect(note(page)).toHaveText(TOO_LONG);

      // Any filter takes it off, and Back to the corrected address does not bring it again.
      await pickStatus(page, 'Скасовано');
      await expect(page).toHaveURL(/to=2027-03-29&status=CANCELLED/);
      await expect(note(page)).toHaveText('');
      await page.goBack();
      await expect(page).toHaveURL(/to=2027-03-29$/);
      await expect(page.getByTestId('appointments-filter-status')).not.toContainText('Скасовано');
      await expect(note(page)).toHaveText('');

      // A new start past the end, as when a period is moved to later days.
      await page.getByTestId('appointments-filter-from').fill('2027-04-05');
      await expect(page).toHaveURL(/from=2027-04-05&to=2027-04-05/);
      await expect(note(page)).toHaveText(
        'Показано по 5 квіт. 2027 р.: кінець періоду був раніше за початок (5 квіт. 2027 р.).',
      );
    });

    test('name the start they put in for a cleared one, when the end is before it', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, ROUTES);
      await signIn(page, ADMIN, `${path}from=2026-09-01&to=2026-09-30`);
      const from = page.getByTestId('appointments-filter-from');
      await expect(from).toHaveValue('2026-09-01');

      await from.fill('');

      await expect(page).toHaveURL(/from=2026-11-25&to=2027-01-24/);
      await expect(note(page)).toHaveText(
        'Показано по 24 січ. 2027 р.: кінець періоду був раніше за початок (25 лист. 2026 р.).',
      );
    });
  });
}

for (const { screen, path, route, field } of [
  {
    screen: 'Відгуки',
    path: '/reviews?salonId=s1&',
    route: 'GET /admin/reviews',
    field: 'reviews-filter',
  },
  { screen: 'Журнал дій', path: '/audit-log?', route: 'GET /admin/audit', field: 'audit-filter' },
]) {
  test(`${screen}: the end left out is named, for a link and for a typed date`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': NO_PROFILES,
      'GET /admin/masters': NO_PROFILES,
      [route]: NO_ENTRIES,
    });
    await signIn(page, ADMIN, `${path}from=2026-12-24&to=2026-12-23`);
    const [from, to] = [page.getByTestId(`${field}-from`), page.getByTestId(`${field}-to`)];

    await expect(note(page)).toHaveText(
      'Кінець періоду (23 груд. 2026 р.) раніше за початок, тому його не враховано.',
    );
    await expect(from).toHaveValue('2026-12-24');
    await expect(to).toHaveValue('');

    await to.fill('2026-12-28');
    await expect(page).toHaveURL(/from=2026-12-24&to=2026-12-28/);
    await expect(note(page)).toHaveText('');

    await from.fill('2026-12-29');
    await expect(note(page)).toHaveText(
      'Кінець періоду (28 груд. 2026 р.) раніше за початок, тому його не враховано.',
    );
    await expect(to).toHaveValue('');

    await page.getByTestId(`${field}-reset`).click();
    await expect(from).toHaveValue('');
    await expect(note(page)).toHaveText('');
  });
}

test('Журнал активності: both dates of a link are named, then the end a typed one went past', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/activity': NO_ENTRIES });
  await signIn(page, ADMIN, '/activity-log?from=2026-12-24&to=2026-12-23');
  const [from, to] = [
    page.getByTestId('activity-filter-from'),
    page.getByTestId('activity-filter-to'),
  ];

  await expect(note(page)).toHaveText(
    'Кінець періоду (23 груд. 2026 р.) раніше за початок (24 груд. 2026 р.), тому обидві дати не враховано.',
  );
  await expect(page.getByTestId('activity-period-today')).toBeVisible();

  await from.fill('2026-12-10');
  await expect(page).toHaveURL(/\?from=2026-12-10$/);
  await expect(note(page)).toHaveText('');

  await to.fill('2026-12-09');
  await expect(page).toHaveURL(/\?to=2026-12-09$/);
  await expect(from).toHaveValue('');
  await expect(note(page)).toHaveText(
    'Початок періоду (10 груд. 2026 р.) пізніше за кінець, тому його не враховано.',
  );

  await from.fill('2026-12-11');
  await expect(page).toHaveURL(/\?from=2026-12-11$/);
  await expect(to).toHaveValue('');
  await expect(note(page)).toHaveText(
    'Кінець періоду (9 груд. 2026 р.) раніше за початок, тому його не враховано.',
  );

  const account = page.getByTestId('activity-filter-account');
  await account.fill('ana@example.com');
  await account.blur();
  await expect(page).toHaveURL(/account=ana(?:@|%40)example\.com/);
  await expect(note(page)).toHaveText('');
});

test('the Відгуки of a Клієнт have no period, so nothing is said of one in the address', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/clients/c1': apiOk({
      ...PROFILE,
      clientId: 'c1',
      name: 'Maria Rusu',
      firstName: 'Maria',
      lastName: 'Rusu',
      email: 'maria@bookme.md',
      phone: '+37360000001',
      avatarUrl: '',
      language: 'uk',
    }),
    'GET /admin/clients/c1/reviews': NO_ENTRIES,
  });
  await signIn(page, ADMIN, '/clients/c1/reviews?from=2026-12-24&to=2026-12-23');

  await expect(page.getByTestId('reviews-empty')).toBeVisible();
  await expect(note(page)).toHaveCount(0);
});
