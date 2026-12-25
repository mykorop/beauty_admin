import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdAfterFirst,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { expectEveryAction, expectOnlyCancellation } from './fixtures/appointment-offers';
import {
  choose,
  closeList,
  expectOnly,
  expectWholeOnHover,
  heightOf,
  loadingIn,
  nothingFoundIn,
  notLoadedIn,
  openList,
  openSelect,
  optionNames,
  optionsOf,
  searchOf,
  spinnerOf,
} from './fixtures/select';

/**
 * «Записи» — the наскрізний список of the whole platform.
 *
 * What these specs are about: nobody named, the page is one day of the platform, gathered by the
 * backend off the request path and followed until it lands; somebody named — a Салон, a Майстер, a
 * Клієнт — it is a window read at once from that one's own partition. Either way the view lives in
 * the address, every hour is printed on its Запис's own clock rather than the browser's, and a
 * click opens the Запис with the actions over it.
 */

// Far from Chișinău on purpose: the page runs on the platform's calendar and each row's own clock.
test.use({ timezoneId: 'America/Los_Angeles' });

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const LIST = 'GET /admin/appointments';
const DAY_STATE = 'GET /admin/appointments/day';
const DAY_START = 'POST /admin/appointments/day';

/** How often the page asks how a gathering is getting on: `TABLE_RUN_POLL_MS` of the app. */
const POLL_MS = 2_000;

/** A result is two polls away at most. */
const FOLLOW = { timeout: 10_000 };

const platformDay = (instant: number): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Chisinau',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(instant));

const PLATFORM_TODAY = platformDay(Date.now());
const DAY_MS = 86_400_000;
const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** A day the specs can hold still: 09:00 in Chișinău is 06:00Z on it, and 23:00 the evening before in Los Angeles. */
const DAY = '2026-09-23';

/** Two days ahead, so the actions over a Запис are never decided by «у минулому». */
const AHEAD = shiftDay(PLATFORM_TODAY, 2);

const appointment = (overrides: Record<string, unknown> = {}) => ({
  appointmentId: 'a1',
  startTime: `${DAY}T06:00:00Z`,
  endTime: `${DAY}T06:45:00Z`,
  status: 'BOOKED',
  clientName: 'Maria Client',
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  venueName: 'Beauty Lab',
  timezone: 'Europe/Chisinau',
  ...overrides,
});

/** A Запис a Незалежний майстер took — the place is he. */
const independent = appointment({
  appointmentId: 'a2',
  startTime: `${DAY}T12:00:00Z`,
  endTime: `${DAY}T13:00:00Z`,
  status: 'CANCELLED',
  masterId: 'm9',
  masterName: 'Ana Rusu',
  salonId: null,
  venueName: 'Ana Rusu',
  serviceNames: ['Манікюр'],
  totalPrice: 400,
});

/** The card of a row as it opens under it — the Місце the Запис was made in may be changed. */
const details = (row: Record<string, unknown>, overrides: Record<string, unknown> = {}) => ({
  ...row,
  updatedAt: '2026-09-20T10:00:00.000Z',
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: row['salonId'] ? row['venueName'] : null,
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  ...overrides,
});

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

const gathered = (items: unknown[], overrides: Record<string, unknown> = {}) => ({
  runId: 'run-1',
  date: DAY,
  builtAt: '2026-09-23T09:00:00.000Z',
  timeZone: 'Europe/Chisinau',
  scannedItems: 5000,
  items,
  ...overrides,
});

const dayState = (state: { run: unknown; result: unknown }): MockResponse => apiOk(state);

const SALON = {
  salonId: 's1',
  name: 'Beauty Lab',
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  email: 's1@bookme.md',
  phone: '+37360000000',
  rating: 4.5,
  reviewCount: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SALONS = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [SALON] });

const MASTER = {
  masterId: 'm9',
  name: 'Ana Rusu',
  city: 'Chișinău',
  cityCode: '0100000',
  specialization: 'nail_specialist',
  email: 'm9@bookme.md',
  phone: '+37360000002',
  rating: 4.6,
  reviewCount: 7,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const MASTERS = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [MASTER] });

const CLIENTS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [
    {
      clientId: 'c1',
      name: 'Maria Client',
      email: 'maria@bookme.md',
      phone: '+37360000003',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
});

const ROSTER = apiOk({
  items: [
    {
      masterId: 'm2',
      isOwner: false,
      masterName: 'Ion Popa',
      masterAvatar: '',
      email: 'ion@bookme.md',
      specialization: 'barber',
      status: 'ACTIVE',
      commissionPercent: 40,
      bookingForwardDays: 14,
      rating: 4.6,
      reviewCount: 7,
      joinedAt: '2026-02-01T23:30:00.000Z',
      updatedAt: null,
    },
  ],
});

/** What every view of the page loads: the three lists its pickers are filled from. */
const routes = (extra: MockRoutes = {}): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons': SALONS,
  'GET /admin/masters': MASTERS,
  'GET /admin/clients': CLIENTS,
  ...extra,
});

/** «Записи» in the side menu. */
const menuLink = (page: Page): Locator =>
  page.getByTestId('sidebar').getByRole('link', { name: 'Записи', exact: true });

const addressOf = (page: Page): string => {
  const { pathname, search } = new URL(page.url());
  return pathname + search;
};

