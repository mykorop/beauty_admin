import type { Page } from '@playwright/test';
import { listenTo } from './fixtures/announcements';
import { detailedStatsResult as result } from './fixtures/detailed-stats';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  LANGUAGES,
  NO_DETAILED_STATS,
  expect,
  signIn,
  switchLanguage,
  test,
} from './fixtures/app.fixture';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

/** How often the dashboard asks how a run is getting on: `TABLE_RUN_POLL_MS` of the app. */
const POLL_MS = 2_000;

/** A result is two polls away at most. */
const FOLLOW = { timeout: 10_000 };

const run = (overrides: Record<string, unknown> = {}) => ({
  runId: 'run-1',
  status: 'running',
  startedAt: '2026-09-23T09:00:00.000Z',
  finishedAt: null,
  scannedItems: 0,
  estimatedItems: null,
  errorCode: null,
  ...overrides,
});


const detailed = (state: { run: unknown; result: unknown }): MockResponse => apiOk(state);

/** The Видалений Салон the stuck Майстер of the list above is left on — as its card reads it. */
const deletedSalon = {
  salonId: 'dead',
  name: 'Salon Ex',
  ownerName: 'Dan Ex',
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
  email: 'dan@salon-ex.md',
  timezone: 'Europe/Chisinau',
  rating: 0,
  reviewCount: 0,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'deleted',
  deletedAt: '2026-06-01T10:00:00.000Z',
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-06-01T10:00:00.000Z',
};

/** His place on that Ростер. */
const stuckMaster = {
  masterId: 'm9',
  isOwner: false,
  masterName: 'Ion Rusu',
  masterAvatar: '',
  email: 'ion@bookme.md',
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 0,
  reviewCount: 0,
  joinedAt: '2026-02-01T10:00:00.000Z',
  updatedAt: null,
};

/** A result whose every column of the 30-day charts is as tall as the plot. */
const allTall = () => {
  const days = Array.from({ length: 30 }, (_, index) =>
    new Date(Date.UTC(2026, 7, 25 + index)).toISOString().slice(0, 10),
  );
  const state = { upcoming: 0, pastBooked: 0, completed: 4, cancelled: 0, noShow: 0 };
  return result({
    growth: {
      daily: days.map((day) => ({ day, salons: 4, masters: 4, clients: 4 })),
      weekly: [],
      undated: 0,
    },
    appointments: { daily: days.map((day) => ({ day, ...state })), undated: 0 },
    value: {
      currency: 'MDL',
      daily: days.map((day) => ({ day, past: 400, ahead: 0 })),
      unconverted: 0,
    },
  });
};

/** Which column the chart has marked as read, and whether its tooltip lies over any part of it. */
const readColumn = (page: Page, chart: string) =>
  page.getByTestId(chart).evaluate((host, tooltipId) => {
    const tooltip = host.querySelector(`[data-testid="${tooltipId}"]`)?.getBoundingClientRect();
    const slot = host.querySelector('svg rect')?.getBoundingClientRect();
    if (!tooltip || !slot) {
      return null;
    }
    const columns = [...host.querySelectorAll('svg path')].map((path) =>
      path.getBoundingClientRect(),
    );
    const index = columns.findIndex(({ left, right }) => {
      const center = (left + right) / 2;
      return center > slot.left && center < slot.right;
    });
    const column = columns[index];
    if (!column) {
      return null;
    }
    return {
      index,
      covered:
        tooltip.left < column.right &&
        tooltip.right > column.left &&
        tooltip.top < column.bottom &&
        tooltip.bottom > column.top,
    };
  }, `${chart}-tooltip`);

/** What a screen reader calls the switch groups, the tables and the table buttons of the section. */
const NAMES = {
  uk: {
    groups: ['Період', 'Реєстрації', 'Потребують уваги'],
    tables: [
      'Топ за 30 днів Салони',
      'Топ за 30 днів Незалежні майстри',
      'Топ за 30 днів Міста',
      'Потребують уваги',
    ],
    charts: ['Салони', 'Майстри', 'Клієнти', 'Записи за днями', 'Вартість Записів'],
    show: 'Показати таблицею',
    hide: 'Показати графіком',
  },
  ru: {
    groups: ['Период', 'Регистрации', 'Требуют внимания'],
    tables: [
      'Топ за 30 дней Салоны',
      'Топ за 30 дней Независимые мастера',
      'Топ за 30 дней Города',
      'Требуют внимания',
    ],
    charts: ['Салоны', 'Мастера', 'Клиенты', 'Записи по дням', 'Стоимость Записей'],
    show: 'Показать таблицей',
    hide: 'Показать графиком',
  },
  ro: {
    groups: ['Perioadă', 'Înregistrări', 'Necesită atenție'],
    tables: [
      'Top pe 30 de zile Saloane',
      'Top pe 30 de zile Maeștri independenți',
      'Top pe 30 de zile Orașe',
      'Necesită atenție',
    ],
    charts: ['Saloane', 'Maeștri', 'Clienți', 'Programări pe zile', 'Valoarea programărilor'],
    show: 'Arată ca tabel',
    hide: 'Arată ca grafic',
  },
} as const;

/** How many lines of text each element is tall. */
const linesOf = (elements: Element[]) =>
  elements.map((element) =>
    Math.round(
      element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight),
    ),
  );

/** How many lines the text of each cell takes: the cell itself is as tall as its row. */
const textLinesOf = (cells: Element[]) =>
  cells.map((cell) => {
    const text = document.createRange();
    text.selectNodeContents(cell);
    return Math.round(
      text.getBoundingClientRect().height / parseFloat(getComputedStyle(cell).lineHeight),
    );
  });

/** The names that reach past the right edge of their table cell. */
const pastTheirCells = (names: Element[]) =>
  names
    .filter(
      (name) =>
        name.getBoundingClientRect().right > name.closest('td')!.getBoundingClientRect().right,
    )
    .map((name) => name.textContent);

