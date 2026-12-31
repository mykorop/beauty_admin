import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  type HeldResponse,
  holdResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  expect,
  NO_DETAILED_STATS,
  signIn,
  submitPassword,
  test,
} from './fixtures/app.fixture';

/**
 * A button shows a spinner while its request is on its way. Once the answer is in, a button that
 * stays on the screen is as it was before it was pressed: as wide, with its text in the middle, and
 * with the focus, so that Enter presses it again.
 */

const DATE = '2026-09-23T09:00:00.000Z';

const salon = {
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCity: 'Chișinău',
  addressCityCode: '0100000',
  addressZipCode: 'MD-2012',
  phone: '+37360000001',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 0,
  reviewCount: 0,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '#aa3366',
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: DATE,
  updatedAt: DATE,
};

const change = (auditId: string) => ({
  auditId,
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: 'salon',
  targetId: 's1',
  salonId: 's1',
  action: 'salon.profile.update',
  createdAt: DATE,
  reason: null,
  affected: [],
  changes: [{ field: 'name', before: 'Beauty', after: 'Beauty Lab' }],
});

const routes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons/s1': apiOk(salon),
};

/** How wide a button is, and how far its text stands from either side. */
const shapeOf = (button: Locator) =>
  button.evaluate((node) => {
    const outer = node.getBoundingClientRect();
    const text = node.querySelector('.p-button-label')!.getBoundingClientRect();
    return { width: outer.width, left: text.left - outer.left, right: outer.right - text.right };
  });

const spinnerOf = (button: Locator) => button.locator('.p-button-loading-icon');

test('«Зберегти» of a refused week looks as it did before it was pressed', async ({
  page,
  mockBackend,
}) => {
  const refusal = holdResponse(
    apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
      body: { salonHours: ['the week must have at least one open day'] },
    }),
  );
  await mockBackend(ADMIN, {
    ...routes,
    'GET /admin/salons/s1/hours': apiOk({
      days: [{ dayOfWeek: 1, isOpen: true, slots: [{ start: '09:00', end: '18:00' }] }],
    }),
    'PUT /admin/salons/s1/hours': refusal.respond,
  });
  await signIn(page, ADMIN, '/salons/s1/hours');
  await page.getByTestId('hours-edit').click();
  await page.getByTestId('hours-edit-day').first().getByTestId('hours-open').uncheck();
  const save = page.getByTestId('hours-save');
  await expect(save).toBeEnabled();
  const before = await shapeOf(save);

  await save.click();
  await expect(spinnerOf(save)).toBeVisible();
  await refusal.release();

  await expect(page.getByTestId('hours-refusal')).toHaveCount(1);
  await expect(spinnerOf(save)).toHaveCount(0);
  expect(await shapeOf(save)).toEqual(before);
});

test('«Показати давніші» looks the same after each page it loads', async ({
  page,
  mockBackend,
}) => {
  const olderPages = [2, 3].map((number) =>
    holdResponse(apiOk({ items: [change(`a${number}`)], nextCursor: `after-${number}` })),
  );
  await mockBackend(ADMIN, {
    ...routes,
    'GET /admin/audit': (url) => {
      const cursor = url.searchParams.get('cursor');
      if (!cursor) return apiOk({ items: [change('a1')], nextCursor: 'after-1' });
      return olderPages[cursor === 'after-1' ? 0 : 1].respond();
    },
  });
  await signIn(page, ADMIN, '/salons/s1/history');
  const more = page.getByTestId('history-more');
  await expect(page.getByTestId('history-entry')).toHaveCount(1);
  const before = await shapeOf(more);

  for (const [index, older] of olderPages.entries()) {
    await more.click();
    await expect(spinnerOf(more)).toBeVisible();
    await older.release();

    await expect(page.getByTestId('history-entry')).toHaveCount(index + 2);
    await expect(spinnerOf(more)).toHaveCount(0);
    expect(await shapeOf(more)).toEqual(before);
  }
});