test.describe('Записи всієї платформи за день', () => {
  test('open on the platform’s today with nobody named, and say the day has not been gathered', async ({
    page,
    mockBackend,
  }) => {
    const asked: (string | null)[] = [];
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: (url) => {
          asked.push(url.searchParams.get('date'));
          return dayState({ run: null, result: null });
        },
      }),
    );

    await signIn(page, ADMIN, '/appointments');

    await expect(page.getByTestId('section-title')).toHaveText('Записи');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    await expect(page.getByTestId('appointments-day-run')).toContainText('Зібрати Записи за день');
    await expect(page.getByTestId('appointment-row')).toHaveCount(0);
    // Chișinău's today — not the browser's, which may still be yesterday in Los Angeles.
    await expect(page).toHaveURL(new RegExp(`date=${PLATFORM_TODAY}`));
    expect(asked).toEqual([PLATFORM_TODAY]);
  });

  test('open as one step of the history, from the menu however often it is pressed, or typed', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime('2026-12-24T10:00:00.000Z');
    const today = '/appointments?date=2026-12-24';
    await mockBackend(ADMIN, routes({ [DAY_STATE]: dayState({ run: null, result: null }) }));
    await signIn(page, ADMIN, '/salons');
    await expect.poll(() => addressOf(page)).toBe('/salons');

    for (let press = 1; press <= 3; press++) {
      await menuLink(page).click();
      await expect.poll(() => addressOf(page)).toBe(today);
      await expect(menuLink(page)).toHaveAttribute('aria-current', 'page');
    }
    await page.goBack();
    await expect.poll(() => addressOf(page)).toBe('/salons');

    await page.goto('/appointments');
    await expect.poll(() => addressOf(page)).toBe(today);
    await expect(menuLink(page)).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect.poll(() => addressOf(page)).toBe('/salons');
  });

  test('open today from the menu over a narrowed list, and Back returns to that list', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime('2026-12-24T10:00:00.000Z');
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        [LIST]: apiOk({ items: [independent] }),
      }),
    );
    const narrowed = '/appointments?clientId=c1&from=2026-09-01&to=2026-09-30&status=CANCELLED';
    await signIn(page, ADMIN, narrowed);
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(menuLink(page)).toHaveAttribute('aria-current', 'page');

    for (let press = 1; press <= 2; press++) {
      await menuLink(page).click();
      await expect.poll(() => addressOf(page)).toBe('/appointments?date=2026-12-24');
      await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    }

    await page.goBack();
    await expect.poll(() => addressOf(page)).toBe(narrowed);
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
  });

  test('open the new day from the menu of a tab left open past midnight', async ({
    page,
    mockBackend,
  }) => {
    // Half an hour before the midnight of Chișinău, then a quarter past it.
    await page.clock.setFixedTime('2026-12-24T21:30:00.000Z');
    await mockBackend(ADMIN, routes({ [DAY_STATE]: dayState({ run: null, result: null }) }));
    await signIn(page, ADMIN, '/appointments');
    await expect.poll(() => addressOf(page)).toBe('/appointments?date=2026-12-24');

    await page.clock.setFixedTime('2026-12-24T22:15:00.000Z');
    await menuLink(page).click();
    await expect.poll(() => addressOf(page)).toBe('/appointments?date=2026-12-25');

    await page.goBack();
    await expect.poll(() => addressOf(page)).toBe('/appointments?date=2026-12-24');
  });

  test('gather the day off the request path, follow it, and list what it found on each row’s own clock', async ({
    page,
    mockBackend,
  }) => {
    let started = false;
    let polls = 0;
    const mock = await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: () => {
          if (!started) {
            return dayState({ run: null, result: null });
          }
          polls += 1;
          return polls === 1
            ? dayState({ run: run({ scannedItems: 1250, estimatedItems: 5000 }), result: null })
            : dayState({
                run: run({
                  status: 'succeeded',
                  finishedAt: '2026-09-23T09:01:00.000Z',
                  scannedItems: 5000,
                }),
                result: gathered([appointment(), independent]),
              });
        },
        [DAY_START]: () => {
          started = true;
          return { status: 202, ...apiOk(run()) };
        },
      }),
    );
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();

    await page.getByTestId('appointments-day-run').click();

    // Followed: the share of the table read so far, while the backend reads it.
    await expect(page.getByTestId('appointments-day-progress')).toContainText(
      /Опрацьовано 1\s?250 з ≈ 5\s?000…/,
      FOLLOW,
    );
    await expect(page.getByTestId('appointment-row')).toHaveCount(2, FOLLOW);
    expect(mock.bodies[DAY_START]).toEqual([{ date: DAY }]);

    const first = page.getByTestId('appointment-row').first();
    // 06:00Z is 09:00 in Chișinău — not 23:00 the evening before, which is Los Angeles.
    await expect(first.getByTestId('appointment-row-when')).toContainText('09:00');
    await expect(first.getByTestId('appointment-row-venue')).toHaveText('Beauty Lab');
    await expect(first.getByTestId('appointment-row-client')).toHaveText('Maria Client');
    await expect(first.getByTestId('appointment-row-master')).toHaveText('Ion Popa');
    const second = page.getByTestId('appointment-row').nth(1);
    await expect(second.getByTestId('appointment-row-venue')).toContainText('Ana Rusu');
    await expect(second.getByTestId('appointment-row-venue')).toContainText('Незалежний майстер');
    await expect(second.getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(page.getByTestId('appointments-day-built-at')).toBeVisible();
    await expect(page.getByTestId('appointments-day-run')).toContainText('Зібрати знову');
  });

  test('filter a gathered day by status in the browser, and keep the status in the address', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({
          run: run({ status: 'succeeded', finishedAt: '2026-09-23T09:01:00.000Z' }),
          result: gathered([appointment(), independent]),
        }),
      }),
    );
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);
    await expect(page.getByTestId('appointment-row')).toHaveCount(2);

    await page.getByTestId('appointments-filter-status').click();
    await page.getByRole('option', { name: 'Скасовано' }).click();

    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(page.getByTestId('appointment-row-venue')).toContainText('Ana Rusu');
    await expect(page).toHaveURL(/status=CANCELLED/);
    await expect(page).toHaveURL(new RegExp(`date=${DAY}`));
  });

  test('keep an opened Запис open while the day is gathered again underneath it', async ({
    page,
    mockBackend,
  }) => {
    const booked = appointment({ startTime: `${AHEAD}T06:00:00Z`, endTime: `${AHEAD}T06:45:00Z` });
    let polls = 0;
    await mockBackend(
      ADMIN,
      routes({
        // The previous gathering stays on screen while a new one reads — poll after poll.
        [DAY_STATE]: () => {
          polls += 1;
          return dayState({
            run: run({ runId: 'run-2', scannedItems: polls * 100, estimatedItems: 5000 }),
            result: gathered([booked]),
          });
        },
        'GET /admin/appointments/a1': apiOk(details(booked, { updatedAt: null })),
      }),
    );
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);

    await page.getByTestId('appointment-row').click();
    await expect(page.getByTestId('appointment-actions')).toBeVisible();

    // Two more polls land; the card the administrator is reading stays where it is.
    await expect.poll(() => polls, FOLLOW).toBeGreaterThanOrEqual(3);
    await expect(page.getByTestId('appointment-actions')).toBeVisible();
  });

  test('say a gathering failed, and keep the day’s previous list on screen', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({
          run: run({
            status: 'failed',
            errorCode: 'TIMED_OUT',
            finishedAt: '2026-09-23T09:15:00.000Z',
          }),
          result: gathered([appointment()]),
        }),
      }),
    );

    await signIn(page, ADMIN, `/appointments?date=${DAY}`);

    await expect(page.getByTestId('appointments-day-failed')).toContainText('не встигло');
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
  });

  test('repeat a failed status check from the keyboard without gathering the day again', async ({
    page,
    mockBackend,
  }) => {
    let answer = dayState({
      run: run({ runId: 'run-2', scannedItems: 400 }),
      result: gathered([appointment()]),
    });
    const mock = await mockBackend(ADMIN, routes({ [DAY_STATE]: () => answer }));
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);
    await expect(page.getByTestId('appointments-day-progress')).toBeVisible();

    answer = apiError(500, 'INTERNAL_SERVER_ERROR');
    const failure = page.getByTestId('appointments-day-follow-failed');
    await expect(failure).toContainText('Можливо, воно вже завершилося', FOLLOW);
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);

    answer = dayState({
      run: run({ runId: 'run-2', status: 'succeeded' }),
      result: gathered([appointment(), independent], { runId: 'run-2' }),
    });
    await page.getByRole('button', { name: 'Перевірити ще раз' }).press('Enter');

    await expect(page.getByTestId('appointment-row')).toHaveCount(2);
    await expect(failure).toHaveCount(0);
    await expect(page.getByTestId('appointments-day-progress')).toHaveCount(0);
    await expect(page.getByTestId('appointments-day')).toBeFocused();
    expect(mock.bodies[DAY_START]).toBeUndefined();
  });

  test('tell a screen reader that a gathering runs, how far it is and that it succeeded', async ({
    page,
    mockBackend,
  }) => {
    const reading = (scannedItems: number) =>
      dayState({
        run: run({ runId: 'run-2', scannedItems, estimatedItems: 5000 }),
        result: gathered([appointment()]),
      });
    const refused = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    const ended = holdResponse(
      dayState({
        run: run({ runId: 'run-2', status: 'succeeded' }),
        result: gathered([appointment(), independent], { runId: 'run-2' }),
      }),
    );
    let answer: () => MockResponse | Promise<MockResponse> = () => reading(1250);
    await mockBackend(ADMIN, routes({ [DAY_STATE]: () => answer() }));
    await page.clock.install();
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);

    const section = page.getByTestId('appointments-day');
    const status = section.getByRole('status');
    await expect(status).toHaveText('Збирання Записів за день триває.');
    const bar = section.getByRole('progressbar', { name: 'Збирання Записів за день' });
    await expect(bar).toHaveAttribute('aria-valuenow', '25');
    await expect(bar).toHaveAttribute('aria-valuetext', /^Опрацьовано 1\s?250 з ≈ 5\s?000…$/);

    // A failed status check speaks for itself: whether the gathering still runs is not known.
    answer = refused.respond;
    await page.clock.fastForward(POLL_MS);
    await refused.requested;
    await refused.release();
    await expect(section.getByRole('alert')).toContainText('Можливо, воно вже завершилося');
    await expect(status).toHaveText('');

    answer = () => reading(2500);
    await page.getByRole('button', { name: 'Перевірити ще раз' }).click();
    await expect(status).toHaveText('Збирання Записів за день триває.');

    answer = ended.respond;
    await page.clock.fastForward(POLL_MS);
    await ended.requested;
    await ended.release();
    await expect(status).toHaveText('Записи за день зібрано.');
    await expect(bar).toHaveCount(0);
  });

  test('repeat a first load that failed, and open the day gathered before', async ({
    page,
    mockBackend,
  }) => {
    let answer = apiError(500, 'INTERNAL_SERVER_ERROR');
    const mock = await mockBackend(ADMIN, routes({ [DAY_STATE]: () => answer }));
    await signIn(page, ADMIN, `/appointments?date=${DAY}`);
    await expect(page.getByTestId('appointments-day-load-failed')).toBeVisible();

    answer = dayState({ run: run({ status: 'succeeded' }), result: gathered([appointment()]) });
    await page.getByTestId('appointments-day-check-again').click();

    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(page.getByTestId('appointments-day-load-failed')).toHaveCount(0);
    expect(mock.bodies[DAY_START]).toBeUndefined();
  });

  test('say each day is loading until its first answer, and gather nothing before it', async ({
    page,
    mockBackend,
  }) => {
    const stored = holdResponse(
      dayState({ run: run({ status: 'succeeded' }), result: gathered([appointment()]) }),
    );
    const next = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    const mock = await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: (url) => (url.searchParams.get('date') === DAY ? stored : next).respond(),
        [DAY_START]: { status: 202, ...apiOk(run()) },
      }),
    );
    const loading = page.getByTestId('appointments-day-loading');
    const gatherButton = page.getByTestId('appointments-day-run').locator('button');

    await signIn(page, ADMIN, `/appointments?date=${DAY}`);
    await stored.requested;
    await expect(loading).toHaveText('Завантаження…');
    await expect(gatherButton).toBeDisabled();
    await gatherButton.click({ force: true });

    await stored.release();
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(loading).toHaveCount(0);
    await expect(gatherButton).toBeEnabled();

    await page.getByTestId('appointments-filter-date').fill(shiftDay(DAY, 1));
    await next.requested;
    await expect(loading).toHaveText('Завантаження…');
    await expect(gatherButton).toBeDisabled();

    // The day could not be read: it says so, and it can be gathered all the same.
    await next.release();
    await expect(page.getByTestId('appointments-day-load-failed')).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expect(gatherButton).toBeEnabled();
    expect(mock.bodies[DAY_START]).toBeUndefined();
  });
});

