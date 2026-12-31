import type { Page } from '@playwright/test';
import { apiOk } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';

/**
 * The list of names behind a count of a table: where the keyboard focus is once the list closes,
 * and that only one list is open. What the lists name is in `salon-roster.spec.ts` and
 * `salon-services.spec.ts`.
 */

const DATE = '2026-06-01T00:00:00.000Z';

const SALON = {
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
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: DATE,
  updatedAt: DATE,
};

/** Its Копії are held by two Майстри of its own, so no two lists read the same. */
const service = (number: number) => ({
  serviceId: `svc${number}`,
  name: `Service ${number}`,
  description: '',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 2,
  masterCopies: [
    { masterId: `a${number}`, masterName: `Ana ${number}` },
    { masterId: `i${number}`, masterName: `Ion ${number}` },
  ],
  createdAt: DATE,
  updatedAt: DATE,
});

const master = (number: number) => ({
  masterId: `m${number}`,
  isOwner: false,
  masterName: `Master ${number}`,
  masterAvatar: '',
  email: `m${number}@bookme.md`,
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 7,
  joinedAt: DATE,
  updatedAt: null,
  services: [
    { serviceId: 'svc1', name: `Beard trim ${number}` },
    { serviceId: 'svc2', name: `Haircut ${number}` },
  ],
});

const ROUTES = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons/s1': apiOk(SALON),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut'],
    specializations: ['barber'],
    serviceCurrencies: ['MDL'],
  }),
  // Enough of them for the first to scroll out of sight.
  'GET /admin/salons/s1/services': apiOk({
    items: Array.from({ length: 20 }, (_, index) => service(index + 1)),
    bookingCounts: {},
  }),
  'GET /admin/salons/s1/masters': apiOk({ items: [1, 2].map(master) }),
};

/** The counts and the open lists of the Каталог послуг: «Майстрів із Копією». */
const copies = (page: Page) => ({
  counts: page.getByTestId('service-row-copies-trigger'),
  lists: page.getByTestId('service-row-copies-list'),
  /** What Tab reaches after the count of a row. */
  edits: page.getByTestId('service-edit'),
});

// The first rows are in sight without scrolling: a scroll on the way to a count would close its list.
test.use({ viewport: { width: 1280, height: 900 } });

/** Opens the list of a count with the keyboard, the focus on its first name. */
const openWithEnter = async (page: Page, row: number): Promise<void> => {
  const { counts, lists } = copies(page);
  await counts.nth(row).focus();
  await page.keyboard.press('Enter');
  await expect(lists.getByRole('link', { name: `Ana ${row + 1}` })).toBeFocused();
};

test.beforeEach(async ({ mockBackend }) => {
  await mockBackend(ADMIN, ROUTES);
});