test.describe('the focus of a button that was pressed', () => {
  type MockBackend = (account: typeof ADMIN, routes: MockRoutes) => Promise<unknown>;

  /** The dashboard with the focus on «Оновити»; each press of it gets the next of `answers`. */
  const openDashboard = async (
    page: Page,
    mockBackend: MockBackend,
    answers: HeldResponse[],
  ): Promise<Locator> => {
    const left = [...answers];
    await mockBackend(ADMIN, {
      'GET /admin/me': routes['GET /admin/me'],
      'GET /admin/stats/basic': (url) =>
        url.searchParams.get('refresh') === 'true' ? left.shift()!.respond() : EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('dashboard-built-at')).toBeVisible();
    const refresh = page.getByTestId('dashboard-refresh').getByRole('button');
    await refresh.focus();
    return refresh;
  };

  /** Presses the focused button, which the browser takes the focus from while its request runs. */
  const press = async (page: Page, button: Locator, answer: HeldResponse) => {
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await answer.requested;
    await expect(button).toBeDisabled();
    await expect(button).not.toBeFocused();
  };

  test('«Оновити» has it again after each answer, a refusal too', async ({ page, mockBackend }) => {
    const answers = [EMPTY_STATS, apiError(500, 'INTERNAL_SERVER_ERROR'), EMPTY_STATS].map(
      holdResponse,
    );
    const refresh = await openDashboard(page, mockBackend, answers);

    for (const answer of answers) {
      await press(page, refresh, answer);
      await answer.release();
      await expect(refresh).toBeFocused();
    }
  });

  test('«Зберегти» of a form that stays after a refusal has it', async ({ page, mockBackend }) => {
    const refusals = [1, 2].map(() => holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR')));
    const left = [...refusals];
    await mockBackend(ADMIN, {
      ...routes,
      'PATCH /admin/salons/s1/profile': () => left.shift()!.respond(),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();
    await page.getByTestId('edit-name').fill('Beauty Lab 2');
    const save = page.getByTestId('edit-save');
    await save.focus();

    for (const refusal of refusals) {
      await press(page, save, refusal);
      await refusal.release();
      await expect(save).toBeFocused();
    }
  });

  test('«Увійти» has it after a refused password', async ({ page, mockBackend }) => {
    await mockBackend({ ...ADMIN, refuses: 'wrongPassword' }, {});
    await page.goto('/login');

    await submitPassword(page, ADMIN.email);

    await expect(page.getByTestId('login-error')).toBeVisible();
    await expect(page.getByTestId('login-submit').getByRole('button')).toBeFocused();
  });

  test('a click elsewhere during the request keeps it from coming back', async ({
    page,
    mockBackend,
  }) => {
    const answer = holdResponse(EMPTY_STATS);
    const refresh = await openDashboard(page, mockBackend, [answer]);
    await press(page, refresh, answer);

    // In the header nothing takes the focus of the click, so it stays with no element.
    await page.getByTestId('environment-indicator').click();
    await answer.release();

    await expect(refresh).toBeEnabled();
    await expect(refresh).not.toBeFocused();
  });

  test('a page scrolled during the request stays where it is', async ({ page, mockBackend }) => {
    await page.setViewportSize({ width: 1280, height: 400 });
    const answer = holdResponse(EMPTY_STATS);
    const refresh = await openDashboard(page, mockBackend, [answer]);
    await press(page, refresh, answer);

    const main = page.locator('main');
    await main.evaluate((node) => node.scrollTo(0, node.scrollHeight));
    await expect(refresh).not.toBeInViewport();
    const scrolledTo = await main.evaluate((node) => node.scrollTop);
    await answer.release();

    await expect(refresh).toBeFocused();
    expect(await main.evaluate((node) => node.scrollTop)).toBe(scrolledTo);
    await expect(refresh).not.toBeInViewport();
  });
});
