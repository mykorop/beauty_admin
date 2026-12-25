import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  type ApiMock,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  expect,
  NO_DETAILED_STATS,
  signIn,
  test,
} from './fixtures/app.fixture';
import { detailedStatsResult } from './fixtures/detailed-stats';
import { choose, optionsOf } from './fixtures/select';
import { pressInPlace, scrollOf, scrollPageTo, turnWheel } from './fixtures/scroll';
import type { CognitoAccount } from './fixtures/cognito-mock';

/**
 * How far down a page is after a way back to it, a page of a list, or a press in the menu, and that
 * nothing else moves it. The Салони have the plain cases of their own, in `salons.spec.ts`.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const NO_ENTRIES = apiOk({ items: [], nextCursor: null });
const LEFT_AT = 700;

/** A profile of any kind: each list and card reads the fields of its own and ignores the rest. */
const profile = (id: string, name: string) => ({
  salonId: id,
  masterId: id,
  clientId: id,
  name,
  firstName: name,
  lastName: '',
  ownerName: 'Ana Rusu',
  city: 'Chișinău',
  cityCode: '0100000',
  email: `${id}@bookme.md`,
  phone: '+37360000000',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.5,
  reviewCount: 3,
  language: 'uk',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
});

const PROFILES = Array.from({ length: 60 }, (_, i) =>
  profile(`p${i}`, `Studio ${String(i).padStart(2, '0')}`),
);
const LISTING = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: PROFILES });
const BY_NAME = '?q=studio&sort=name&dir=asc';

/** The Салони are the third, with the same table. */
const LISTS = [
  { path: '/independent-masters', row: 'master-row', read: 'GET /admin/masters' },
  { path: '/clients', row: 'client-row', read: 'GET /admin/clients' },
];

const menuLink = (page: Page, name: string): Locator =>
  page.getByTestId('sidebar').getByRole('link', { name, exact: true });

/** The first of them that begins in the lower half of the screen. */
async function inTheMiddle(page: Page, rows: Locator): Promise<Locator> {
  const middle = page.viewportSize()!.height / 2;
  const index = await rows.evaluateAll(
    (all, y) => all.findIndex((row) => row.getBoundingClientRect().top >= y),
    middle,
  );
  expect(index).toBeGreaterThanOrEqual(0);
  return rows.nth(index);
}

type MockBackend = (account: CognitoAccount, routes: MockRoutes) => Promise<ApiMock>;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

for (const list of LISTS) {
  // Beside the menu the workspace scrolls, under it the window does.
  for (const width of [1440, 700]) {
    test(`${list.path} at ${width}px: Back and «До списку …» return to the rows, a page starts from its first`, async ({
      page,
      mockBackend,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.read]: LISTING,
        ...Object.fromEntries(PROFILES.map((it) => [`${list.read}/${it.salonId}`, apiOk(it)])),
      });
      await signIn(page, ADMIN, list.path + BY_NAME);
      const rows = page.getByTestId(list.row);
      await expect(rows).toHaveCount(25);

      for (const wayBack of [() => page.goBack(), () => page.getByTestId('card-back').click()]) {
        await scrollPageTo(page, 400);
        const row = await inTheMiddle(page, rows);
        const name = (await row.getByRole('link').innerText()).trim();
        await pressInPlace(row.getByRole('link'));
        await expect(page.getByTestId('card-title')).toHaveText(name);
        await wayBack();
        await expect.poll(() => scrollOf(page)).toBe(400);
        await expect(rows.filter({ hasText: name })).toBeInViewport();
      }

      await page.getByRole('button', { name: '2', exact: true }).click();
      await expect(rows.first()).toContainText('Studio 25');
      await expect(rows.first()).toBeInViewport();
      expect(await scrollOf(page)).toBe(0);

      // The number of rows on a page is another way to other rows.
      await choose(page.locator('.p-paginator p-select'), '50');
      await expect(rows).toHaveCount(50);
      await expect.poll(() => scrollOf(page)).toBe(0);
      await expect(rows.first()).toContainText('Studio 00');
    });
  }
}