test.describe('the focus when a list of names closes', () => {
  test('goes back to the count after Escape, and Tab goes on in the table', async ({ page }) => {
    await signIn(page, ADMIN, '/salons/s1/services');
    const { counts, lists, edits } = copies(page);

    await openWithEnter(page, 1);
    await page.keyboard.press('Escape');
    await expect(lists).toHaveCount(0);
    await expect(counts.nth(1)).toBeFocused();
    await expect(counts.nth(1)).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('Tab');
    await expect(edits.nth(1)).toBeFocused();
  });

  test('leaves the list by Tab past the last name and by Shift+Tab before the first', async ({
    page,
  }) => {
    await signIn(page, ADMIN, '/salons/s1/services');
    const { counts, lists, edits } = copies(page);

    await openWithEnter(page, 1);
    await page.keyboard.press('Tab');
    await expect(lists.getByRole('link', { name: 'Ion 2' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(edits.nth(1)).toBeFocused();
    await expect(lists).toHaveCount(0);

    await openWithEnter(page, 1);
    await page.keyboard.press('Tab');
    await expect(lists.getByRole('link', { name: 'Ion 2' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(lists.getByRole('link', { name: 'Ana 2' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(counts.nth(1)).toBeFocused();
    await expect(lists).toHaveCount(0);

    // Left by Tab, the list opens and takes the focus as before.
    await openWithEnter(page, 1);
  });

  test('is not caught by the list of the last count on the page', async ({ page }) => {
    await signIn(page, ADMIN, '/salons/s1/roster');
    const count = page.getByTestId('roster-services-trigger').last();
    const list = page.getByTestId('roster-services-list');

    await count.focus();
    await page.keyboard.press('Enter');
    await expect(list.getByRole('link', { name: 'Beard trim 2' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(list.getByRole('link', { name: 'Haircut 2' })).toBeFocused();
    // Nothing on the page comes after this count but the list itself.
    await page.keyboard.press('Tab');
    await expect(list).toHaveCount(0);
    await expect(count).not.toBeFocused();
  });

  test('goes back to the count when the pointer leaves, the window changes size or the page scrolls', async ({
    page,
  }) => {
    await signIn(page, ADMIN, '/salons/s1/services');
    const { counts, lists } = copies(page);

    await openWithEnter(page, 0);
    await lists.hover();
    await page.mouse.move(0, 0);
    await expect(lists).toHaveCount(0);
    await expect(counts.nth(0)).toBeFocused();

    await openWithEnter(page, 0);
    await page.setViewportSize({ width: 1240, height: 900 });
    await expect(lists).toHaveCount(0);
    await expect(counts.nth(0)).toBeFocused();

    await openWithEnter(page, 0);
    const workspace = page.locator('.shell-workspace');
    await workspace.evaluate((node) => node.scrollTo(0, node.scrollHeight));
    await expect(lists).toHaveCount(0);
    await expect(counts.nth(0)).toBeFocused();
    // The focus does not scroll the page back to the count.
    await expect(counts.nth(0)).not.toBeInViewport();
  });

  test('stays where it is when a list opened by hover closes', async ({ page }) => {
    await signIn(page, ADMIN, '/salons/s1/services');
    const { counts, lists, edits } = copies(page);

    await edits.nth(3).focus();
    await counts.nth(1).hover();
    await expect(lists).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(lists).toHaveCount(0);
    await expect(edits.nth(3)).toBeFocused();

    await counts.nth(0).hover();
    await expect(lists).toHaveCount(1);
    await page.mouse.move(0, 0);
    await expect(lists).toHaveCount(0);
    await expect(edits.nth(3)).toBeFocused();
  });
});

test.describe('one list of names at a time', () => {
  test('closes the open list when another opens, by hover or by Enter', async ({ page }) => {
    await signIn(page, ADMIN, '/salons/s1/services');
    const { counts, lists } = copies(page);
    const names = lists.getByRole('link');

    await openWithEnter(page, 3);
    await counts.nth(0).hover();
    await expect(names).toHaveText(['Ana 1', 'Ion 1']);
    // The list that closed held the focus: it is on its own count, not on the hovered one.
    await expect(counts.nth(3)).toBeFocused();

    await counts.nth(3).hover();
    await expect(names).toHaveText(['Ana 4', 'Ion 4']);

    await counts.nth(3).click();
    await expect(names.first()).toBeFocused();
    await counts.nth(0).hover();
    await expect(names).toHaveText(['Ana 1', 'Ion 1']);

    await counts.nth(2).focus();
    await page.keyboard.press('Enter');
    await expect(names).toHaveText(['Ana 3', 'Ion 3']);
    await expect(names.first()).toBeFocused();
  });

  test.describe('by touch', () => {
    test.use({ hasTouch: true });

    test('opens a list by a tap, switches to another and closes it by a tap elsewhere', async ({
      page,
    }) => {
      await signIn(page, ADMIN, '/salons/s1/services');
      const { counts, lists } = copies(page);
      const names = lists.getByRole('link');

      await counts.nth(3).tap();
      await expect(names).toHaveText(['Ana 4', 'Ion 4']);
      await expect(names.first()).toBeFocused();

      await counts.nth(0).tap();
      await expect(names).toHaveText(['Ana 1', 'Ion 1']);
      await expect(names.first()).toBeFocused();

      await page.getByTestId('card-title').tap();
      await expect(lists).toHaveCount(0);
      await expect(counts.nth(0)).not.toBeFocused();
    });
  });
});
