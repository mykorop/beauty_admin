import type { Locator, Page } from '@playwright/test';
import { apiOk } from './fixtures/api-mock';
import { ADMIN, EMPTY_STATS, expect, signIn, test } from './fixtures/app.fixture';
import { detailedStatsResult } from './fixtures/detailed-stats';

/**
 * A table wider than its frame shades the frame's right edge while there is more to scroll to:
 * overlay scroll bars say nothing until one scrolls. The shade is read off the painted page, since
 * one that lies under the cells is there in the styles and still shows nothing. The keyboard
 * scrolls such a table too, and one that stands on the page many times is its stop only while cut.
 */

const DATE = '2026-09-23T09:00:00.000Z';

const profile = (id: string) => ({
  // Each list identifies its rows by an id of its own and ignores the other two.
  salonId: id,
  masterId: id,
  clientId: id,
  name: 'Beauty Lab',
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  specialization: 'barber',
  email: `${id}@bookme.md`,
  phone: '+37360000000',
  rating: 4.5,
  reviewCount: 3,
  status: 'active',
  createdAt: DATE,
});

const LISTING = apiOk({ builtAt: DATE, items: [profile('p1'), profile('p2')] });

const review = {
  reviewId: 'r1',
  appointmentId: 'a1',
  clientId: 'p1',
  clientName: 'Maria Client',
  salonId: 'p1',
  masterId: 'p2',
  masterRating: 2,
  salonRating: 3,
  comment: 'Довго чекала',
  createdAt: DATE,
  hiddenAt: DATE,
  hiddenReason: 'Образливі висловлювання',
};

const change = {
  auditId: 'a1',
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: 'client',
  targetId: 'p1',
  salonId: null,
  action: 'client.profile.update',
  createdAt: DATE,
  reason: null,
  affected: [],
  changes: [{ field: 'firstName', before: 'Марія', after: 'Марина' }],
};

const routes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons': LISTING,
  'GET /admin/masters': LISTING,
  'GET /admin/clients': LISTING,
  'GET /admin/clients/p1': apiOk({
    ...profile('p1'),
    firstName: 'Марія',
    lastName: 'Клієнт',
    language: 'uk',
    deletedAt: null,
    blockedAt: null,
    blockedReason: null,
    updatedAt: DATE,
  }),
  'GET /admin/clients/p1/reviews': apiOk({ items: [review], nextCursor: null }),
  'GET /admin/audit': apiOk({ items: [change], nextCursor: null }),
  'GET /admin/stats/basic': EMPTY_STATS,
  'GET /admin/stats/detailed': apiOk({ run: null, result: detailedStatsResult() }),
};

/** The colours of a row of pixels, left to right, as the browser painted them. */
async function painted(page: Page, clip: { x: number; y: number; width: number }) {
  const png = await page.screenshot({ clip: { ...clip, height: 1 }, scale: 'css' });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), {
      width: image.width,
      height: 1,
    });
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data: bytes } = context.getImageData(0, 0, image.width, 1);
    return Array.from({ length: image.width }, (_, at) =>
      [...bytes.slice(at * 4, at * 4 + 3)].join(' '),
    );
  }, png.toString('base64'));
}

/** Whether the header, which is of one colour, is shaded at the right edge of its frame. */
async function shaded(region: Locator): Promise<boolean> {
  const box = (await region.boundingBox())!;
  // Above the titles and left of the round corner.
  const edge = await painted(region.page(), {
    x: Math.round(box.x + box.width) - 34,
    y: Math.round(box.y) + 3,
    width: 24,
  });
  return new Set(edge).size > 1;
}

const scrollTo = (region: Locator, side: 'start' | 'end') =>
  region.evaluate((node, to) => {
    node.scrollLeft = to === 'end' ? node.scrollWidth : 0;
  }, side);

test.use({ viewport: { width: 1024, height: 800 } });