test.describe('a list that arrives late', () => {
  /** Leaves the scrolled list for a card and comes back to it; the list is not there yet. */
  const comeBack = async (page: Page, mockBackend: MockBackend) => {
    const late = holdResponse(LISTING);
    let reads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': () => (reads++ === 0 ? LISTING : late.respond()),
      'GET /admin/salons/p12': apiOk(PROFILES[12]),
    });
    await signIn(page, ADMIN, `/salons${BY_NAME}`);
    const row = page.getByTestId('salon-row').filter({ hasText: PROFILES[12].name });
    await expect(row).toBeVisible();
    await scrollPageTo(page, LEFT_AT);
    await pressInPlace(row.getByText('Chișinău'));
    await expect(page.getByTestId('card-title')).toHaveText(PROFILES[12].name);
    await page.goBack();
    await late.requested;
    await expect(page.getByTestId('salons-search')).toBeVisible();
    return { late, row };
  };

  test('is shown where it was left', async ({ page, mockBackend }) => {
    const { late, row } = await comeBack(page, mockBackend);
    expect(await scrollOf(page)).toBeLessThan(LEFT_AT);

    await late.release();

    await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);
    await expect(row).toBeInViewport();
  });

  for (const [act, input] of [
    ['turns the wheel', (page: Page) => turnWheel(page, 40)],
    ['clicks', (page: Page) => page.getByTestId('section-title').click()],
    ['types', (page: Page) => page.keyboard.press('Tab')],
  ] as const) {
    test(`stays at the top for a person who ${act} meanwhile`, async ({ page, mockBackend }) => {
      const { late, row } = await comeBack(page, mockBackend);
      await input(page);
      const before = await scrollOf(page);

      await late.release();

      await expect(row).toBeAttached();
      await twoFrames(page);
      expect(await scrollOf(page)).toBe(before);
    });
  }

  test('is shown where it was left when it is older than the dashboard and rebuilt', async ({
    page,
    mockBackend,
  }) => {
    const rebuilt = holdResponse(LISTING);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': (url) =>
        url.searchParams.get('refresh') === 'true'
          ? rebuilt.respond()
          : // Five minutes older than the dashboard of `EMPTY_STATS`.
            apiOk({ builtAt: '2026-09-20T09:55:00.000Z', items: PROFILES }),
    });
    await signIn(page, ADMIN, `/salons${BY_NAME}`);
    await expect(page.getByTestId('salon-row')).toHaveCount(25);
    await scrollPageTo(page, 400);

    await menuLink(page, 'Дашборд').click();
    await expect(page.getByTestId('dashboard-built-at')).toBeVisible();
    await page.goBack();
    await rebuilt.requested;
    await rebuilt.release();

    await expect(page.getByTestId('salon-row')).toHaveCount(25);
    await expect.poll(() => scrollOf(page)).toBe(400);
  });

  test('keeps its place through a second way out and back', async ({ page, mockBackend }) => {
    const { late, row } = await comeBack(page, mockBackend);

    await page.goForward();
    await expect(page.getByTestId('card-title')).toHaveText(PROFILES[12].name);
    await late.release();
    await page.goBack();

    await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);
    await expect(row).toBeInViewport();
  });
});

