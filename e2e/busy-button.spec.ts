import type { Locator } from '@playwright/test';
import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';

/**
 * A button shows a spinner while its request is on its way. Once the answer is in, a button that
 * stays on the screen looks as it did before it was pressed: as wide, with its text in the middle.
 */

const DATE = '2026-09-23T09:00:00.000Z';

const salon = {
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  addressCity: 'Chișinău',
  addressCityCode: '0100000',
  phone: '+37360000001',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 0,
  reviewCount: 0,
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