test.describe('Детальна статистика', () => {
  /** The dashboard cut to 30 days, every column of its charts as tall as the plot. */
  const openTallCharts = async (
    page: Page,
    mockBackend: (account: typeof ADMIN, routes: MockRoutes) => Promise<unknown>,
  ) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: allTall(),
      }),
    });
    await signIn(page, ADMIN);
    await page.getByTestId('detailed-stats-period').getByText('30 днів').click();
    await expect(page.getByTestId('chart-value').locator('svg path')).toHaveCount(30);
  };

  test('before the first run the dashboard says so and offers to count', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);

    await expect(page.getByTestId('detailed-stats-never')).toContainText('ще не рахували');
    await expect(page.getByTestId('detailed-stats-run')).toContainText('Порахувати');
    await expect(page.getByTestId('detailed-stats-result')).toHaveCount(0);
  });

  test('says it is loading until its first answer, and counts nothing before it', async ({
    page,
    mockBackend,
  }) => {
    const stored = holdResponse(detailed({ run: run({ status: 'succeeded' }), result: result() }));
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': stored.respond,
      'POST /admin/stats/detailed': { status: 202, ...apiOk(run()) },
    });
    const loading = page.getByTestId('detailed-stats-loading');
    const countButton = page.getByTestId('detailed-stats-run').locator('button');

    await signIn(page, ADMIN);
    await stored.requested;
    await expect(loading).toHaveText('Завантаження…');
    await expect(countButton).toBeDisabled();
    await countButton.click({ force: true });

    await stored.release();
    await expect(page.getByTestId('detailed-stats-result')).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expect(countButton).toBeEnabled();
    expect(mock.bodies['POST /admin/stats/detailed']).toBeUndefined();
  });

  test('«Порахувати» starts a run, follows it to its end and draws the result', async ({
    page,
    mockBackend,
  }) => {
    let started = false;
    let polls = 0;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': () => {
        if (!started) {
          return NO_DETAILED_STATS;
        }
        polls += 1;
        return polls === 1
          ? detailed({ run: run({ scannedItems: 1250, estimatedItems: 5000 }), result: null })
          : detailed({
              run: run({
                status: 'succeeded',
                finishedAt: '2026-09-23T09:01:00.000Z',
                scannedItems: 5000,
              }),
              result: result(),
            });
      },
      'POST /admin/stats/detailed': () => {
        started = true;
        return { status: 202, ...apiOk(run()) };
      },
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('detailed-stats-never')).toBeVisible();

    await page.getByTestId('detailed-stats-run').click();

    // Followed: the share of the table read so far, while the backend reads it.
    await expect(page.getByTestId('detailed-stats-progress-text')).toContainText(
      /Опрацьовано 1\s?250 з ≈ 5\s?000…/,
      FOLLOW,
    );
    // …and then the result, drawn, with when it was built.
    await expect(page.getByTestId('detailed-stats-result')).toBeVisible(FOLLOW);
    await expect(page.getByTestId('detailed-stats-progress')).toHaveCount(0);
    await expect(page.getByTestId('detailed-stats-built-at')).toContainText('Побудовано');
    await expect(page.getByTestId('detailed-stats-rates')).toContainText('Курс валют від');

    await expect(page.getByTestId('growth-total-clients')).toHaveText('+8');
    await expect(page.getByTestId('chart-growth-salons')).toBeVisible();

    // 16 Записи in the default 90 days. The share counts the 13 due by today, 1 of them cancelled —
    // the days ahead have not had their cancellations yet.
    await expect(page.getByTestId('appointments-total')).toHaveText('16');
    await expect(page.getByTestId('appointments-cancellation-share')).toHaveText(/7,7\s?%/);
    await expect(page.getByTestId('chart-appointments-legend')).toContainText(
      'Минулі «заброньовано»',
    );

    await expect(page.getByTestId('value-past')).toHaveText(/3\s?800\sMDL/);
    await expect(page.getByTestId('value-ahead')).toHaveText(/1\s?350\sMDL/);
    await expect(page.getByTestId('value-not-revenue')).toContainText('Це не виручка');

    expect(mock.bodies['POST /admin/stats/detailed']).toHaveLength(1);
    // Following has stopped with the run: the button is no longer busy.
    await expect(page.getByTestId('detailed-stats-run').locator('button')).toBeEnabled();
  });

  test('a dashboard opened while a run is reading follows it, the last result shown meanwhile', async ({
    page,
    mockBackend,
  }) => {
    let polls = 0;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': () =>
        polls++ === 0
          ? detailed({
              run: run({ runId: 'run-2', scannedItems: 400, estimatedItems: null }),
              result: result(),
            })
          : detailed({
              run: run({ runId: 'run-2', status: 'succeeded', scannedItems: 5200 }),
              result: result({ runId: 'run-2', builtAt: '2026-09-23T12:00:00.000Z' }),
            }),
    });

    await signIn(page, ADMIN);

    // No estimate: the count alone, and the previous result on screen.
    await expect(page.getByTestId('detailed-stats-progress-text')).toHaveText('Опрацьовано 400…');
    await expect(page.getByTestId('detailed-stats-result')).toBeVisible();
    await expect(page.getByTestId('detailed-stats-progress')).toHaveCount(0, FOLLOW);
    expect(polls).toBeGreaterThan(1);
    expect(mock.bodies['POST /admin/stats/detailed']).toBeUndefined();
  });

  test('a screen reader hears that a run started and succeeded, once each, and can ask how far it is', async ({
    page,
    mockBackend,
  }) => {
    let answer: MockResponse = NO_DETAILED_STATS;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': () => answer,
      'POST /admin/stats/detailed': () => {
        answer = detailed({
          run: run({ scannedItems: 1250, estimatedItems: 5000 }),
          result: null,
        });
        return { status: 202, ...apiOk(run()) };
      },
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('detailed-stats-never')).toBeVisible();
    const section = page.getByTestId('detailed-stats');
    const announced = await listenTo(section.getByRole('status'));

    await page.getByTestId('detailed-stats-run').click();

    const bar = section.getByRole('progressbar', { name: 'Обчислення детальної статистики' });
    await expect(bar).toHaveAttribute(
      'aria-valuetext',
      /^Опрацьовано 1\s?250 з ≈ 5\s?000…$/,
      FOLLOW,
    );
    await expect(bar).toHaveAttribute('aria-valuenow', '25');
    // One more poll moves the bar and says nothing.
    answer = detailed({ run: run({ scannedItems: 2500, estimatedItems: 5000 }), result: null });
    await expect(bar).toHaveAttribute('aria-valuenow', '50', FOLLOW);
    expect(await announced()).toEqual(['Обчислення детальної статистики триває.']);

    answer = detailed({ run: run({ status: 'succeeded' }), result: result() });
    await expect(page.getByTestId('detailed-stats-result')).toBeVisible(FOLLOW);
    await expect(bar).toHaveCount(0);
    expect(await announced()).toEqual([
      'Обчислення детальної статистики триває.',
      'Детальна статистика готова.',
    ]);
  });

  test('a run found under way is announced, and has no share while there is no estimate', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({ run: run({ scannedItems: 400 }), result: result() }),
    });
    await signIn(page, ADMIN);

    const section = page.getByTestId('detailed-stats');
    await expect(section.getByRole('status')).toHaveText('Обчислення детальної статистики триває.');
    const bar = section.getByRole('progressbar', { name: 'Обчислення детальної статистики' });
    await expect(bar).toHaveAttribute('aria-valuetext', 'Опрацьовано 400…');
    await expect(bar).not.toHaveAttribute('aria-valuenow');
  });

  test('a result that was there before the dashboard opened is not announced', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result(),
      }),
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('detailed-stats-result')).toBeVisible();
    await expect(page.getByTestId('detailed-stats').getByRole('status')).toHaveText('');
  });

  for (const { code, name } of LANGUAGES) {
    test(`a screen reader tells the switch groups, the tables and the table buttons apart, ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { groups, tables, charts, show, hide } = NAMES[code];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': detailed({
          run: run({ status: 'succeeded' }),
          result: result(),
        }),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN);
      const section = page.getByTestId('detailed-stats');

      for (const group of groups) {
        await expect(section.getByRole('group', { name: group, exact: true })).toBeVisible();
      }
      await expect(section.getByRole('group')).toHaveCount(groups.length);
      for (const table of tables) {
        await expect(section.getByRole('table', { name: table, exact: true })).toBeVisible();
      }
      await expect(section.getByRole('table')).toHaveCount(tables.length);

      for (const chart of charts) {
        await section.getByRole('button', { name: `${show}: ${chart}`, exact: true }).click();
        const back = section.getByRole('button', { name: `${hide}: ${chart}`, exact: true });
        await expect(back).toHaveText(hide);
        // Alone of that name: the top of the Салони is a table too.
        await expect(section.getByRole('table', { name: chart, exact: true })).toBeVisible();
      }
    });
  }

  test('a run that ran out of time says so, and the previous result stays', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({
          runId: 'run-2',
          status: 'failed',
          errorCode: 'TIMED_OUT',
          scannedItems: 90_000,
        }),
        result: result(),
      }),
    });

    await signIn(page, ADMIN);

    await expect(page.getByTestId('detailed-stats-failed')).toContainText(
      'не встигло за 15 хвилин',
    );
    await expect(page.getByTestId('detailed-stats-failed')).toContainText(
      'результат попереднього обчислення',
    );
    await expect(page.getByTestId('appointments-total')).toHaveText('16');
    await expect(page.getByTestId('detailed-stats-run').locator('button')).toBeEnabled();
  });

  test('a failed status check is repeated from the keyboard and starts no new run', async ({
    page,
    mockBackend,
  }) => {
    const refused = apiError(500, 'INTERNAL_SERVER_ERROR');
    const refusedPoll = holdResponse(refused);
    const refusedAgain = holdResponse(refused);
    const ended = holdResponse(
      detailed({
        run: run({ runId: 'run-2', status: 'succeeded', scannedItems: 5200 }),
        result: result({ runId: 'run-2', ratesUpdatedAt: null }),
      }),
    );
    let answer: () => MockResponse | Promise<MockResponse> = () =>
      detailed({ run: run({ runId: 'run-2', scannedItems: 400 }), result: result() });
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': () => answer(),
    });
    await page.clock.install();
    await signIn(page, ADMIN);
    await expect(page.getByTestId('detailed-stats-progress')).toBeVisible();

    answer = refusedPoll.respond;
    await page.clock.fastForward(POLL_MS);
    await refusedPoll.requested;
    await refusedPoll.release();
    const failure = page.getByTestId('detailed-stats-follow-failed');
    await expect(failure).toContainText('Можливо, воно вже завершилося');
    await expect(failure).not.toContainText('Порахувати');

    // Refused once more: the message, its button and the focus stay where they are.
    const checkAgain = page.getByRole('button', { name: 'Перевірити ще раз' });
    answer = refusedAgain.respond;
    await checkAgain.press('Enter');
    await refusedAgain.requested;
    await expect(checkAgain).toHaveClass(/p-button-loading/);
    await refusedAgain.release();
    await expect(checkAgain).not.toHaveClass(/p-button-loading/);
    await expect(failure).toBeVisible();
    await expect(checkAgain).toBeFocused();

    answer = ended.respond;
    await checkAgain.press('Enter');
    await ended.requested;
    // The previous result stays on screen until the answer is here.
    await expect(checkAgain).toHaveClass(/p-button-loading/);
    await expect(page.getByTestId('detailed-stats-rates')).toContainText('Курс валют від');
    await ended.release();

    await expect(page.getByTestId('detailed-stats-rates')).toContainText('типовий');
    await expect(failure).toHaveCount(0);
    await expect(page.getByTestId('detailed-stats-progress')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Детальна статистика' })).toBeFocused();
    expect(mock.bodies['POST /admin/stats/detailed']).toBeUndefined();
  });

  test('a first load that failed is repeated without a new run and shows the stored result', async ({
    page,
    mockBackend,
  }) => {
    let answer = apiError(500, 'INTERNAL_SERVER_ERROR');
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': () => answer,
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('detailed-stats-load-failed')).toBeVisible();
    await expect(page.getByTestId('detailed-stats-loading')).toHaveCount(0);
    await expect(page.getByTestId('detailed-stats-run').locator('button')).toBeEnabled();

    answer = detailed({ run: run({ status: 'succeeded' }), result: result() });
    await page.getByTestId('detailed-stats-check-again').click();

    await expect(page.getByTestId('appointments-total')).toHaveText('16');
    await expect(page.getByTestId('detailed-stats-load-failed')).toHaveCount(0);
    expect(mock.bodies['POST /admin/stats/detailed']).toBeUndefined();
  });

  test('the period, the growth step and the filters re-cut what is here without asking the backend', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result(),
      }),
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('appointments-total')).toHaveText('16');
    await expect(page.getByTestId('dashboard-built-at')).toBeVisible();
    const askedOnLanding = mock.authorizations.length;

    await page.getByTestId('detailed-stats-period').getByText('30 днів').click();

    // The 1 July day falls out; what is booked ahead stays in every period.
    await expect(page.getByTestId('appointments-total')).toHaveText('11');
    await expect(page.getByTestId('appointments-cancellation-share')).toHaveText(/12,5\s?%/);
    await expect(page.getByTestId('value-past')).toHaveText(/1\s?800\sMDL/);
    await expect(page.getByTestId('value-ahead')).toHaveText(/1\s?350\sMDL/);

    await expect(page.getByTestId('growth-total-clients')).toHaveText('+8');

    await page.getByTestId('detailed-stats-step').getByText('По тижнях').click();
    await page.getByTestId('chart-growth-clients-table-toggle').click();

    const weeks = page.getByTestId('chart-growth-clients-table');
    await expect(weeks).toContainText('Тиждень з 21 вересня');
    await expect(weeks).toContainText('Тиждень з 24 серпня');
    // The period's figure, not the sum of the weeks drawn: it must not move with the step.
    await expect(page.getByTestId('growth-total-clients')).toHaveText('+8');

    await page
      .getByTestId('attention-filters')
      .getByText(/^Без послуг/)
      .click();
    await expect(page.getByTestId('attention-row')).toHaveCount(1);

    // «Оновити» asks once; a request of the choices above would have reached the mock before it.
    await page.getByTestId('dashboard-refresh').click();
    await expect.poll(() => mock.bodies['GET /admin/stats/basic']).toHaveLength(2);
    expect(mock.authorizations).toHaveLength(askedOnLanding + 1);
  });

  /** For 30 and for 90 days: the Monday of the first week drawn, then the first day of the period. */
  const FIRST_WEEK_LINES = {
    uk: [
      'Перший тиждень показано цілим, з 24 серпня 2026 р., а число з «+» рахує лише дні періоду, з 25 серпня 2026 р.',
      'Перший тиждень показано цілим, з 22 червня 2026 р., а число з «+» рахує лише дні періоду, з 26 червня 2026 р.',
    ],
    ru: [
      'Первая неделя показана целиком, с 24 августа 2026 г., а число с «+» считает только дни периода, с 25 августа 2026 г.',
      'Первая неделя показана целиком, с 22 июня 2026 г., а число с «+» считает только дни периода, с 26 июня 2026 г.',
    ],
    ro: [
      'Prima săptămână este afișată întreagă, din 24 august 2026, iar numărul cu „+” numără doar zilele perioadei, din 25 august 2026.',
      'Prima săptămână este afișată întreagă, din 22 iunie 2026, iar numărul cu „+” numără doar zilele perioadei, din 26 iunie 2026.',
    ],
  };

  for (const { code, name } of LANGUAGES) {
    test(`a first week that begins before the period is explained under the charts of registrations, ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      const { growth } = result();
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': detailed({
          run: run({ status: 'succeeded' }),
          result: result({
            growth: {
              ...growth,
              // Tuesday 23 June, three days before a 90-day period.
              daily: [{ day: '2026-06-23', salons: 0, masters: 0, clients: 2 }, ...growth.daily],
              weekly: [{ day: '2026-06-22', salons: 0, masters: 0, clients: 2 }, ...growth.weekly],
            },
          }),
        }),
      });
      await signIn(page, ADMIN);
      await expect(page.locator('html')).toHaveAttribute('lang', code);
      const periods = page.getByTestId('detailed-stats-period').locator('.p-togglebutton');
      const steps = page.getByTestId('detailed-stats-step').locator('.p-togglebutton');
      const [days30, days90, allHistory] = [periods.nth(0), periods.nth(1), periods.nth(3)];
      const [byDay, byWeek] = [steps.nth(0), steps.nth(1)];
      const line = page.getByTestId('growth-first-week');

      await days30.click();
      await byWeek.click();
      await expect(line).toHaveText(FIRST_WEEK_LINES[code][0]);
      await days90.click();
      await expect(line).toHaveText(FIRST_WEEK_LINES[code][1]);

      await allHistory.click();
      await expect(line).toHaveCount(0);
      await days30.click();
      await expect(line).toBeVisible();
      await byDay.click();
      await expect(line).toHaveCount(0);
    });
  }

  test('the notes on what the charts leave out write thousands as the figures above them do', async ({
    page,
    mockBackend,
  }) => {
    const { growth, appointments, value } = result();
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result({
          growth: {
            ...growth,
            daily: [{ day: '2026-09-23', salons: 0, masters: 0, clients: 1252 }],
            undated: 1539,
          },
          appointments: { ...appointments, undated: 2803 },
          value: { ...value, unconverted: 12345 },
        }),
      }),
    });
    await signIn(page, ADMIN);
    const figure = page.getByTestId('growth-total-clients');
    const note = (text: string) =>
      page.getByTestId('detailed-stats-result').getByRole('paragraph').filter({ hasText: text });

    // Regular expressions: a string would take U+00A0 for the space a line may end at.
    await expect(figure).toHaveText(/^\+1\u00a0252$/);
    await expect(note('Профілів без дати реєстрації')).toHaveText(/: 1\u00a0539\s*$/);
    await expect(note('Записів без дати')).toHaveText(/: 2\u00a0803\s*$/);
    await expect(note('не вдалося перевести в MDL')).toHaveText(/: 12\u00a0345\s*$/);

    await switchLanguage(page, 'Română');
    await expect(figure).toHaveText('+1.252');
    await expect(note('Profiluri fără dată de înregistrare')).toHaveText(/: 1\.539\s*$/);
    await expect(note('Programări fără dată')).toHaveText(/: 2\.803\s*$/);
    await expect(note('nu a putut fi convertit în MDL')).toHaveText(/: 12\.345\s*$/);

    await switchLanguage(page, 'Русский');
    await expect(figure).toHaveText(/^\+1\u00a0252$/);
    await expect(note('Профилей без даты регистрации')).toHaveText(/: 1\u00a0539\s*$/);
    await expect(note('Записей без даты')).toHaveText(/: 2\u00a0803\s*$/);
    await expect(note('не удалось перевести в MDL')).toHaveText(/: 12\u00a0345\s*$/);
  });

  test('hovering a day of the Записи chart lists every state of it', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result(),
      }),
    });
    await signIn(page, ADMIN);
    await page.getByTestId('detailed-stats-period').getByText('30 днів').click();
    const chart = page.getByTestId('chart-appointments').locator('svg');
    const box = (await chart.boundingBox())!;

    // The last column: Friday 25 September, two booked ahead and one cancelled.
    await chart.hover({ position: { x: box.width - 12, y: box.height / 2 } });

    const tooltip = page.getByTestId('chart-appointments-tooltip');
    await expect(tooltip).toContainText('25 вересня 2026');
    await expect(tooltip).toContainText('Заброньовано наперед');
    await expect(tooltip).toContainText('Усього: 3');
  });

  for (const { code, name } of LANGUAGES) {
    test(`a tooltip keeps each value and the name of its series on one line, ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      const day = '2026-09-23';
      const states = {
        completed: 1234,
        pastBooked: 1234,
        upcoming: 1234,
        noShow: 1234,
        cancelled: 1234,
      };
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': detailed({
          run: run({ status: 'succeeded' }),
          result: result({
            appointments: {
              daily: [{ day, ...states }],
              undated: 0,
            },
            value: {
              currency: 'MDL',
              daily: [{ day, past: 123456, ahead: 123456 }],
              unconverted: 0,
            },
          }),
        }),
      });
      await signIn(page, ADMIN);
      await expect(page.locator('html')).toHaveAttribute('lang', code);
      // Off the charts: one that scrolls from under the pointer drops its tooltip.
      await page.mouse.move(0, 0);

      for (const [chart, count] of [
        ['chart-appointments', 5],
        ['chart-value', 2],
      ] as const) {
        await page.getByTestId(chart).locator('svg').focus();
        const rows = page.getByTestId(`${chart}-tooltip-row`);
        await expect(rows).toHaveCount(count);
        await page.evaluate(() => document.fonts.ready);
        expect(await rows.evaluateAll(linesOf), chart).toEqual(Array(count).fill(1));
      }
    });
  }

  test('the table view of a chart keeps each amount on one line on a phone', async ({
    page,
    mockBackend,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result({
          value: {
            currency: 'MDL',
            daily: [{ day: '2026-09-23', past: 123456, ahead: 123456 }],
            unconverted: 0,
          },
        }),
      }),
    });
    await signIn(page, ADMIN);
    await page.getByTestId('chart-value-table-toggle').click();

    // Two series and their total.
    const amounts = page
      .getByTestId('chart-value-table')
      .getByRole('row')
      .filter({ hasText: '246 912 MDL' })
      .locator('td:not(:first-child)');
    await expect(amounts).toHaveText(['123 456 MDL', '123 456 MDL', '246 912 MDL']);
    await page.evaluate(() => document.fonts.ready);
    expect(await amounts.evaluateAll(textLinesOf)).toEqual([1, 1, 1]);
  });

  for (const width of [390, 1024, 1440]) {
    test(`the tooltip of a chart never covers the column it describes, ${width} px`, async ({
      page,
      mockBackend,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openTallCharts(page, mockBackend);

      for (const chart of ['chart-growth-clients', 'chart-appointments', 'chart-value']) {
        const columns = page.getByTestId(chart).locator('svg path');
        for (const index of [0, 5, 10, 15, 20, 25, 29]) {
          // Hovered anew on every try: the page may still scroll or grow under the pointer.
          await expect(async () => {
            await columns.nth(index).hover();
            expect(await readColumn(page, chart), chart).toEqual({ index, covered: false });
          }).toPass({ timeout: 30_000 });
        }
      }
    });
  }

  test('a chart focused at the bottom edge of the window has its tooltip in view', async ({
    page,
    mockBackend,
  }) => {
    // The narrowest window and the chart with the tallest tooltip.
    await page.setViewportSize({ width: 390, height: 700 });
    await openTallCharts(page, mockBackend);
    // Off the charts: one that scrolls from under the pointer drops its tooltip.
    await page.mouse.move(0, 0);
    const plot = page.getByTestId('chart-appointments').locator('svg');

    await plot.evaluate((svg) =>
      window.scrollBy(0, svg.getBoundingClientRect().bottom - window.innerHeight),
    );
    await plot.focus();
    // To the middle of the chart, where neither side has room for the tooltip.
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('ArrowLeft');
    }

    const tooltip = page.getByTestId('chart-appointments-tooltip');
    await expect(tooltip).toContainText(', 9 вересня 2026');
    await expect(tooltip).toBeInViewport({ ratio: 1 });
  });
});

test.describe('Детальна статистика: топи, якість, «Потребують уваги»', () => {
  const succeeded = () => detailed({ run: run({ status: 'succeeded' }), result: result() });

  test('the tops of the last 30 days name who pulls the platform and lead to their cards', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': succeeded(),
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('tops-window')).toContainText('25 серпня');
    await expect(page.getByTestId('tops-window')).toContainText('23 вересня');

    const salons = page.getByTestId('top-salons');
    await expect(salons.getByTestId('top-salons-row')).toHaveCount(2);
    await expect(salons.getByTestId('top-salons-row').first()).toContainText('Beauty Lab');
    await expect(salons.getByTestId('top-salons-row').first()).toContainText('42');
    await expect(salons.getByRole('link', { name: 'Beauty Lab' })).toHaveAttribute(
      'href',
      '/salons/s1',
    );
    await expect(
      page.getByTestId('top-independentMasters').getByRole('link', { name: 'Ana Rusu' }),
    ).toHaveAttribute('href', '/independent-masters/m1');

    // A city is not a profile: nothing to open.
    const cities = page.getByTestId('top-cities');
    await expect(cities.getByTestId('top-cities-row')).toHaveCount(3);
    await expect(cities.getByRole('link')).toHaveCount(0);

    // The period cuts the charts only; the tops read their own 30 days.
    await page.getByTestId('detailed-stats-period').getByText('Рік').click();
    await expect(salons.getByTestId('top-salons-row')).toHaveCount(2);
  });

  test('a profile named with spaces only is called by its id in every list', async ({
    page,
    mockBackend,
  }) => {
    const { tops, quality, attention } = result();
    const nameless = <T extends object>(item: T) => ({ ...item, name: '   ' });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result({
          tops: {
            ...tops,
            salons: tops.salons.map(nameless),
            independentMasters: tops.independentMasters.map(nameless),
          },
          quality: { ...quality, lowRatedProfiles: quality.lowRatedProfiles.map(nameless) },
          attention: {
            ...attention,
            items: attention.items.map((item) => ({ ...nameless(item), salonName: '   ' })),
          },
        }),
      }),
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('top-salons').getByRole('link')).toHaveText(['s1', 's2']);
    await expect(page.getByTestId('top-independentMasters').getByRole('link')).toHaveText(['m1']);
    await expect(page.getByTestId('quality-profile').getByRole('link')).toHaveText(['s2', 'm1']);
    await expect(page.getByTestId('attention-link')).toHaveText(['s3', 'm4', 'm9']);
    await expect(page.getByTestId('attention-row').nth(2)).toContainText('Салону «dead»');
  });

  test('the quality block counts the week and opens the moderation feed where the bad reviews are', async ({
    page,
    mockBackend,
  }) => {
    const feedQueries: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': succeeded(),
      // The feed's pickers read the cached lists.
      'GET /admin/salons': apiOk({ items: [], builtAt: '2026-09-23T09:00:00.000Z' }),
      'GET /admin/masters': apiOk({ items: [], builtAt: '2026-09-23T09:00:00.000Z' }),
      'GET /admin/reviews': (url) => {
        feedQueries.push(url.searchParams);
        return apiOk({ items: [], nextCursor: null });
      },
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('quality-reviews')).toHaveText('12');
    await expect(page.getByTestId('quality-average')).toHaveText('4,3');
    await expect(page.getByTestId('quality-low-rated')).toHaveText('3');

    const profiles = page.getByTestId('quality-profile');
    await expect(profiles).toHaveCount(2);
    await expect(profiles.first()).toContainText('Nails & Co');
    await expect(profiles.first()).toContainText('Салон');
    await expect(profiles.nth(1)).toContainText('Майстер');
    // The names are the only links of the block: `/reviews` without a profile lists no reviews.
    await expect(page.getByTestId('detailed-stats-quality').getByRole('link')).toHaveText([
      'Nails & Co',
      'Ana Rusu',
    ]);

    await profiles.first().getByRole('link', { name: 'Nails & Co' }).click();

    await expect(page).toHaveURL(
      /\/reviews\?salonId=s2&from=2026-09-17&to=2026-09-23&state=visible$/,
    );
    await expect.poll(() => feedQueries.length).toBeGreaterThan(0);
    const query = feedQueries[feedQueries.length - 1];
    expect(query.get('salonId')).toBe('s2');
    expect(query.get('state')).toBe('visible');
    // The week the block read, as Chișinău lived it: 17 September 00:00 to 24 September 00:00.
    expect(query.get('from')).toBe('2026-09-16T21:00:00.000Z');
    expect(query.get('to')).toBe('2026-09-23T21:00:00.000Z');
  });

  test('«Потребують уваги» shows whoever carries any chosen flag, and says what is wrong', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': succeeded(),
    });
    await signIn(page, ADMIN);

    const rows = page.getByTestId('attention-row');
    await expect(rows).toHaveCount(3);

    const quiet = rows.filter({ hasText: 'Quiet Studio' });
    await expect(quiet).toContainText('Без Записів за 30 днів');
    await expect(quiet).toContainText('Незавершений профіль');
    await expect(quiet.getByTestId('attention-missing')).toHaveText('Бракує: опису, фото');
    await expect(quiet).toContainText('14 лип');
    await expect(quiet.getByTestId('attention-link')).toHaveAttribute('href', '/salons/s3');

    const vera = rows.filter({ hasText: 'Vera Lungu' });
    await expect(vera).toContainText('Незалежний майстер');
    await expect(vera).toContainText('Не було');
    await expect(vera.getByTestId('attention-link')).toHaveAttribute(
      'href',
      '/independent-masters/m4',
    );

    const stuck = rows.filter({ hasText: 'Ion Rusu' });
    await expect(stuck).toContainText('Майстер салону · Список майстрів Салону «Salon Ex»');
    await expect(stuck.getByTestId('attention-link')).toHaveAttribute(
      'href',
      '/salons/dead/masters/m9',
    );

    const filters = page.getByTestId('attention-filters');
    await expect(filters).toContainText('Без послуг · 1');
    await expect(filters).toContainText('Незавершений профіль · 1');

    await filters.getByText(/^Без послуг/).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Vera Lungu');

    // Filters add up: any of the chosen flags, not all of them.
    await filters.getByText(/^У Видаленому Салоні/).click();
    await expect(rows).toHaveCount(2);

    await filters.getByText(/^Без послуг/).click();
    await filters.getByText(/^У Видаленому Салоні/).click();
    await expect(rows).toHaveCount(3);
  });

  test('opens a result stored before an avatar stopped being asked for, and words that gap in every language', async ({
    page,
    mockBackend,
  }) => {
    const missing = {
      uk: 'Бракує: спеціалізації, аватара',
      ru: 'Не хватает: специализации, аватара',
      ro: 'Lipsește: specializarea, avatarul',
    };
    const { attention } = result();
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result({
          attention: {
            ...attention,
            items: attention.items
              .filter(({ kind }) => kind === 'independentMaster')
              .map((master) => ({
                ...master,
                flags: ['incompleteProfile'],
                gaps: ['specialization', 'avatar'],
              })),
          },
        }),
      }),
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('attention-link')).toHaveText('Vera Lungu');
    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expect(page.getByTestId('attention-missing')).toHaveText(missing[code]);
    }
  });

  test('the filters of «Потребують уваги» stand as far apart as the «Період» buttons', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': succeeded(),
    });
    await signIn(page, ADMIN);

    /** The distinct gaps in px between neighbours in a row, and between a row and the next one. */
    const gaps = (testId: string) =>
      page
        .getByTestId(testId)
        .locator('.p-togglebutton')
        .evaluateAll((buttons) => {
          const beside = new Set<number>();
          const below = new Set<number>();
          const boxes = buttons.map((button) => button.getBoundingClientRect());
          boxes.slice(1).forEach((box, i) => {
            const previous = boxes[i];
            if (box.left > previous.left) beside.add(Math.round(box.left - previous.right));
            else below.add(Math.round(box.top - previous.bottom));
          });
          return { beside: [...beside], below: [...below] };
        });

    await expect(page.getByTestId('attention-filters').locator('.p-togglebutton')).toHaveCount(5);
    // 6 px is the 0.375rem that styles.css gives every button group of the dashboard.
    await expect.poll(() => gaps('detailed-stats-period')).toEqual({ beside: [6], below: [] });
    await expect.poll(() => gaps('attention-filters')).toMatchObject({ beside: [6] });

    // Too narrow for one row: the rows keep the same distance.
    await page.setViewportSize({ width: 768, height: 800 });
    await expect.poll(() => gaps('attention-filters')).toEqual({ beside: [6], below: [6] });
  });

  for (const { code, name } of LANGUAGES) {
    test(`names of 100 letters break no city of «Потребують уваги» and no count of the tops, ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      const longName = 'Abcdefghij'.repeat(10);
      const cities = ['Chișinău', 'Чернівці', 'Bălți'];
      const { tops, attention } = result();
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': detailed({
          run: run({ status: 'succeeded' }),
          result: result({
            tops: {
              ...tops,
              salons: tops.salons.map((top) => ({ ...top, name: longName, appointments: 123456 })),
            },
            attention: {
              ...attention,
              items: attention.items.map((item, index) => ({
                ...item,
                name: longName,
                city: cities[index],
              })),
            },
          }),
        }),
      });
      await page.setViewportSize({ width: 1024, height: 768 });
      await signIn(page, ADMIN);
      await expect(page.locator('html')).toHaveAttribute('lang', code);
      const cityCells = page.getByTestId('attention-row').locator('td:nth-child(2)');
      await expect(cityCells).toHaveText(cities);
      const countCells = page.getByTestId('top-salons-row').locator('td:last-child');
      await expect(countCells).toHaveText([/123[\s.]456/, /123[\s.]456/]);
      const names = page
        .getByTestId('attention-link')
        .or(page.getByTestId('top-salons').getByRole('link'));
      await expect(names).toHaveCount(5);
      const attentionTable = page.getByTestId('detailed-stats-attention').getByRole('table');
      await page.evaluate(() => document.fonts.ready);

      for (const width of [1024, 1100]) {
        await page.setViewportSize({ width, height: 768 });
        expect(await cityCells.evaluateAll(textLinesOf), `cities, ${width} px`).toEqual([1, 1, 1]);
        expect(await countCells.evaluateAll(textLinesOf), `counts, ${width} px`).toEqual([1, 1]);
        expect(await names.evaluateAll(pastTheirCells), `names, ${width} px`).toEqual([]);

        // A cell that grew with its name would still hold it: the frames must not have grown either.
        expect(
          await page
            .getByTestId('top-salons')
            .evaluate((card) => card.scrollWidth - card.clientWidth),
          `the card of the top Салони, ${width} px`,
        ).toBe(0);
        expect(
          await attentionTable.evaluate(
            // 768 px is the 48rem below which styles.css lets the table scroll.
            (table) =>
              Math.round(table.getBoundingClientRect().width) -
              Math.max(768, table.parentElement!.clientWidth),
          ),
          `the table of «Потребують уваги», ${width} px`,
        ).toBe(0);
      }
    });
  }

  test('a Майстер stuck in a Видалений Салон opens where he can be taken off its Ростер', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': succeeded(),
      'GET /admin/salons/dead': apiOk(deletedSalon),
      'GET /admin/salons/dead/masters/m9': apiOk(stuckMaster),
    });
    await signIn(page, ADMIN);

    await page
      .getByTestId('attention-row')
      .filter({ hasText: 'Ion Rusu' })
      .getByTestId('attention-link')
      .click();

    await expect(page).toHaveURL(/\/salons\/dead\/masters\/m9\/profile$/);
    await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
    await expect(page.getByTestId('master-remove')).toBeVisible();
  });

  test('with nobody to attend to, no bad review and no Запис, each section says so', async ({
    page,
    mockBackend,
  }) => {
    const quiet = result({
      tops: {
        window: { from: '2026-08-25', to: '2026-09-23' },
        salons: [],
        independentMasters: [],
        cities: [],
      },
      quality: {
        window: { from: '2026-09-17', to: '2026-09-23' },
        reviews: 0,
        averageRating: null,
        lowRated: 0,
        lowRatedProfiles: [],
      },
      attention: { window: { from: '2026-08-25', to: '2026-09-23' }, items: [] },
    });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({ run: run({ status: 'succeeded' }), result: quiet }),
    });
    await signIn(page, ADMIN);

    await expect(page.getByTestId('top-salons')).toContainText('Жодного Запису за ці дні.');
    await expect(page.getByTestId('quality-average')).toHaveText('—');
    await expect(page.getByTestId('quality-none')).toBeVisible();
    await expect(page.getByTestId('detailed-stats-quality').getByRole('link')).toHaveCount(0);
    await expect(page.getByTestId('attention-empty')).toContainText('Нікого');
    await expect(page.getByTestId('attention-filters')).toContainText('Без послуг · 0');
  });
});