test.describe('the menu', () => {
  test('opens a section from its top, from a card and from the section itself', async ({
    page,
    mockBackend,
  }) => {
    // Low enough for a list still on its way to scroll.
    await page.setViewportSize({ width: 1440, height: 420 });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': LISTING,
      'GET /admin/salons/p12': apiOk(PROFILES[12]),
    });
    await signIn(page, ADMIN, '/salons?sort=name&dir=asc');
    const rows = page.getByTestId('salon-row');
    await expect(rows).toHaveCount(25);
    await scrollPageTo(page, LEFT_AT);
    await rows.filter({ hasText: PROFILES[12].name }).getByRole('link').click();
    await expect(page.getByTestId('card-title')).toHaveText(PROFILES[12].name);

    await scrollPageTo(page, 200);
    await menuLink(page, 'Салони').click();
    await expect(page).toHaveURL(/\/salons$/);
    await expect(rows).toHaveCount(25);
    await twoFrames(page);
    expect(await scrollOf(page)).toBe(0);

    // Its own list, narrowed: only the address changes.
    await page.getByTestId('salons-search').fill('studio');
    await expect(page).toHaveURL(/\/salons\?q=studio$/);
    await scrollPageTo(page, LEFT_AT);
    await menuLink(page, 'Салони').click();
    await expect(page).toHaveURL(/\/salons$/);
    await expect.poll(() => scrollOf(page)).toBe(0);

    // And the very address it is at: the router goes nowhere.
    await scrollPageTo(page, LEFT_AT);
    await menuLink(page, 'Салони').click();
    await expect.poll(() => scrollOf(page)).toBe(0);
  });

  test('does so for «Записи» too, which writes its day into the address as it opens', async ({
    page,
    mockBackend,
  }) => {
    await page.setViewportSize({ width: 1440, height: 300 });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': LISTING,
      'GET /admin/masters': LISTING,
      'GET /admin/clients': LISTING,
      'GET /admin/appointments/day': apiOk({ run: null, result: null }),
    });
    await signIn(page, ADMIN, '/salons');
    await expect(page.getByTestId('salon-row')).toHaveCount(25);
    await scrollPageTo(page, LEFT_AT);

    const openAppointments = async () => {
      await menuLink(page, 'Записи').click();
      await expect(page).toHaveURL(/\/appointments\?date=[\d-]+$/);
      await expect.poll(() => scrollOf(page)).toBe(0);
    };
    await openAppointments();

    // The list left for it has kept its place.
    await page.goBack();
    await expect(page).toHaveURL(/\/salons$/);
    await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);

    // From «Записи» themselves: the page stays, only its address changes and changes back.
    await openAppointments();
    await expect(page.getByTestId('appointments-day-run')).toBeEnabled();
    await scrollPageTo(page, 60);
    await openAppointments();
  });

  test('says nothing of a period on «Журнал активності» and «Записи»', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': LISTING,
      'GET /admin/masters': LISTING,
      'GET /admin/clients': LISTING,
      'GET /admin/activity': NO_ENTRIES,
      'GET /admin/appointments/day': apiOk({ run: null, result: null }),
    });
    await signIn(page, ADMIN);

    for (const section of ['Журнал активності', 'Записи']) {
      await menuLink(page, section).click();
      // As lists: for a moment the page that was left is still there as well.
      await expect(page.getByTestId('section-title')).toHaveText([section]);
      await expect(page.getByTestId('period-note')).toHaveText(['']);
    }
  });
});

test('«До списку …» of a card without a profile returns to the row as well', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons': LISTING,
    'GET /admin/salons/p12': apiError(404, 'NOT_FOUND'),
  });
  await signIn(page, ADMIN, `/salons${BY_NAME}`);
  const row = page.getByTestId('salon-row').filter({ hasText: PROFILES[12].name });
  await expect(row).toBeVisible();
  await scrollPageTo(page, LEFT_AT);

  await pressInPlace(row.getByText('Chișinău'));
  await expect(page.getByTestId('card-not-found')).toBeVisible();
  await page.getByTestId('card-back').click();

  await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);
  await expect(row).toBeInViewport();
});

test('a card opened in another section leads to the top of the list, whatever was seen of it', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/clients': LISTING,
    'GET /admin/clients/p1': apiOk(PROFILES[1]),
    'GET /admin/audit': apiOk({ items: [auditEntry(1)], nextCursor: null }),
  });
  await signIn(page, ADMIN, '/clients');
  await expect(page.getByTestId('client-row')).toHaveCount(25);
  await scrollPageTo(page, 400);

  await menuLink(page, 'Журнал дій').click();
  await page.getByTestId('audit-target').click();
  await expect(page.getByTestId('card-title')).toHaveText(PROFILES[1].name);
  await page.getByTestId('card-back').click();

  await expect(page.getByTestId('client-row')).toHaveCount(25);
  await twoFrames(page);
  expect(await scrollOf(page)).toBe(0);
});

