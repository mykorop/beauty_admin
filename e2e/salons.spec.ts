import type { Page } from '@playwright/test';
import { listenTo } from './fixtures/announcements';
import { apiOk } from './fixtures/api-mock';
import { ADMIN, expect, signIn, submitPassword, submitTotp, test } from './fixtures/app.fixture';
import { VALID_TOTP } from './fixtures/cognito-mock';
import { pressInPlace, scrollOf, scrollPageTo } from './fixtures/scroll';
import { choose } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const salon = (salonId: string, overrides: Record<string, unknown>) => ({
  salonId,
  name: salonId,
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  email: `${salonId}@bookme.md`,
  phone: '+37360000000',
  rating: 4.5,
  reviewCount: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const ITEMS = [
  salon('s1', { name: 'Beauty Lab', rating: 4.9, createdAt: '2026-03-01T00:00:00.000Z' }),
  salon('s2', {
    name: 'Nails Bar',
    city: 'Bălți',
    cityCode: '0300000',
    rating: 3.1,
    phone: '+37369555000',
  }),
  salon('s3', {
    name: 'Atelier',
    status: 'blocked',
    rating: 4.0,
    createdAt: '2026-02-01T00:00:00.000Z',
  }),
  salon('s4', { name: 'Closed Doors', status: 'deleted', email: 'gone@bookme.md' }),
];

const SALONS = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: ITEMS });

const rowNames = (page: Page) => page.getByTestId('salon-name');

/**
 * Picks an option of a PrimeNG select and waits for its overlay to leave. Without the wait the next
 * pick can land on the closing overlay's option — a click that nothing listens to any more.
 */
async function pick(page: Page, selectTestId: string, option: string): Promise<void> {
  await page.getByTestId(selectTestId).click();
  await page.getByRole('option', { name: option }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
}

/** Stops the clock of the page, installed before: a pause of the search then lasts until it runs on. */
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000));
}