test.describe('Детальна статистика: the choice in the address', () => {
  const ROUTES: MockRoutes = {
    'GET /admin/me': ME,
    'GET /admin/stats/basic': EMPTY_STATS,
    'GET /admin/stats/detailed': detailed({ run: run({ status: 'succeeded' }), result: result() }),
    'GET /admin/salons/s1': apiOk({
      ...deletedSalon,
      salonId: 's1',
      name: 'Beauty Lab',
      status: 'active',
      deletedAt: null,
    }),
    'GET /admin/salons/dead': apiOk(deletedSalon),
    'GET /admin/salons/dead/masters/m9': apiOk(stuckMaster),
  };

  const choosePeriod = (page: Page, label: string) =>
    page.getByTestId('detailed-stats-period').getByText(label).click();
  const chooseStep = (page: Page, label: string) =>
    page.getByTestId('detailed-stats-step').getByText(label).click();
  const pressFilter = (page: Page, label: RegExp) =>
    page.getByTestId('attention-filters').getByText(label).click();

  /** Which buttons of the three groups are pressed, and whom «Потребують уваги» lists for it. */
  const expectChosen = async (
    page: Page,
    chosen: { period: string; step: string; filters: string[]; profiles: string[] },
  ) => {
    const pressed = (testId: string) =>
      page.getByTestId(testId).locator('.p-togglebutton[aria-pressed="true"]');
    await expect(pressed('detailed-stats-period')).toHaveText([chosen.period]);
    await expect(pressed('detailed-stats-step')).toHaveText([chosen.step]);
    await expect(pressed('attention-filters')).toHaveText(chosen.filters);
    await expect(page.getByTestId('attention-link')).toHaveText(chosen.profiles);
  };

  const EVERYONE = ['Quiet Studio', 'Vera Lungu', 'Ion Rusu'];
  const DEFAULTS = { period: '90 днів', step: 'По днях', filters: [], profiles: EVERYONE };

  test('Back from a card and a reload bring back the period, the step and the filters', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN);
    await expectChosen(page, DEFAULTS);

    await choosePeriod(page, '30 днів');
    await chooseStep(page, 'По тижнях');
    await pressFilter(page, /^Без послуг/);
    await pressFilter(page, /^У Видаленому Салоні/);

    const expectAsLeft = async () => {
      await expect(page).toHaveURL(
        /\/dashboard\?period=30&step=week&attention=noServices,inDeletedSalon$/,
      );
      await expectChosen(page, {
        period: '30 днів',
        step: 'По тижнях',
        filters: ['Без послуг · 1', 'У Видаленому Салоні · 1'],
        profiles: ['Vera Lungu', 'Ion Rusu'],
      });
      await expect(page.getByTestId('appointments-total')).toHaveText('11');
    };
    await expectAsLeft();

    await page.getByTestId('top-salons').getByRole('link', { name: 'Beauty Lab' }).click();
    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
    await page.goBack();
    await expectAsLeft();

    await page.getByTestId('attention-link').filter({ hasText: 'Ion Rusu' }).click();
    await expect(page.getByTestId('card-title')).toHaveText('Ion Rusu');
    await page.goBack();
    await expectAsLeft();

    await page.reload();
    await expectAsLeft();
  });

  test('Back undoes the last choice, and the sidebar opens the dashboard with none', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN);

    await choosePeriod(page, 'Рік');
    await expect(page).toHaveURL(/\/dashboard\?period=365$/);
    await pressFilter(page, /^Незавершений профіль/);
    await expect(page).toHaveURL(/\/dashboard\?period=365&attention=incompleteProfile$/);
    await page.goBack();
    await expectChosen(page, { ...DEFAULTS, period: 'Рік' });

    await page.getByTestId('sidebar').getByRole('link', { name: 'Дашборд' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expectChosen(page, DEFAULTS);

    // The defaults chosen by hand leave the address as bare as the sidebar does.
    await chooseStep(page, 'По тижнях');
    await expect(page).toHaveURL(/\/dashboard\?step=week$/);
    await chooseStep(page, 'По днях');
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('a link with values nobody can choose opens the defaults', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN, '/dashboard?period=31&step=month&attention=asleep');

    await expectChosen(page, DEFAULTS);

    // The next choice writes the address without them.
    await choosePeriod(page, '30 днів');
    await expect(page).toHaveURL(/\/dashboard\?period=30$/);
  });

  test('the same filters pressed in another order give the same address', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, ROUTES);
    await signIn(page, ADMIN);

    for (const labels of [
      [/^Без послуг/, /^Незавершений профіль/],
      [/^Незавершений профіль/, /^Без послуг/],
    ]) {
      for (const label of labels) {
        await pressFilter(page, label);
      }
      await expect(page).toHaveURL(/\/dashboard\?attention=noServices,incompleteProfile$/);
      await page.getByTestId('sidebar').getByRole('link', { name: 'Дашборд' }).click();
      await expectChosen(page, DEFAULTS);
    }
  });
});