test('a filter and the tabs of a card leave the page where it is', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons': LISTING,
    'GET /admin/salons/p1': apiOk(PROFILES[1]),
    'GET /admin/salons/p1/masters': apiOk({ items: [] }),
    'GET /admin/audit': NO_ENTRIES,
  });
  await signIn(page, ADMIN, `/salons${BY_NAME}&page=2`);
  const rows = page.getByTestId('salon-row');
  await expect(rows.first()).toContainText('Studio 25');
  // Little enough for the filter to stand whole on the screen: a focus moves the page to it.
  await scrollPageTo(page, 20);

  // It takes the list back to its first page as well, and still moves nothing.
  const status = page.getByTestId('salons-status-filter');
  await pressInPlace(status.locator('.p-select-dropdown'));
  await pressInPlace(optionsOf(status).filter({ hasText: 'Активний' }));
  await expect(page).toHaveURL(/\?q=studio&status=active&sort=name&dir=asc$/);
  await expect(rows.first()).toContainText('Studio 00');
  await twoFrames(page);
  expect(await scrollOf(page)).toBe(20);

  await page.setViewportSize({ width: 1440, height: 300 });
  await scrollPageTo(page, 0);
  await rows.nth(1).getByRole('link').click();
  await expect(page.getByTestId('card-title')).toHaveText(PROFILES[1].name);
  await scrollPageTo(page, 50);
  await pressInPlace(page.getByTestId('card-tab').filter({ hasText: 'Список майстрів' }));
  await expect(page.getByTestId('roster-empty')).toBeVisible();
  await twoFrames(page);
  expect(await scrollOf(page)).toBe(50);
});

test('«До списку майстрів» returns to the Майстер it was left at', async ({
  page,
  mockBackend,
}) => {
  const roster = PROFILES.slice(0, 30).map((master) => ({
    ...master,
    isOwner: false,
    masterName: master.name,
    masterAvatar: '',
    status: 'ACTIVE',
    commissionPercent: 40,
    joinedAt: '2026-02-01T09:00:00.000Z',
  }));
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons/s1': apiOk(profile('s1', 'Beauty Lab')),
    'GET /admin/salons/s1/masters': apiOk({ items: roster }),
    'GET /admin/salons/s1/masters/p20': apiOk(roster[20]),
  });
  await signIn(page, ADMIN, '/salons/s1/roster');
  const row = page.getByTestId('roster-row').filter({ hasText: roster[20].name });
  await row.scrollIntoViewIfNeeded();
  const left = await scrollOf(page);
  expect(left).toBeGreaterThan(0);

  await pressInPlace(row.getByTestId('roster-name'));
  await expect(page.getByTestId('card-title')).toHaveText(roster[20].name);
  await page.getByTestId('card-back').click();

  await expect.poll(() => scrollOf(page)).toBe(left);
  await expect(row).toBeInViewport();
});

test.describe('the journals', () => {
  for (const journal of [
    {
      path: '/activity-log',
      row: 'activity-row',
      more: 'activity-more',
      read: 'GET /admin/activity',
      entry: activityEntry,
    },
    {
      path: '/audit-log',
      row: 'audit-row',
      more: 'audit-more',
      read: 'GET /admin/audit',
      entry: auditEntry,
    },
  ]) {
    test(`Back to ${journal.path} returns to the place in the first page, or to its end`, async ({
      page,
      mockBackend,
    }) => {
      const pageFrom = (first: number) =>
        Array.from({ length: 50 }, (_, i) => journal.entry(first + i));
      const cards = Object.fromEntries(
        PROFILES.map((it) => [`GET /admin/clients/${it.clientId}`, apiOk(it)]),
      );
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        ...cards,
        [journal.read]: (url) =>
          url.searchParams.has('cursor')
            ? apiOk({ items: pageFrom(50), nextCursor: null })
            : apiOk({ items: pageFrom(0), nextCursor: 'next' }),
      });
      await signIn(page, ADMIN, journal.path);
      const rows = page.getByTestId(journal.row);
      await expect(rows).toHaveCount(50);

      const openCardAndReturn = async () => {
        const row = await inTheMiddle(page, rows);
        await pressInPlace(row.locator('a[href^="/clients/"]').first());
        await expect(page.getByTestId('card-title')).toBeVisible();
        await page.goBack();
        await expect(rows).toHaveCount(50);
      };
      await scrollPageTo(page, LEFT_AT);
      await openCardAndReturn();
      await expect.poll(() => scrollOf(page)).toBe(LEFT_AT);

      await page.getByTestId(journal.more).click();
      await expect(rows).toHaveCount(100);
      await rows.nth(80).scrollIntoViewIfNeeded();
      await openCardAndReturn();
      await expect(rows.last()).toBeInViewport();
      await expect(page.getByTestId(journal.more)).toBeInViewport();
    });
  }
});

