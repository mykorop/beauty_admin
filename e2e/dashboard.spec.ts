import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import {
  ADMIN,
  NO_DETAILED_STATS,
  expect,
  signIn,
  switchLanguage,
  test,
} from './fixtures/app.fixture';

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

/** The query that makes admin-api rebuild a listing; without it the one it keeps is served. */
const REBUILD = '?refresh=true';

/** Every list a tile opens, and how each names its parts. */
const LISTS = [
  {
    path: '/salons',
    call: 'GET /admin/salons',
    group: 'salons',
    menu: 'Салони',
    testId: 'salons',
    row: 'salon-name',
  },
  {
    path: '/independent-masters',
    call: 'GET /admin/masters',
    group: 'independentMasters',
    menu: 'Незалежні майстри',
    testId: 'masters',
    row: 'master-name',
  },
  {
    path: '/clients',
    call: 'GET /admin/clients',
    group: 'clients',
    menu: 'Клієнти',
    testId: 'clients',
    row: 'client-name',
  },
];

/** Any of these lists, built at that time of the day, with one profile in it. */
const listBuiltAt = (time: string, name: string, status: 'active' | 'blocked') =>
  apiOk({
    builtAt: `2026-09-20T${time}:00.000Z`,
    // Each list identifies its rows by an id of its own and ignores the other two.
    items: [salon('p1', { masterId: 'p1', clientId: 'p1', name, status })],
  });