test.describe('Записи одного Салону, Майстра чи Клієнта', () => {
  test('narrow to a Салон and then its Майстер — read at once, over a window around today', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        'GET /admin/salons/s1/masters': ROSTER,
        [LIST]: (url) => {
          asked.push(url.searchParams);
          return apiOk({ items: [appointment()] });
        },
      }),
    );
    await signIn(page, ADMIN, '/appointments');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();

    await page.getByTestId('appointments-scope-salon').click();
    await page.getByRole('option', { name: 'Beauty Lab' }).click();

    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    // No day to gather once somebody is named: the list is a read of that one's own partition.
    await expect(page.getByTestId('appointments-day')).toHaveCount(0);
    await expect(page).toHaveURL(/salonId=s1/);
    await expect(page).not.toHaveURL(/date=/);
    const window = { from: shiftDay(PLATFORM_TODAY, -30), to: shiftDay(PLATFORM_TODAY, 30) };
    expect(Object.fromEntries(asked.at(-1)!)).toEqual({ salonId: 's1', ...window });

    // The Майстер picker now offers this Салон's Ростер.
    await page.getByTestId('appointments-scope-master').click();
    await page.getByRole('option', { name: 'Ion Popa' }).click();

    await expect(page).toHaveURL(/masterId=m2/);
    await expect.poll(() => asked.at(-1)?.get('masterId')).toBe('m2');
    expect(Object.fromEntries(asked.at(-1)!)).toEqual({ salonId: 's1', masterId: 'm2', ...window });
  });

  test('find a Салон in its picker without the Romanian letters', async ({ page, mockBackend }) => {
    const salon = (salonId: string, name: string) => ({ ...SALON, salonId, name });
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        'GET /admin/salons': apiOk({
          builtAt: '2026-09-20T10:00:00.000Z',
          items: [salon('s1', 'Beauty Lab'), salon('s2', 'QA Frumusețe Ștefănel')],
        }),
        'GET /admin/salons/s2/masters': ROSTER,
        [LIST]: apiOk({ items: [] }),
      }),
    );
    await signIn(page, ADMIN, '/appointments');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    const picker = page.getByTestId('appointments-scope-salon');

    await choose(
      picker,
      'QA Frumusețe Ștefănel · Chișinău · s1@bookme.md · +37360000000',
      'stefanel',
    );

    await expect(page).toHaveURL(/salonId=s2/);
  });

  test('reopen a Клієнт’s view exactly as the address names it', async ({ page, mockBackend }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      routes({
        [LIST]: (url) => {
          asked.push(url.searchParams);
          return apiOk({ items: [independent] });
        },
      }),
    );

    await signIn(
      page,
      ADMIN,
      '/appointments?clientId=c1&from=2026-09-01&to=2026-09-30&status=CANCELLED',
    );

    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    expect(Object.fromEntries(asked.at(-1)!)).toEqual({
      clientId: 'c1',
      from: '2026-09-01',
      to: '2026-09-30',
      status: 'CANCELLED',
    });
    await expect(page.getByTestId('appointments-scope-client')).toContainText('Maria Client');
    await expect(page.getByTestId('appointments-filter-status')).toContainText('Скасовано');
    await expect(page.getByTestId('appointments-filter-from')).toHaveValue('2026-09-01');
    await expect(page.getByTestId('appointments-filter-to')).toHaveValue('2026-09-30');
  });

  test('say the list is loading until its answer comes', async ({ page, mockBackend }) => {
    const opening = holdResponse(apiOk({ items: [independent] }));
    const filtered = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await mockBackend(
      ADMIN,
      routes({
        [LIST]: (url) => (url.searchParams.has('status') ? filtered : opening).respond(),
      }),
    );
    const loading = page.getByTestId('appointments-loading');

    await signIn(page, ADMIN, '/appointments?clientId=c1');
    await opening.requested;
    await expect(loading).toHaveText('Завантаження…');
    await opening.release();
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(loading).toHaveCount(0);

    await choose(page.getByTestId('appointments-filter-status'), 'Скасовано');
    await filtered.requested;
    await expect(loading).toHaveText('Завантаження…');
    await filtered.release();
    await expect(page.getByTestId('appointments-failed')).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  for (const { whom, scope } of [
    { whom: 'a Салон', scope: 'salonId=s1' },
    { whom: 'a Майстер', scope: 'masterId=m9' },
    { whom: 'a Клієнт', scope: 'clientId=c1' },
  ]) {
    test(`say on whose clock the days of the period run, with ${whom} chosen`, async ({
      page,
      mockBackend,
    }) => {
      const asked: URLSearchParams[] = [];
      await mockBackend(
        ADMIN,
        routes({
          'GET /admin/salons/s1/masters': ROSTER,
          [DAY_STATE]: dayState({ run: null, result: null }),
          [LIST]: (url) => {
            asked.push(url.searchParams);
            // 01:00 of the 24th in Chișinău, and still the 23rd where the Запис was made.
            return apiOk({
              items: [
                appointment({
                  startTime: '2026-12-23T23:00:00Z',
                  endTime: '2026-12-23T23:45:00Z',
                  timezone: 'America/New_York',
                }),
              ],
            });
          },
        }),
      );
      const day = { from: '2026-12-24', to: '2026-12-24' };
      await signIn(page, ADMIN, `/appointments?${scope}&from=${day.from}&to=${day.to}`);

      await expect(page.getByTestId('appointment-row-when')).toHaveText('23 груд. 2026 р., 18:00');
      await expect(page.getByTestId('appointment-row-timezone')).toHaveText('America/New_York');
      expect(asked.map((params) => Object.fromEntries(params))).toEqual([
        { ...Object.fromEntries(new URLSearchParams(scope)), ...day },
      ]);

      const clock = page.getByTestId('appointments-period-clock');
      await expect(clock).toHaveText(
        'Дні періоду — за часом Кишинева, а час Запису — за годинником його закладу.',
      );
      const language = page.getByTestId('language-switcher');
      await choose(language, 'Русский');
      await expect(clock).toHaveText(
        'Дни периода — по времени Кишинёва, а время Записи — по часам её заведения.',
      );
      await choose(language, 'Română');
      await expect(clock).toHaveText(
        'Zilele perioadei sunt după ora Chișinăului, iar ora programării este după ceasul Locului.',
      );

      // Nobody chosen: a day of the platform, whose own hint names the clock.
      await page.getByTestId('sidebar').getByRole('link', { name: 'Programări' }).click();
      await expect(page.getByTestId('appointments-day')).toContainText(
        'Ziua — după ora Chișinăului',
      );
      await expect(clock).toHaveCount(0);
    });
  }

  test('open a Запис with the actions over it — a cancellation asks for its reason, and the row redraws', async ({
    page,
    mockBackend,
  }) => {
    const booked = appointment({ startTime: `${AHEAD}T06:00:00Z`, endTime: `${AHEAD}T06:45:00Z` });
    const mock = await mockBackend(
      ADMIN,
      routes({
        'GET /admin/salons/s1/masters': ROSTER,
        [LIST]: apiOk({ items: [booked] }),
        'GET /admin/appointments/a1': apiOk(details(booked)),
        'PATCH /admin/appointments/a1': apiOk(details(booked, { status: 'CANCELLED' })),
      }),
    );
    await signIn(page, ADMIN, '/appointments?salonId=s1');

    await page.getByTestId('appointment-row').click();
    await expect(page.getByTestId('appointment-actions')).toBeVisible();
    await page.getByTestId('appointment-action-CANCELLED').click();
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await page.getByTestId('reason-input').fill('Салон не відповідає');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('appointment-row-status')).toHaveText('Скасовано');
    expect(mock.bodies['PATCH /admin/appointments/a1']).toEqual([
      { status: 'CANCELLED', updatedAt: '2026-09-20T10:00:00.000Z', reason: 'Салон не відповідає' },
    ]);
  });

  test('offer over each Запис what its own Місце allows — over a Видалений one, «Скасувати» alone', async ({
    page,
    mockBackend,
  }) => {
    // One Клієнт's Записи span venues, so no scope of the list can say what may be changed.
    const atDeletedSalon = appointment({
      startTime: `${AHEAD}T06:00:00Z`,
      endTime: `${AHEAD}T06:45:00Z`,
    });
    const atBlockedMaster = appointment({
      appointmentId: 'a2',
      startTime: `${AHEAD}T09:00:00Z`,
      endTime: `${AHEAD}T10:00:00Z`,
      masterId: 'm9',
      masterName: 'Ana Rusu',
      salonId: null,
      venueName: 'Ana Rusu',
    });
    await mockBackend(
      ADMIN,
      routes({
        [LIST]: apiOk({ items: [atDeletedSalon, atBlockedMaster] }),
        'GET /admin/appointments/a1': apiOk(details(atDeletedSalon, { venueStatus: 'deleted' })),
        // A Заблокований Місце is changed like an active one.
        'GET /admin/appointments/a2': apiOk(details(atBlockedMaster, { venueStatus: 'blocked' })),
      }),
    );
    await signIn(page, ADMIN, '/appointments?clientId=c1');

    await page.getByTestId('appointment-row').first().click();
    await expectOnlyCancellation(page);

    await page.getByTestId('appointment-row').nth(1).click();
    await expectEveryAction(page);
  });
});