test.describe('salons list', () => {
  test('shows every salon except Deleted ones, newest first', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });

    await signIn(page, ADMIN, '/salons');

    await expect(rowNames(page)).toHaveText(['Beauty Lab', 'Atelier', 'Nails Bar']);
    await expect(page.getByTestId('salon-row').first()).toContainText('Ana Rusu');
    await expect(page.getByTestId('salon-row').nth(1).getByTestId('salon-status')).toHaveText('Заблокований');
    await expect(page.getByTestId('salons-built-at')).toHaveText(/^Оновлено \d/);
  });

  test('the phone stands with its Салон, the email with the Власник', async ({
    page,
    mockBackend,
  }) => {
    // Two Салони of one Власник: his email is on both, the phone is each one's own.
    const ofOneOwner = { ownerName: 'Ana Rusu', email: 'ana@bookme.md' };
    const items = [
      salon('n1', { ...ofOneOwner, name: 'Atelier Centru', phone: '+37360024025' }),
      salon('n2', { ...ofOneOwner, name: 'Atelier Nord', phone: '+37360024026' }),
      salon('n3', { ...ofOneOwner, name: 'Atelier Sud', phone: '' }),
      salon('n4', { name: 'Closed Doors', status: 'deleted', ownerName: '', email: '', phone: '' }),
    ];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items }),
    });

    await signIn(page, ADMIN, '/salons?status=all&sort=name&dir=asc');

    const rows = page.getByTestId('salon-row');
    await expect(rows.locator('td:nth-child(1)')).toHaveText(
      ['Atelier Centru +37360024025', 'Atelier Nord +37360024026', 'Atelier Sud', 'Closed Doors'],
      { useInnerText: true },
    );
    await expect(rows.locator('td:nth-child(3)')).toHaveText(
      ['Ana Rusu ana@bookme.md', 'Ana Rusu ana@bookme.md', 'Ana Rusu ana@bookme.md', '—'],
      { useInnerText: true },
    );
    // A row with nothing under either name is one line high: no empty one is kept for it.
    const heightOf = async (index: number) => (await rows.nth(index).boundingBox())!.height;
    expect(await heightOf(3)).toBeLessThan(await heightOf(2));
  });

  test('a Салон named with spaces only shows «—» in the list and on its card, by a link that can be pressed', async ({
    page,
    mockBackend,
  }) => {
    const nameless = salon('s5', { name: '   ', ownerName: '  ' });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [nameless] }),
      'GET /admin/salons/s5': apiOk({
        ...nameless,
        timezone: 'Europe/Chisinau',
        shortLinks: { random: null, handle: null },
        otherSalons: [{ salonId: 's6', name: '   ', isPrimary: true, blocked: false }],
      }),
      'GET /admin/salons/s5/appointments/upcoming-count': apiOk({ count: 0 }),
    });
    await signIn(page, ADMIN, '/salons');

    await expect(page.getByTestId('salon-row').locator('td:nth-child(3)')).toHaveText(
      '— s5@bookme.md',
      { useInnerText: true },
    );
    await page.getByRole('link', { name: '—', exact: true }).click();

    await expect(page.getByTestId('card-title')).toHaveText('—');
    await expect(page.getByTestId('field-name')).toHaveText('—');
    await expect(page.getByTestId('field-owner')).toHaveText('—');
    await expect(page.getByTestId('other-salon').getByRole('link')).toHaveText('—');
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Клієнти не знайдуть Салон «—»');
  });

  test('searches by name, email and phone, keeping the query in the address', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');

    await page.getByTestId('salons-search').fill('nails');
    await expect(rowNames(page)).toHaveText(['Nails Bar']);
    await expect(page).toHaveURL(/\/salons\?q=nails$/);

    await page.getByTestId('salons-search').fill('s3@bookme');
    await expect(rowNames(page)).toHaveText(['Atelier']);

    await page.getByTestId('salons-search').fill('69 555');
    await expect(rowNames(page)).toHaveText(['Nails Bar']);

    await page.getByTestId('salons-search').fill('');
    await expect(rowNames(page)).toHaveCount(3);
    await expect(page).toHaveURL(/\/salons$/);
  });

  test('tells a screen reader how many each search has found, in a region that is always there', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await page.goto('/salons');
    // One region from the sign-in form on: a new one is not announced with the text it comes with.
    const announced = await listenTo(page.getByTestId('announcements'));
    await submitPassword(page, ADMIN.email);
    await submitTotp(page, VALID_TOTP);
    await expect.poll(announced).toEqual(['Знайдено: 3']);

    const search = page.getByTestId('salons-search');
    await search.fill('nails');
    await expect.poll(announced).toEqual(['Знайдено: 3', 'Знайдено: 1']);
    await expect(page.getByTestId('announcements')).toHaveText('Знайдено: 1');

    // As many as before, and said again: it is another answer.
    await search.fill('atelier');
    await expect.poll(announced).toEqual(['Знайдено: 3', 'Знайдено: 1', 'Знайдено: 1']);

    // Another order finds nothing new.
    await page.getByRole('columnheader', { name: 'Назва' }).click();
    await expect(page).toHaveURL(/sort=name/);
    await search.fill('zzz');
    await expect
      .poll(announced)
      .toEqual(['Знайдено: 3', 'Знайдено: 1', 'Знайдено: 1', 'Нічого не знайдено.']);
    await expect(search).toBeFocused();
  });

  test('filters by state and city; Deleted salons appear only on request, clearly marked', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');

    await pick(page, 'salons-status-filter', 'Видалений');
    await expect(rowNames(page)).toHaveText(['Closed Doors']);
    await expect(page.getByTestId('salon-row')).toHaveAttribute('data-status', 'deleted');
    await expect(page.getByTestId('salon-status')).toHaveText('Видалений');
    await expect(page).toHaveURL(/status=deleted/);

    await pick(page, 'salons-status-filter', 'Активний');
    await pick(page, 'salons-city-filter', 'Bălți');
    await expect(rowNames(page)).toHaveText(['Nails Bar']);
    await expect(page).toHaveURL(/status=active/);
    await expect(page).toHaveURL(/city=0300000/);
  });

  test('the city filter offers «Chișinău» when it is typed without the Romanian letters', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');
    await expect(rowNames(page)).toHaveCount(3);
    const filter = page.getByTestId('salons-city-filter');

    await expect(async () => {
      await filter.click({ timeout: 2_000 });
      await page.locator('.p-select-filter').fill('chisinau', { timeout: 2_000 });
      await expect(page.getByRole('option')).toHaveText(['Chișinău'], { timeout: 2_000 });
      await page.getByRole('option', { name: 'Chișinău' }).click({ timeout: 2_000 });
      await expect(filter).toContainText('Chișinău', { timeout: 2_000 });
    }).toPass();

    await expect(rowNames(page)).toHaveText(['Beauty Lab', 'Atelier']);
  });

  test('the census filter a dashboard tile links to is on the screen, and can be undone there', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    // What «усього» on the dashboard opens: everyone, Видалені among them.
    await signIn(page, ADMIN, '/salons?status=all');

    await expect(rowNames(page)).toHaveCount(4);
    await expect(page.getByTestId('salons-status-filter')).toContainText('Усі, разом із Видаленими');

    await pick(page, 'salons-status-filter', 'Активний');
    await expect(rowNames(page)).toHaveText(['Beauty Lab', 'Nails Bar']);
    await expect(page).toHaveURL(/status=active/);
  });

  test('sorts by a column header, both ways', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');

    await page.getByRole('columnheader', { name: 'Рейтинг' }).click();
    await expect(rowNames(page)).toHaveText(['Nails Bar', 'Atelier', 'Beauty Lab']);
    await expect(page).toHaveURL(/sort=rating&dir=asc/);

    await page.getByRole('columnheader', { name: 'Рейтинг' }).click();
    await expect(rowNames(page)).toHaveText(['Beauty Lab', 'Atelier', 'Nails Bar']);
    await expect(page).toHaveURL(/sort=rating$/);
  });

  test('restores the whole table state from a link', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });

    await signIn(page, ADMIN, '/salons?q=a&status=blocked&sort=name&dir=asc');

    await expect(rowNames(page)).toHaveText(['Atelier']);
    await expect(page.getByTestId('salons-search')).toHaveValue('a');
    await expect(page.getByTestId('salons-status-filter')).toContainText('Заблокований');
    await expect(page.getByRole('columnheader', { name: 'Назва' })).toHaveAttribute('aria-sort', 'ascending');

    await page.reload();
    await expect(rowNames(page)).toHaveText(['Atelier']);
  });

  test('Back restores the previous search instead of re-pushing the typed one', async ({ page, mockBackend }) => {
    await page.clock.install();
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');
    await pick(page, 'salons-status-filter', 'Заблокований');
    await expect(rowNames(page)).toHaveText(['Atelier']);

    // Back comes within the pause of the search: after it the search is a step already.
    await stopClock(page);
    await page.getByTestId('salons-search').fill('zzz');
    await page.goBack();
    await page.clock.resume();

    await expect(page).toHaveURL(/\/salons$/);
    await expect(page.getByTestId('salons-search')).toHaveValue('');
    await expect(rowNames(page)).toHaveCount(3);
  });

  test('Back takes away a typed search alone, however slowly it was typed', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');
    const search = page.getByTestId('salons-search');
    await choose(page.getByTestId('salons-status-filter'), 'Активний');
    await expect(page).toHaveURL(/\/salons\?status=active$/);

    for (const typed of ['n', 'nai', 'nails']) {
      await search.fill(typed);
      await expect(page).toHaveURL(new RegExp(`/salons\\?q=${typed}&status=active$`));
    }
    await expect(rowNames(page)).toHaveText(['Nails Bar']);

    await page.goBack();
    await expect(page).toHaveURL(/\/salons\?status=active$/);
    await expect(search).toHaveValue('');
    await expect(rowNames(page)).toHaveText(['Beauty Lab', 'Nails Bar']);
  });

  test('a filter chosen over a search and the letters typed after it are two more steps', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');
    const search = page.getByTestId('salons-search');

    await search.fill('at');
    await expect(page).toHaveURL(/\/salons\?q=at$/);
    await choose(page.getByTestId('salons-status-filter'), 'Заблокований');
    await expect(page).toHaveURL(/\/salons\?q=at&status=blocked$/);
    for (const typed of ['atel', 'atelier']) {
      await search.fill(typed);
      await expect(page).toHaveURL(new RegExp(`/salons\\?q=${typed}&status=blocked$`));
    }

    await page.goBack();
    await expect(page).toHaveURL(/\/salons\?q=at&status=blocked$/);
    await expect(search).toHaveValue('at');
    await page.goBack();
    await expect(page).toHaveURL(/\/salons\?q=at$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/salons$/);
    await expect(search).toHaveValue('');
  });

  test('an emptied search is a step as well, and so is one typed after it or after Back', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await signIn(page, ADMIN, '/salons');
    const search = page.getByTestId('salons-search');
    const type = async (text: string, address: RegExp) => {
      await search.fill(text);
      await expect(page).toHaveURL(address);
    };
    const back = async (address: RegExp, text: string) => {
      await page.goBack();
      await expect(page).toHaveURL(address);
      await expect(search).toHaveValue(text);
    };
    await type('nails', /\?q=nails$/);
    await type('', /\/salons$/);
    await type('atelier', /\?q=atelier$/);

    await back(/\/salons$/, '');
    await back(/\?q=nails$/, 'nails');
    await expect(rowNames(page)).toHaveText(['Nails Bar']);

    await type('nails b', /\?q=nails%20b$/);
    await back(/\?q=nails$/, 'nails');
    await back(/\/salons$/, '');
  });

  test('letters typed and taken back within one pause are no step', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.install();
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    // A page past the end shows the last one; its address must not be put right by a step.
    await signIn(page, ADMIN, '/salons?page=9');
    await expect(rowNames(page)).toHaveCount(3);
    const search = page.getByTestId('salons-search');

    await stopClock(page);
    await search.fill('n');
    await search.fill('');
    await page.clock.runFor(1_000);
    await page.clock.resume();
    await search.fill('nails');
    await expect(page).toHaveURL(/\/salons\?q=nails$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/salons\?page=9$/);
    await expect(rowNames(page)).toHaveCount(3);
  });

  test('pages in the browser and keeps the page in the address', async ({ page, mockBackend }) => {
    const many = Array.from({ length: 30 }, (_, i) => salon(`m${i}`, { name: `Salon ${String(i).padStart(2, '0')}` }));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: many }),
    });
    await signIn(page, ADMIN, '/salons?sort=name&dir=asc');
    await expect(rowNames(page)).toHaveCount(25);

    await page.getByRole('button', { name: 'Наступна сторінка' }).click();

    await expect(rowNames(page)).toHaveCount(5);
    await expect(rowNames(page).first()).toHaveText('Salon 25');
    await expect(page).toHaveURL(/page=2/);
  });

  test.describe('the paginator from the keyboard', () => {
    const nameOf = (index: number) => `Salon ${String(index).padStart(2, '0')}`;
    const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
    /** Presses Enter on the button once for each of the pages, and sees that it has opened. */
    const pressThrough = async (page: Page, name: string, ...pages: number[]) => {
      await button(page, name).focus();
      for (const shown of pages) {
        await page.keyboard.press('Enter');
        await expect(button(page, String(shown))).toHaveAttribute('aria-current', 'page');
        await expect(rowNames(page).first()).toHaveText(nameOf((shown - 1) * 25));
      }
    };

    test.beforeEach(async ({ page, mockBackend }) => {
      const items = Array.from({ length: 100 }, (_, i) => salon(`m${i}`, { name: nameOf(i) }));
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items }),
      });
      await signIn(page, ADMIN, '/salons?sort=name&dir=asc');
      await expect(rowNames(page)).toHaveCount(25);
    });

    test('Tab passes both buttons that lead nowhere on page 1', async ({ page }) => {
      await rowNames(page).last().focus();
      await page.keyboard.press('Tab');
      await expect(button(page, '1')).toBeFocused();

      await pressThrough(page, 'Наступна сторінка', 2);
      await rowNames(page).last().focus();
      await page.keyboard.press('Tab');
      await expect(button(page, 'Перша сторінка')).toBeFocused();
    });

    test('on the last page and on the first the focus is on the number of the page', async ({
      page,
    }) => {
      await pressThrough(page, 'Остання сторінка', 4);
      await expect(button(page, '4')).toBeFocused();

      await pressThrough(page, 'Попередня сторінка', 3, 2);
      await expect(button(page, 'Попередня сторінка')).toBeFocused();
      await pressThrough(page, 'Попередня сторінка', 1);
      await expect(button(page, '1')).toBeFocused();

      await pressThrough(page, 'Наступна сторінка', 2, 3);
      await expect(button(page, 'Наступна сторінка')).toBeFocused();
      await pressThrough(page, 'Наступна сторінка', 4);
      await expect(button(page, '4')).toBeFocused();

      await pressThrough(page, 'Перша сторінка', 1);
      await expect(button(page, '1')).toBeFocused();
    });
  });

  // Beside the menu the workspace scrolls, under it the window does.
  for (const width of [1440, 700]) {
    test.describe(`scrolled at ${width}px`, () => {
      const MANY = Array.from({ length: 60 }, (_, i) =>
        salon(`m${i}`, { name: `Salon ${String(i).padStart(2, '0')}` }),
      );
      const NARROWED = '/salons?q=salon&sort=name&dir=asc&page=2';
      const LEFT_AT = 700;
      /** The 14th of page 2: on the screen with the list scrolled to LEFT_AT, off it at the top. */
      const OPENED = MANY[38];

      test.beforeEach(async ({ page, mockBackend }) => {
        await page.setViewportSize({ width, height: 900 });
        await mockBackend(ADMIN, {
          'GET /admin/me': ME,
          'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: MANY }),
          'GET /admin/salons/m38': apiOk({
            ...OPENED,
            timezone: 'Europe/Chisinau',
            shortLinks: { random: null, handle: null },
          }),
          'GET /admin/salons/m38/masters': apiOk({ items: [] }),
          'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
        });
      });

      const openFromTheMiddle = async (page: Page) => {
        await signIn(page, ADMIN, NARROWED);
        const row = page.getByTestId('salon-row').filter({ hasText: OPENED.name });
        await expect(row).toBeVisible();
        await scrollPageTo(page, LEFT_AT);
        await pressInPlace(row.getByText('Chișinău'));
        await expect(page.getByTestId('card-title')).toHaveText(OPENED.name);
        return row;
      };

      test('Back from a card shows the rows that were on the screen', async ({ page }) => {
        const row = await openFromTheMiddle(page);

        await page.goBack();

        await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);
        await expect(row).toBeInViewport();
      });

      test('«До списку …» shows them as well, after the tabs of the card too', async ({ page }) => {
        const row = await openFromTheMiddle(page);
        const tab = (name: string) => page.getByTestId('card-tab').filter({ hasText: name });
        await tab('Історія').click();
        await expect(page.getByTestId('history-empty')).toBeVisible();
        await tab('Список майстрів').click();
        await expect(page).toHaveURL(/\/salons\/m38\/roster$/);

        await page.getByTestId('card-back').click();

        await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);
        await expect(row).toBeInViewport();
        expect(new URL(page.url()).search).toBe(new URL(NARROWED, page.url()).search);
      });

      test('a page chosen in the paginator starts from its first row, and Back returns to it', async ({
        page,
      }) => {
        await signIn(page, ADMIN, '/salons?sort=name&dir=asc');
        const second = page.getByRole('button', { name: '2', exact: true });
        await second.scrollIntoViewIfNeeded();
        const left = await scrollOf(page);
        expect(left).toBeGreaterThan(LEFT_AT);

        await pressInPlace(second);

        await expect(rowNames(page).first()).toHaveText('Salon 25');
        await expect(rowNames(page).first()).toBeInViewport();
        expect(await scrollOf(page)).toBe(0);

        await page.goBack();
        await expect(rowNames(page).first()).toHaveText('Salon 00');
        await expect.poll(() => scrollOf(page)).toBe(left);
      });
    });
  }

  test('"Refresh" asks the backend to rebuild the list', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': (url) =>
        url.searchParams.get('refresh') === 'true'
          ? apiOk({
              builtAt: '2026-09-20T10:07:00.000Z',
              items: [salon('s9', { name: 'Brand New' })],
            })
          : SALONS,
    });
    await signIn(page, ADMIN, '/salons');
    await expect(rowNames(page)).toHaveCount(3);
    const before = await page.getByTestId('salons-built-at').textContent();

    await page.getByTestId('salons-refresh').click();

    await expect(rowNames(page)).toHaveText(['Brand New']);
    await expect(page.getByTestId('salons-built-at')).not.toHaveText(before ?? '');
  });

  test('a click on a row opens the salon card', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      // The card's own fields are `salon-card.spec.ts`'s business; here it only has to open.
      'GET /admin/salons/s1': apiOk({
        salonId: 's1',
        name: 'Beauty Lab',
        status: 'active',
        timezone: 'Europe/Chisinau',
        shortLinks: { random: null, handle: null },
      }),
    });
    await signIn(page, ADMIN, '/salons');

    await page.getByTestId('salon-row').first().getByText('Ana Rusu').click();

    await expect(page).toHaveURL(/\/salons\/s1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
  });
});