/** The dashboard built at that time, with one Заблокований in each of these lists. */
const oneBlockedAt = (time: string) =>
  apiOk({
    builtAt: `2026-09-20T${time}:00.000Z`,
    salons: counts(1, 0, 1, 0),
    independentMasters: counts(1, 0, 1, 0),
    salonMasters: counts(0, 0, 0, 0),
    clients: counts(1, 0, 1, 0),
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

  test('a figure of thousands is written by the language, also after a switch', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': apiOk({
        builtAt: '2026-09-20T10:00:00.000Z',
        salons: counts(4, 2, 1, 1),
        independentMasters: counts(3, 3, 0, 0),
        // The one group whose tiles are no links.
        salonMasters: counts(12345, 12343, 1, 1),
        clients: counts(1803, 1539, 264, 0),
      }),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);
    const figure = (tile: string) => page.getByTestId(`tile-${tile}`).locator('.metric-count');

    // A regular expression: a string would take U+00A0 for the space a line may end at.
    await expect(figure('clients-total')).toHaveText(/^1\u00a0803$/);
    await expect(figure('clients-active')).toHaveText(/^1\u00a0539$/);
    await expect(figure('clients-blocked')).toHaveText(/^264$/);
    await expect(figure('salonMasters-total')).toHaveText(/^12\u00a0345$/);

    await switchLanguage(page, 'Română');
    await expect(figure('clients-total')).toHaveText('1.803');
    await expect(figure('salonMasters-total')).toHaveText('12.345');

    await switchLanguage(page, 'Русский');
    await expect(figure('clients-total')).toHaveText(/^1\u00a0803$/);
    await expect(figure('salonMasters-total')).toHaveText(/^12\u00a0345$/);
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

  for (const list of LISTS) {
    test(`${list.path} opened from a tile is rebuilt when it is older than the dashboard`, async ({
      page,
      mockBackend,
    }) => {
      const asked: string[] = [];
      const rebuilt = listBuiltAt('10:26', 'Atelier', 'blocked');
      const answer = holdResponse(rebuilt);
      // The copy the list is served from: the one from before the Блокування, until it is rebuilt.
      let kept = listBuiltAt('10:24', 'Atelier', 'active');
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': oneBlockedAt('10:25'),
        'GET /admin/stats/detailed': NO_DETAILED_STATS,
        [list.call]: (url) => {
          asked.push(url.search);
          if (url.search !== REBUILD) {
            return kept;
          }
          kept = rebuilt;
          return answer.respond();
        },
      });
      const rows = page.getByTestId(list.row);
      const menu = page.getByTestId('sidebar');

      // Before any dashboard the age of the list is measured by nothing.
      await signIn(page, ADMIN, list.path);
      await expect(rows).toHaveText(['Atelier']);
      await expect.poll(() => asked).toEqual(['']);

      await menu.getByRole('link', { name: 'Дашборд', exact: true }).click();
      await page.getByTestId(`tile-${list.group}-blocked`).click();
      await answer.requested;
      await expect(page).toHaveURL(`${list.path}?status=blocked`);
      await expect(page.getByTestId(`${list.testId}-search`)).toBeVisible();
      // Nothing is said of the older list, which has no Заблоковані.
      await expect(page.getByTestId(`${list.testId}-empty`)).toHaveCount(0);
      await expect(page.getByTestId(`${list.testId}-total`)).toHaveCount(0);

      await answer.release();
      await expect(rows).toHaveText(['Atelier']);
      await expect(page.getByTestId(`${list.testId}-total`)).toHaveText('Знайдено: 1');
      await expect.poll(() => asked).toEqual(['', '', REBUILD]);

      // The rebuilt list is newer than the dashboard, however often one follows the other.
      await menu.getByRole('link', { name: 'Дашборд', exact: true }).click();
      await page.getByTestId(`tile-${list.group}-blocked`).click();
      await expect(rows).toHaveText(['Atelier']);
      await expect.poll(() => asked).toEqual(['', '', REBUILD, '']);
      await page.reload();
      await expect(rows).toHaveText(['Atelier']);
      await expect.poll(() => asked).toEqual(['', '', REBUILD, '', '']);
    });

    test(`${list.path} opened from the menu is rebuilt after «Оновити» on the dashboard`, async ({
      page,
      mockBackend,
    }) => {
      const asked: string[] = [];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': (url) => oneBlockedAt(url.search === REBUILD ? '10:25' : '10:20'),
        'GET /admin/stats/detailed': NO_DETAILED_STATS,
        [list.call]: (url) => {
          asked.push(url.search);
          return url.search === REBUILD
            ? listBuiltAt('10:26', 'Rebuilt', 'blocked')
            : listBuiltAt('10:24', 'Older', 'active');
        },
      });
      const rows = page.getByTestId(list.row);
      const menu = page.getByTestId('sidebar');
      await signIn(page, ADMIN);
      await expect(page.getByTestId('dashboard-built-at')).toHaveText(/:20$/);

      await menu.getByRole('link', { name: list.menu, exact: true }).click();
      await expect(rows).toHaveText(['Older']);
      await expect.poll(() => asked).toEqual(['']);

      await menu.getByRole('link', { name: 'Дашборд', exact: true }).click();
      // The button takes a click once the figures have arrived.
      await expect(page.getByTestId('dashboard-built-at')).toHaveText(/:20$/);
      await page.getByTestId('dashboard-refresh').click();
      await expect(page.getByTestId('dashboard-built-at')).toHaveText(/:25$/);
      await menu.getByRole('link', { name: list.menu, exact: true }).click();

      await expect(rows).toHaveText(['Rebuilt']);
      await expect.poll(() => asked).toEqual(['', '', REBUILD]);
    });
  }

  test('a list that is older even when rebuilt is shown, and its own «Оновити» asks once', async ({
    page,
    mockBackend,
  }) => {
    const asked: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': oneBlockedAt('10:25'),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': (url) => {
        asked.push(url.search);
        return listBuiltAt('10:24', `Answer ${asked.length}`, 'blocked');
      },
    });
    await signIn(page, ADMIN);
    const rows = page.getByTestId('salon-name');

    await page.getByTestId('tile-salons-blocked').click();
    await expect(rows).toHaveText(['Answer 2']);
    await expect.poll(() => asked).toEqual(['', REBUILD]);

    await page.getByTestId('salons-refresh').click();
    await expect(rows).toHaveText(['Answer 3']);
    await expect.poll(() => asked).toEqual(['', REBUILD, REBUILD]);
  });

  test('a list whose rebuild is refused is the older one, under its own time', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': oneBlockedAt('10:25'),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': (url) =>
        url.search === REBUILD
          ? apiError(500, 'INTERNAL_SERVER_ERROR')
          : listBuiltAt('10:24', 'Older', 'blocked'),
    });
    await signIn(page, ADMIN);

    await page.getByTestId('tile-salons-blocked').click();

    await expect(page.getByTestId('salon-name')).toHaveText(['Older']);
    await expect(page.getByTestId('salons-built-at')).toHaveText(/:24$/);
    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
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