const client = (clientId: string, overrides: Record<string, unknown> = {}) => ({
  clientId,
  name: clientId,
  email: `${clientId}@bookme.md`,
  phone: '+37360000003',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const listOf = (items: unknown[]): MockResponse =>
  apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items });

test.describe('Кого пропонують Салон, Майстер і Клієнт', () => {
  const DELETED_CLIENT = client('c-gone', {
    name: 'Видалений клієнт',
    email: '',
    phone: '',
    status: 'deleted',
  });

  test('living profiles by name, each with what tells it from a namesake', async ({
    page,
    mockBackend,
  }) => {
    const erased = { name: '', email: '', phone: '', status: 'deleted' };
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        // In no order, as the backend reads them from the table.
        'GET /admin/salons': listOf([
          { ...SALON, salonId: 's3', name: 'Closed Doors', status: 'deleted' },
          { ...SALON, salonId: 's2', name: 'Nails Bar', city: 'Bălți', status: 'blocked' },
          SALON,
          { ...SALON, salonId: 's4', name: '   ', email: 'blank@bookme.md' },
        ]),
        'GET /admin/masters': listOf([
          { ...MASTER, ...erased, masterId: 'e54c8428-1011-70ea-6b10-1e4b7a6f3c55' },
          { ...MASTER, masterId: 'm8', email: 'two@bookme.md' },
          { ...MASTER, masterId: 'm9', email: 'one@bookme.md' },
        ]),
        'GET /admin/clients': listOf([
          DELETED_CLIENT,
          client('c3', { name: 'Zoe Client' }),
          client('c2', { name: '', email: 'nameless@bookme.md' }),
          client('c1', { name: 'Ana Client', phone: '' }),
        ]),
      }),
    );
    await signIn(page, ADMIN, '/appointments');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();

    for (const [testId, names] of [
      [
        'appointments-scope-salon',
        [
          'Beauty Lab · Chișinău · s1@bookme.md · +37360000000',
          // A name of spaces only is no name.
          'blank@bookme.md · Chișinău · +37360000000',
          'Nails Bar · Заблокований · Bălți · s1@bookme.md · +37360000000',
        ],
      ],
      [
        'appointments-scope-master',
        [
          'Ana Rusu · Chișinău · one@bookme.md · +37360000002',
          'Ana Rusu · Chișinău · two@bookme.md · +37360000002',
        ],
      ],
      [
        'appointments-scope-client',
        [
          'Ana Client · c1@bookme.md',
          'nameless@bookme.md · +37360000003',
          'Zoe Client · c3@bookme.md · +37360000003',
        ],
      ],
    ] as const) {
      const picker = page.getByTestId(testId);
      await openSelect(picker);
      expect(await optionNames(picker)).toEqual([...names]);
      await closeList(picker);
    }
  });

  test('a Видалений Клієнт named by the address stays chosen, marked as one, and no other is offered', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({
        'GET /admin/clients': listOf([
          client('c-left', { name: 'Видалений клієнт', email: '', phone: '', status: 'deleted' }),
          DELETED_CLIENT,
          client('c1', { name: 'Zoe Client', phone: '' }),
        ]),
        [LIST]: apiOk({ items: [] }),
      }),
    );
    await signIn(page, ADMIN, '/appointments?clientId=c-gone');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();

    const picker = page.getByTestId('appointments-scope-client');
    await expect(picker.getByRole('combobox')).toHaveText('Видалений клієнт · Видалений');

    await openSelect(picker);
    expect(await optionNames(picker)).toEqual([
      'Видалений клієнт · Видалений',
      'Zoe Client · c1@bookme.md',
    ]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();

    // The panel's own words, not those of admin-api.
    for (const [language, label] of [
      ['Русский', 'Удалённый клиент · Удалён'],
      ['Română', 'Client șters · Șters'],
    ]) {
      await switchLanguage(page, language);
      await expect(picker.getByRole('combobox')).toHaveText(label);
    }
    await openSelect(picker);
    await expect
      .poll(() => optionNames(picker))
      .toEqual(['Client șters · Șters', 'Zoe Client · c1@bookme.md']);
    await searchOf(picker).fill('sters');
    await expect(optionsOf(picker)).toHaveCount(1);
  });

  test('one of the address whom no list holds is named by the Записи shown', async ({
    page,
    mockBackend,
  }) => {
    const clients = holdResponse(CLIENTS);
    const gone = {
      salonId: 's-gone',
      venueName: 'Closed Doors',
      masterId: 'm-gone',
      masterName: 'Olga Left',
      clientName: 'Vera Gone',
    };
    await mockBackend(
      ADMIN,
      routes({
        'GET /admin/clients': clients.respond,
        // A Салон nobody knows has no Ростер either.
        'GET /admin/salons/s-gone/masters': apiError(404, 'NOT_FOUND'),
        [LIST]: (url) =>
          apiOk({
            items: url.searchParams.has('status')
              ? []
              : [
                  // A name may be missing in one Запис and stand in the next.
                  appointment({ ...gone, venueName: '', masterName: '', clientName: '' }),
                  appointment({ ...gone, appointmentId: 'a2' }),
                ],
          }),
      }),
    );
    const salon = page.getByTestId('appointments-scope-salon').getByRole('combobox');
    const master = page.getByTestId('appointments-scope-master').getByRole('combobox');
    const person = page.getByTestId('appointments-scope-client').getByRole('combobox');
    const rows = page.getByTestId('appointment-row');

    await signIn(page, ADMIN, '/appointments?salonId=s-gone&masterId=m-gone&clientId=c-gone');
    await expect(rows).toHaveCount(2);
    await expect(salon).toHaveText('Closed Doors');
    await expect(master).toHaveText('Olga Left');
    // The Клієнти have not answered yet.
    await expect(person).toHaveText('Vera Gone');
    await clients.release();

    // The names stay when the next list has no Запис to say them.
    await choose(page.getByTestId('appointments-filter-status'), 'Скасовано');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await expect(salon).toHaveText('Closed Doors');
    await expect(master).toHaveText('Olga Left');
    await expect(person).toHaveText('Vera Gone');

    // A Майстер салону without his Салон: the picker offers only the Незалежні майстри.
    await page.goto('/appointments?masterId=m-gone');
    await expect(rows).toHaveCount(2);
    await expect(master).toHaveText('Olga Left');
  });

  test('one of the address whom neither a list nor a Запис names is shown as unknown', async ({
    page,
    mockBackend,
  }) => {
    const clients = holdResponse(CLIENTS);
    await mockBackend(
      ADMIN,
      routes({
        'GET /admin/salons': apiError(500, 'INTERNAL_SERVER_ERROR'),
        'GET /admin/salons/s1/masters': ROSTER,
        'GET /admin/clients': clients.respond,
        [LIST]: apiOk({ items: [] }),
      }),
    );
    const person = page.getByTestId('appointments-scope-client').getByRole('combobox');

    await signIn(page, ADMIN, '/appointments?salonId=s1&masterId=m-gone&clientId=c-gone');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await expect(page.getByTestId('appointments-scope-salon').getByRole('combobox')).toHaveText(
      'Невідомий Салон',
    );
    await expect(page.getByTestId('appointments-scope-master').getByRole('combobox')).toHaveText(
      'Невідомий Майстер',
    );

    // Nobody is unknown to a list that has not answered yet.
    await expect(person).toHaveText('Будь-який Клієнт');
    await clients.release();
    await expect(person).toHaveText('Невідомий Клієнт');
  });

  const REFUSED = apiError(503, 'INTERNAL_SERVER_ERROR');

  for (const { testId, call, list, chosen, unknown, name } of [
    {
      testId: 'appointments-scope-salon',
      call: 'GET /admin/salons',
      list: SALONS,
      chosen: 'salonId=s1',
      unknown: 'Невідомий Салон',
      name: 'Beauty Lab · Chișinău · s1@bookme.md · +37360000000',
    },
    {
      testId: 'appointments-scope-master',
      call: 'GET /admin/masters',
      list: MASTERS,
      chosen: 'masterId=m9',
      unknown: 'Невідомий Майстер',
      name: 'Ana Rusu · Chișinău · m9@bookme.md · +37360000002',
    },
    {
      testId: 'appointments-scope-client',
      call: 'GET /admin/clients',
      list: CLIENTS,
      chosen: 'clientId=c1',
      unknown: 'Невідомий Клієнт',
      name: 'Maria Client · maria@bookme.md · +37360000003',
    },
  ]) {
    test(`${testId} says that its list did not load, and reads it when it is opened again`, async ({
      page,
      mockBackend,
    }) => {
      let answers = false;
      await mockBackend(
        ADMIN,
        routes({
          [DAY_STATE]: dayState({ run: null, result: null }),
          [LIST]: apiOk({ items: [] }),
          'GET /admin/salons/s1/masters': ROSTER,
          [call]: () => (answers ? list : REFUSED),
        }),
      );
      const picker = page.getByTestId(testId);

      await signIn(page, ADMIN, '/appointments');
      await expect(page.getByTestId('appointments-day-never')).toBeVisible();
      await openList(picker);
      await expect(notLoadedIn(picker)).toBeVisible();
      await searchOf(picker).fill('studio');
      await expect(notLoadedIn(picker)).toHaveCount(1);
      await expect(nothingFoundIn(picker)).toHaveCount(0);

      // With somebody chosen by the address the list is not empty, and still says it, once.
      await page.goto(`/appointments?${chosen}`);
      await expect(page.getByTestId('appointments-empty')).toBeVisible();
      await openList(picker);
      await expect(notLoadedIn(picker)).toBeVisible();
      expect(await optionNames(picker)).toEqual([unknown]);
      await searchOf(picker).fill('studio');
      await expect(optionsOf(picker)).toHaveCount(0);
      await expect(notLoadedIn(picker)).toHaveCount(1);

      await closeList(picker);
      answers = true;
      await openSelect(picker);
      await expect(picker.getByRole('combobox')).toHaveText(name);
      expect(await optionNames(picker)).toEqual([name]);
      await expect(notLoadedIn(picker)).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(chosen));
      await searchOf(picker).fill('studio');
      await expect(nothingFoundIn(picker)).toBeVisible();
    });
  }

  test('another Салон has a Ростер of its own to read, whatever became of the one before', async ({
    page,
    mockBackend,
  }) => {
    const refused = holdResponse(REFUSED);
    const read = holdResponse(ROSTER);
    const second = [refused, read];
    const mock = await mockBackend(
      ADMIN,
      routes({
        [LIST]: apiOk({ items: [] }),
        'GET /admin/salons': listOf([SALON, { ...SALON, salonId: 's2', name: 'Nails Bar' }]),
        'GET /admin/salons/s1/masters': REFUSED,
        'GET /admin/salons/s2/masters': () => second.shift()!.respond(),
      }),
    );
    const askedOfFirst = () => mock.bodies['GET /admin/salons/s1/masters'].length;
    const master = page.getByTestId('appointments-scope-master');

    await signIn(page, ADMIN, '/appointments?salonId=s1&masterId=m2');
    await expect(page.getByTestId('appointments-empty')).toBeVisible();
    await openList(master);
    await expect(notLoadedIn(master)).toBeVisible();
    expect(await optionNames(master)).toEqual(['Невідомий Майстер']);
    await searchOf(master).fill('studio');
    await expect(optionsOf(master)).toHaveCount(0);
    await expect(notLoadedIn(master)).toHaveCount(1);
    await closeList(master);

    await choose(
      page.getByTestId('appointments-scope-salon'),
      'Nails Bar · Chișinău · s1@bookme.md · +37360000000',
    );
    await refused.requested;
    const asked = askedOfFirst();
    await expect(spinnerOf(master)).toBeVisible();
    await refused.release();
    await expect(spinnerOf(master)).toHaveCount(0);

    // The Ростер of this one did not load either, so opening the picker reads it, not the other.
    await openList(master);
    await read.requested;
    await expect(loadingIn(master)).toBeVisible();
    await read.release();
    await expectOnly(optionsOf(master), ['Ion Popa']);
    expect(askedOfFirst()).toBe(asked);
  });

  test('a list still on its way does not open, and a long one comes into the picker opened to repeat it', async ({
    page,
    mockBackend,
  }) => {
    const salons = holdResponse(SALONS);
    const clients = holdAfterFirst((_, call) =>
      call === 0
        ? REFUSED
        : listOf(
            Array.from({ length: 150 }, (_, index) =>
              client(`c${index}`, { name: `Client ${String(index).padStart(3, '0')}` }),
            ),
          ),
    );
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        'GET /admin/salons': salons.respond,
        'GET /admin/clients': clients.respond,
      }),
    );
    const salon = page.getByTestId('appointments-scope-salon');
    const picker = page.getByTestId('appointments-scope-client');

    await signIn(page, ADMIN, '/appointments');
    await salons.requested;
    await expect(spinnerOf(salon)).toBeVisible();
    await salon.getByRole('combobox').click();
    await salons.release();
    await expect(spinnerOf(salon)).toHaveCount(0);
    await expect(salon.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');

    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    await openList(picker);
    await expect.poll(() => clients.held.length).toBe(1);
    await expect(loadingIn(picker)).toBeVisible();
    await clients.held[0].release();

    await expect(picker.getByRole('option', { name: 'Client 000' })).toBeVisible();
    await expect(loadingIn(picker)).toHaveCount(0);
    const last = picker.getByRole('option', { name: 'Client 149' });
    await expect(async () => {
      await picker
        .locator('.p-virtualscroller')
        .evaluate((node) => node.scrollTo(0, node.scrollHeight));
      await expect(last).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await searchOf(picker).fill('c77@');
    await expectOnly(optionsOf(picker), ['Client 077']);
    expect(clients.held).toHaveLength(1);
  });

  test('a Салон of the address whose id is no id is not asked for its Ростер', async ({
    page,
    mockBackend,
  }) => {
    // API Gateway would read it as `/admin/clients/c1/masters`: another path than the one asked.
    const roster = 'GET /admin/salons/..%2Fclients%2Fc1/masters';
    const asked: URLSearchParams[] = [];
    const mock = await mockBackend(
      ADMIN,
      routes({
        [roster]: ROSTER,
        [LIST]: (url) => {
          asked.push(url.searchParams);
          return apiError(404, 'NOT_FOUND');
        },
      }),
    );

    await signIn(page, ADMIN, '/appointments?salonId=..%2Fclients%2Fc1');

    await expect(page.getByTestId('appointments-failed')).toBeVisible();
    await expect(page.getByTestId('appointments-scope-salon').getByRole('combobox')).toHaveText(
      'Невідомий Салон',
    );
    // In the query it is a value like any other, and it reaches the backend whole.
    expect(asked.map((params) => params.get('salonId'))).toEqual(['../clients/c1']);
    expect(mock.bodies[roster]).toBeUndefined();
  });

  test('a Клієнт is found by all that the Клієнти list finds him by', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        'GET /admin/clients': listOf([
          client('c1', { name: 'Олена Ștefănescu-Ковальчук', phone: '+37360024008' }),
          client('c2', { name: 'Ion Popa', email: 'first@example.com', phone: '+37360024019' }),
          client('c3', { name: 'Ion Popa', email: 'second@example.com', phone: '+37379000600' }),
          client('c4', { name: 'Ion Popa', email: '', phone: '+37360024008', status: 'deleted' }),
        ]),
      }),
    );
    const searches = [
      ['+373 600 24 008', ['+37360024008']],
      ['060024019', ['first@example.com']],
      ['stefanescu', ['+37360024008']],
      ['Ковальчук Олена', ['+37360024008']],
      ['second@example', ['+37379000600']],
      ['Popa Ion', ['first@example.com', 'second@example.com']],
    ] as const;

    await signIn(page, ADMIN, '/appointments');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    const picker = page.getByTestId('appointments-scope-client');
    await openSelect(picker);
    for (const [typed, found] of searches) {
      await searchOf(picker).fill(typed);
      await expectOnly(optionsOf(picker), found);
    }

    await page.goto('/clients?sort=name&dir=asc');
    await expect(page.getByTestId('client-row')).toHaveCount(3);
    for (const [typed, found] of searches) {
      await page.getByTestId('clients-search').fill(typed);
      await expectOnly(page.getByTestId('client-row'), found);
    }
  });

  test('a long list ends with its last option, and a long name is one row of it', async ({
    page,
    mockBackend,
  }) => {
    const many = Array.from({ length: 150 }, (_, index) =>
      client(`c${index}`, { name: `Client ${String(index).padStart(3, '0')}` }),
    );
    many[148] = client('c148', {
      name: `Client 148 ${'Довгеімʼя '.repeat(12)}`,
      email: `${'very-long-address.'.repeat(8)}@example.com`,
    });
    await mockBackend(
      ADMIN,
      routes({
        [DAY_STATE]: dayState({ run: null, result: null }),
        'GET /admin/clients': listOf(many),
      }),
    );
    await signIn(page, ADMIN, '/appointments');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();

    const picker = page.getByTestId('appointments-scope-client');
    await openSelect(picker);
    const list = picker.locator('.p-virtualscroller');
    const last = picker.getByRole('option', { name: 'Client 149' });
    await expect(async () => {
      await list.evaluate((node) => node.scrollTo(0, node.scrollHeight));
      await expect(last).toBeVisible({ timeout: 1_000 });
    }).toPass();

    const bottomOf = async (locator: Locator): Promise<number> => {
      const box = (await locator.boundingBox())!;
      return box.y + box.height;
    };
    await expect
      .poll(async () => Math.abs((await bottomOf(last)) - (await bottomOf(list))))
      .toBeLessThanOrEqual(1);
    const sizes = await optionsOf(picker).evaluateAll((options: HTMLElement[]) =>
      options.map(({ offsetWidth, offsetHeight }) => `${offsetWidth}x${offsetHeight}`),
    );
    expect(new Set(sizes).size, `sizes of the options: ${sizes.join(', ')}`).toBe(1);
    // A long name is cut: nothing of it is off to the side.
    expect(await list.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  });

  for (const width of [1440, 390]) {
    test(`the chosen one takes one line at ${width} px, and a pointer over it tells the whole`, async ({
      page,
      mockBackend,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const name = 'Салон краси з дуже довгою назвою на шістдесят символів рівно';
      const person = client('c1', {
        name: 'Олександра-Вікторія Ștefănescu-Ковальчук',
        email: 'oleksandra-viktoria.stefanescu-kovalchuk@example.com',
      });
      await mockBackend(
        ADMIN,
        routes({
          [DAY_STATE]: dayState({ run: null, result: null }),
          'GET /admin/salons': listOf([{ ...SALON, name }]),
          'GET /admin/clients': listOf([person]),
          'GET /admin/salons/s1/masters': ROSTER,
          [LIST]: apiOk({ items: [] }),
        }),
      );
      await signIn(page, ADMIN, '/appointments');
      await expect(page.getByTestId('appointments-day-never')).toBeVisible();
      const filters = page.locator('.appointment-filters').first();
      const before = await heightOf(filters);

      for (const [testId, label] of [
        ['appointments-scope-salon', `${name} · Chișinău · s1@bookme.md · +37360000000`],
        ['appointments-scope-client', `${person.name} · ${person.email} · ${person.phone}`],
      ] as const) {
        const picker = page.getByTestId(testId);
        await choose(picker, label);
        expect(await heightOf(filters)).toBe(before);
        await expectWholeOnHover(picker, label);
      }
    });
  }
});