test.describe('the dashboard', () => {
  const NEEDY = PROFILES.map((it) => ({
    kind: 'salon',
    id: it.salonId,
    salonId: null,
    salonName: null,
    name: it.name,
    city: 'Chișinău',
    createdAt: '2026-02-01T10:00:00.000Z',
    lastAppointmentAt: null,
    flags: ['noServices'],
    gaps: [],
  }));
  const STATS = apiOk({
    run: null,
    result: detailedStatsResult({
      attention: { window: { from: '2026-08-25', to: '2026-09-23' }, items: NEEDY },
    }),
  });

  for (const last of ['GET /admin/stats/basic', 'GET /admin/stats/detailed']) {
    test(`Back from a profile of «Потребують уваги» returns to it, ${last} answered last`, async ({
      page,
      mockBackend,
    }) => {
      const answers: Record<string, MockResponse> = {
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': STATS,
      };
      const first = Object.keys(answers).find((route) => route !== last)!;
      const late = holdResponse(answers[last]);
      let reads = 0;
      let left = false;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/p20': apiOk(PROFILES[20]),
        [first]: answers[first],
        [last]: () => (left && reads++ === 0 ? late.respond() : answers[last]),
      });
      await signIn(page, ADMIN, '/dashboard?attention=noServices');
      const link = page.getByTestId('attention-link').filter({ hasText: PROFILES[20].name });
      await expect(page.getByTestId('tile-salons-total')).toBeVisible();
      await link.scrollIntoViewIfNeeded();
      const place = await scrollOf(page);
      expect(place).toBeGreaterThan(LEFT_AT);
      const { y } = (await link.boundingBox())!;

      await pressInPlace(link);
      await expect(page.getByTestId('card-title')).toHaveText(PROFILES[20].name);
      left = true;
      await page.goBack();
      await late.requested;
      await late.release();

      await expect(page.getByTestId('tile-salons-total')).toBeAttached();
      await expect(link).toBeInViewport();
      await expect.poll(() => scrollOf(page)).toBe(place);
      expect((await link.boundingBox())!.y).toBeCloseTo(y, 0);
    });
  }
});

/** Lets the page be drawn, and whatever answers to its new size run. */
const twoFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
      ),
  );

function auditEntry(index: number) {
  const target = PROFILES[index % PROFILES.length];
  return {
    auditId: `a${index}`,
    adminId: 'e2e-user-sub',
    adminEmail: ADMIN.email,
    targetType: 'client',
    targetId: target.clientId,
    targetName: target.name,
    salonId: null,
    action: 'client.block',
    createdAt: '2026-09-21T10:00:00.000Z',
    changes: [],
    reason: 'Spam',
    affected: [],
  };
}

function activityEntry(index: number) {
  const actor = PROFILES[index % PROFILES.length];
  return {
    activityId: `act-${index}`,
    createdAt: '2026-09-21T10:00:00.000Z',
    stage: 'dev',
    service: 'client-api',
    route: 'PATCH /client/appointments/{appointmentId}/cancel',
    pathParams: { appointmentId: 'appt-1' },
    actor: { id: actor.clientId, role: 'client', name: actor.name },
    claimedActorId: null,
    salonId: null,
    masterId: null,
    place: null,
    outcome: 'ok',
    status: 200,
    error: null,
    durationMs: 87,
    requestBody: null,
    requestBodyTruncated: false,
    client: null,
    requestId: 'req-1',
    traceId: null,
    sentryEventId: null,
  };
}