test.describe('Детальна статистика: what scrolls', () => {
  /** The five charts, each of which can be shown as a table. */
  const CHARTS = [
    'chart-growth-salons',
    'chart-growth-masters',
    'chart-growth-clients',
    'chart-appointments',
    'chart-value',
  ];

  const openResult = async (
    page: Page,
    mockBackend: (account: typeof ADMIN, routes: MockRoutes) => Promise<unknown>,
  ) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': detailed({
        run: run({ status: 'succeeded' }),
        result: result(),
      }),
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('detailed-stats-tops')).toBeVisible();
  };

  const openTables = async (page: Page) => {
    for (const chart of CHARTS) {
      await page.getByTestId(`${chart}-table-toggle`).click();
      await expect(page.getByTestId(`${chart}-table`)).toBeVisible();
    }
  };

  const headerTop = (page: Page) =>
    page.getByRole('banner').evaluate((header) => header.getBoundingClientRect().top);

  /** Turns the wheel at a point of the window: `hover()` would first scroll its target into view. */
  const turnWheel = async (page: Page, [x, y]: readonly [number, number], by: number) => {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, by);
  };

  for (const { width, height } of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
  ]) {
    test(`from 1024 px only the content scrolls, ${width}x${height}`, async ({
      page,
      mockBackend,
    }) => {
      await page.setViewportSize({ width, height });
      await openResult(page, mockBackend);

      const overHeader = [width / 2, 20] as const;
      const overSidebar = [20, height / 2] as const;
      // The left margin of the content: a chart table under the pointer would take the turn itself.
      const overContent = [250, height / 2] as const;
      const main = page.locator('main');
      /** Turns the wheel over the content and waits until it stands where the turn takes it. */
      const moveContent = async (by: number) => {
        const target = await main.evaluate(
          (node, by) =>
            Math.max(0, Math.min(node.scrollTop + by, node.scrollHeight - node.clientHeight)),
          by,
        );
        await turnWheel(page, overContent, by);
        await expect
          .poll(() => main.evaluate((node, target) => Math.abs(node.scrollTop - target), target))
          .toBeLessThanOrEqual(1);
      };

      // Nothing shows that a key or a turn was taken and moved nothing, so each case ends with a turn
      // the content does take: by then the ones before it are done.
      await page.keyboard.press('End');
      await moveContent(300);
      expect(await headerTop(page), 'End on a page just opened').toBe(0);

      await turnWheel(page, overHeader, 300);
      await turnWheel(page, overSidebar, 300);
      await moveContent(300);
      expect(await headerTop(page), 'the wheel over the header and the sidebar').toBe(0);

      await openTables(page);
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(
        0,
      );

      await moveContent(100_000);
      // Off the content and back: while the pointer rests, the browser keeps sending the turns to the
      // scroller of the first one, even at its end.
      await turnWheel(page, overHeader, 300);
      await turnWheel(page, overContent, 1000);
      await moveContent(-300);
      expect(await headerTop(page), 'the wheel past the end of the content').toBe(0);
    });
  }

  test('below 1024 px the page scrolls as one', async ({ page, mockBackend }) => {
    await page.setViewportSize({ width: 1023, height: 768 });
    await openResult(page, mockBackend);

    const before = await headerTop(page);

    // The left margin of the content.
    await turnWheel(page, [8, 600], 300);

    await expect.poll(() => headerTop(page)).toBeCloseTo(before - 300, 0);
    expect(await page.locator('main').evaluate((main) => main.scrollTop)).toBe(0);
  });

  test('the texts hidden from sight still name the tables for a screen reader', async ({
    page,
    mockBackend,
  }) => {
    await openResult(page, mockBackend);
    await page.getByTestId('chart-value-table-toggle').click();

    await expect(page.getByTestId('top-salons').getByRole('columnheader')).toHaveText([
      '#',
      'Салони',
      'Записів',
    ]);
    await expect(
      page.getByTestId('chart-value').getByRole('table', { name: 'Вартість Записів' }),
    ).toBeVisible();
  });
});
