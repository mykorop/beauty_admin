import { apiError, apiOk } from './fixtures/api-mock';
import { ADMIN, NO_DETAILED_STATS, expect, signIn, test } from './fixtures/app.fixture';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const counts = (total: number, active: number, blocked: number, deleted: number) => ({
  total,
  active,
  blocked,
  deleted,
});

const STATS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  salons: counts(4, 2, 1, 1),
  independentMasters: counts(3, 3, 0, 0),
  salonMasters: counts(7, 5, 1, 1),
  clients: counts(12, 11, 1, 0),
});

const salon = (salonId: string, overrides: Record<string, unknown> = {}) => ({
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

/** The very four Салони the stats above counted, so a tile's figure can be checked against a list. */
const SALONS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [
    salon('s1', { name: 'Beauty Lab' }),
    salon('s2', { name: 'Nails Bar' }),
    salon('s3', { name: 'Atelier', status: 'blocked' }),
    salon('s4', { name: 'Closed Doors', status: 'deleted' }),
  ],
});

const client = (clientId: string, overrides: Record<string, unknown> = {}) => ({
  clientId,
  name: clientId,
  email: `${clientId}@bookme.md`,
  phone: '+37360000000',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const CLIENTS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [client('c1'), client('c2', { status: 'blocked' })],
});

test.describe('dashboard', () => {
  test('is where signing in lands, with the counters and when they were built', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('section-title')).toHaveText('Дашборд');
    await expect(page.getByTestId('tile-salons-total')).toContainText('4');
    await expect(page.getByTestId('tile-salons-active')).toContainText('2');
    await expect(page.getByTestId('tile-salons-blocked')).toContainText('1');
    await expect(page.getByTestId('tile-salons-deleted')).toContainText('1');
    await expect(page.getByTestId('dashboard-group-independentMasters')).toContainText('Незалежні майстри');
    await expect(page.getByTestId('tile-clients-total')).toContainText('12');
    await expect(page.getByTestId('dashboard-built-at')).toHaveText(/^Оновлено \d/);
  });

  test('in Russian the age of the figures reads «Обновлено» and the date, no «в» between', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await page.addInitScript(() => localStorage.setItem('bookme.admin.language', 'ru'));

    await signIn(page, ADMIN);

    await expect(page.getByTestId('dashboard-built-at')).toHaveText(/^Обновлено \d/);
  });

  test('in Romanian each group words its states for what it counts: saloane, but clienți', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('tile-salons-total')).toContainText('4');

    await page.getByTestId('language-switcher').click();
    await page.getByRole('option', { name: 'Română' }).click();

    await expect(page.getByTestId('tile-salons-active')).toContainText('Active');
    await expect(page.getByTestId('tile-salons-blocked')).toContainText('Blocate');
    await expect(page.getByTestId('tile-salons-deleted')).toContainText('Șterse');
    await expect(page.getByTestId('tile-clients-blocked')).toContainText('Blocați');
  });

  test('a tile opens its list filtered to exactly what it counted', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': SALONS,
    });
    await signIn(page, ADMIN);

    await page.getByTestId('tile-salons-blocked').click();

    await expect(page).toHaveURL(/\/salons\?status=blocked$/);
    await expect(page.getByTestId('salon-name')).toHaveText(['Atelier']);
    await expect(page.getByTestId('salons-status-filter')).toContainText('Заблокований');
  });

  test('«усього» opens the list showing Видалені too, so the figure matches the rows', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': SALONS,
    });
    await signIn(page, ADMIN);

    await page.getByTestId('tile-salons-total').click();

    await expect(page).toHaveURL(/\/salons\?status=all$/);
    await expect(page.getByTestId('salon-name')).toHaveCount(4);
    await expect(page.getByTestId('salons-total')).toContainText('4');
  });

  test('a Клієнти tile opens the Клієнти table, not the Салони one', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/clients': CLIENTS,
    });
    await signIn(page, ADMIN);

    await page.getByTestId('tile-clients-blocked').click();

    await expect(page).toHaveURL(/\/clients\?status=blocked$/);
    await expect(page.getByTestId('client-name')).toHaveText(['c2']);
  });

  test('Майстри салону are counted but not clickable: the panel has no list of them', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('tile-salonMasters-total')).toContainText('7');
    await expect(page.getByTestId('tile-salonMasters-total')).not.toHaveRole('link');
    await expect(page.getByTestId('dashboard-hint-salonMasters')).toContainText('Списку майстрів');
    await expect(page.getByTestId('dashboard-hint-salons')).toHaveCount(0);
  });

  for (const language of ['uk', 'ru', 'ro']) {
    test(`every counter label stays inside its tile in ${language}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (code) => localStorage.setItem('bookme.admin.language', code),
        language,
      );
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': STATS,
        'GET /admin/stats/detailed': NO_DETAILED_STATS,
      });
      await signIn(page, ADMIN);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expect(page.locator('.metric-tile')).toHaveCount(16);
      await page.evaluate(() => document.fonts.ready);

      // Four groups in a row, the same row with more room, two groups in a row, one group.
      for (const width of [1280, 1440, 768, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const overflowing = await page.locator('.metric-tile').evaluateAll((tiles) =>
          tiles.flatMap((tile) => {
            const label = tile.querySelector('.metric-label')!;
            const text = document.createRange();
            text.selectNodeContents(label);
            const contentRight =
              tile.getBoundingClientRect().right - parseFloat(getComputedStyle(tile).paddingRight);
            const past = text.getBoundingClientRect().right - contentRight;
            return past > 0.5 ? [`${label.textContent} +${past.toFixed(1)}px`] : [];
          }),
        );
        expect(overflowing, `labels past their tile at ${width}px`).toEqual([]);
      }
    });
  }

  test('«Оновити» asks the backend to rebuild the listings behind the counters', async ({ page, mockBackend }) => {
    let served = 0;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': (url) =>
        url.searchParams.get('refresh') === 'true'
          ? apiOk({
              builtAt: '2026-09-20T11:00:00.000Z',
              salons: counts(5, 3, 1, 1),
              independentMasters: counts(3, 3, 0, 0),
              salonMasters: counts(7, 5, 1, 1),
              clients: counts(12, 11, 1, 0),
            })
          : (served++, STATS),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('tile-salons-total')).toContainText('4');

    await page.getByTestId('dashboard-refresh').click();

    await expect(page.getByTestId('tile-salons-total')).toContainText('5');
    expect(served).toBe(1);
    expect(mock.unmatched).toEqual([]);
  });

  test('a refusal leaves the screen readable and the toast worded', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': apiError(500, 'INTERNAL_SERVER_ERROR', 'boom'),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);

    await expect(page.getByTestId('dashboard-empty')).toContainText('Не вдалося завантажити показники');
    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
  });

  test('a refresh API Gateway refuses itself is worded, not shown as a status code', async ({
    page,
    mockBackend,
  }) => {
    let refuse = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': () =>
        refuse ? { status: 503, body: { message: 'Service Unavailable' } } : STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('tile-salons-total')).toContainText('4');

    refuse = true;
    await page.getByTestId('dashboard-refresh').click();

    const toast = page.getByTestId('toast');
    await expect(toast).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(toast).not.toContainText('HTTP_503');
    await expect(page.getByTestId('tile-salons-total')).toContainText('4');
  });
});