for (const list of [
  { path: '/salons', testId: 'salons-table' },
  { path: '/independent-masters', testId: 'masters-table' },
  { path: '/clients', testId: 'clients-table' },
]) {
  test(`the list of ${list.path} is shaded where it is cut, up to its end`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes);
    await signIn(page, ADMIN, list.path);
    const region = page.getByTestId(list.testId).locator('.p-datatable-table-container');
    await expect(region.getByRole('row')).toHaveCount(3);

    await expect.poll(() => shaded(region)).toBe(true);
    await scrollTo(region, 'end');
    await expect.poll(() => shaded(region)).toBe(false);
    await scrollTo(region, 'start');
    await expect.poll(() => shaded(region)).toBe(true);

    await page.setViewportSize({ width: 1440, height: 800 });
    await expect.poll(() => shaded(region)).toBe(false);
  });
}

test('the «Відгуки» of a Клієнт scroll by keyboard to an end without a shade, in a whole focus ring', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, routes);
  await signIn(page, ADMIN, '/clients/p1/reviews');
  const region = page.getByRole('region', { name: 'Відгуки' });
  await expect(region.getByRole('row')).toHaveCount(2);
  await expect.poll(() => shaded(region)).toBe(true);

  // The ring is drawn for the keyboard only.
  await page.keyboard.press('Tab');
  await region.focus();
  await expect(async () => {
    const box = (await region.boundingBox())!;
    const middle = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    for (const point of [
      { x: middle.x, y: Math.round(box.y) - 5 },
      { x: middle.x, y: Math.round(box.y + box.height) + 4 },
      { x: Math.round(box.x) - 5, y: middle.y },
      { x: Math.round(box.x + box.width) + 4, y: middle.y },
    ]) {
      expect(await painted(page, { ...point, width: 1 })).toEqual(['245 158 12']);
    }
  }).toPass();

  await expect(async () => {
    await page.keyboard.press('ArrowRight');
    expect(await shaded(region)).toBe(false);
  }).toPass({ intervals: [50] });
  await expect(region.getByRole('button', { name: 'Повернути' })).toBeInViewport({ ratio: 1 });
});

test('the changes in «Історія» are stops of the keyboard only while they are cut', async ({
  page,
  mockBackend,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const entries = ['a1', 'a2', 'a3'].map((auditId) => ({ ...change, auditId }));
  await mockBackend(ADMIN, {
    ...routes,
    'GET /admin/audit': apiOk({ items: entries, nextCursor: 'next' }),
  });
  await signIn(page, ADMIN, '/clients/p1/history');
  const regions = page.getByRole('region', { name: 'Деталі дії' });
  const lastTab = page.getByTestId('card-tab').last();
  const more = page.getByTestId('history-more');

  await expect(regions).toHaveCount(3);
  await lastTab.focus();
  for (const region of await regions.all()) {
    await page.keyboard.press('Tab');
    await expect(region).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  }
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(regions).toHaveCount(0);
  await expect(page.getByTestId('history-change')).toHaveCount(3);
  await lastTab.focus();
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(regions).toHaveCount(3);
});

for (const cut of [
  {
    what: 'the changes of an entry of «Історія»',
    path: '/clients/p1/history',
    region: async (page: Page) => page.getByTestId('history-entry').getByRole('region'),
  },
  {
    what: '«Потребують уваги» of the dashboard',
    path: '/dashboard',
    region: async (page: Page) =>
      page.getByTestId('detailed-stats-attention').getByRole('table').locator('..'),
  },
  {
    what: 'the figures of «Записи за днями»',
    path: '/dashboard',
    region: async (page: Page) => {
      await page.getByTestId('chart-appointments-table-toggle').click();
      return page.getByTestId('chart-appointments-table').locator('..');
    },
  },
]) {
  test(`${cut.what} are shaded where they are cut, up to their end`, async ({
    page,
    mockBackend,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await mockBackend(ADMIN, routes);
    await signIn(page, ADMIN, cut.path);
    const region = await cut.region(page);
    await region.scrollIntoViewIfNeeded();

    await expect.poll(() => shaded(region)).toBe(true);
    await scrollTo(region, 'end');
    await expect.poll(() => shaded(region)).toBe(false);
  });
}
