import type { Locator, Page } from '@playwright/test';
import { apiError, apiOk, type MockResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, goBackTo, signIn, test } from './fixtures/app.fixture';
import { choose } from './fixtures/select';

/**
 * «Відкрити «Історію»» and «Відкрити в Журналі дій» of a Журнал активності entry land on the very
 * change it caused: the address names it (`?entry=<auditId>`), and the list reads on to it, brings
 * it on the screen and marks it. `activity-log.spec.ts` has the addresses themselves.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const ACTIVITY = 'GET /admin/activity';
const AUDIT = 'GET /admin/audit';
const DATE = '2026-09-21T10:00:00.000Z';

/** One profile that every kind of card can read. */
const PROFILE = {
  salonId: 's1',
  masterId: 'm1',
  clientId: 'c1',
  name: 'Beauty Lab',
  masterName: 'Ion Popa',
  ownerName: 'Ana Rusu',
  firstName: 'Maria',
  lastName: 'Rusu',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  salon: null,
  language: 'uk',
  specialization: 'barber',
  createdAt: DATE,
  updatedAt: DATE,
  shortLinks: { random: null, handle: null },
};
const CARDS: MockRoutes = {
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(PROFILE),
  'GET /admin/masters/m1': apiOk(PROFILE),
  'GET /admin/clients/c1': apiOk(PROFILE),
  'GET /admin/salons/s1/masters/m1': apiOk({ ...PROFILE, status: 'ACTIVE' }),
};

/** The `auditId` of the change numbered `number`: 1 is the oldest. */
const idOf = (number: number): string =>
  `0b6f0f4e-6a57-4a53-9d2b-${String(number).padStart(12, '0')}`;

type Target = { type: string; id: string; salonId: string | null; action: string };
const SALON: Target = { type: 'salon', id: 's1', salonId: 's1', action: 'salon.profile.update' };
const SETTINGS: Target = {
  type: 'platform',
  id: 'settings',
  salonId: null,
  action: 'platform.ukrainian_phones.update',
};

/** A change as tall as an edit of six fields makes it: three of them do not fit in the window. */
const change = (number: number, { type, id, salonId, action }: Target = SALON) => ({
  auditId: idOf(number),
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: type,
  targetId: id,
  salonId,
  action,
  createdAt: DATE,
  changes: ['name', 'description', 'phone', 'email', 'addressStreet', 'addressHouseNumber'].map(
    (field) => ({ field, before: `${field} ${number - 1}`, after: `${field} ${number}` }),
  ),
  reason: null,
  affected: [],
});

/** What the change numbered `number` left in the Журнал активності. */
const activityOf = (number: number, { type, id, salonId, action }: Target = SALON) => ({
  activityId: `act-${number}`,
  createdAt: DATE,
  stage: 'dev',
  service: 'admin-api',
  route: 'PATCH /admin/salons/{salonId}',
  pathParams: {},
  actor: { id: 'e2e-user-sub', role: 'admin', name: null },
  claimedActorId: null,
  salonId,
  masterId: null,
  place: null,
  outcome: 'ok',
  status: 200,
  error: null,
  durationMs: 87,
  requestBody: null,
  requestBodyTruncated: false,
  client: null,
  requestId: `req-${number}`,
  traceId: null,
  sentryEventId: null,
  effects: [{ kind: 'audit', auditId: idOf(number), target: { type, id }, salonId, action }],
});

const pageOf = (items: unknown[], nextCursor: string | null = null): MockResponse =>
  apiOk({ items, nextCursor });

/** The marked entries of the list, in «Історія» or in the Журнал дій. */
const marked = (page: Page): Locator =>
  page.locator(
    '[aria-current="true"]:is([data-testid="history-entry"], [data-testid="audit-row"])',
  );

const tab = (page: Page, name: string): Locator =>
  page.getByTestId('card-tab').filter({ hasText: name });

/** Follows the link of the entry in the given row of the Журнал активності on the screen. */
async function openChange(page: Page, row: number): Promise<void> {
  await page.getByTestId('activity-row-toggle').nth(row).click();
  await page.getByTestId('activity-effect-history').click();
}

test.describe('«Історія» opened from the change it stands beside', () => {
  test('shows and marks the oldest of three changes of one minute; opened by its tab it marks nothing', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...CARDS,
      [ACTIVITY]: pageOf([activityOf(3), activityOf(2), activityOf(1)]),
      [AUDIT]: pageOf([change(3), change(2), change(1)]),
    });
    await signIn(page, ADMIN, '/salons/s1/activity');

    await openChange(page, 2);

    await expect(page).toHaveURL(new RegExp(`/salons/s1/history\\?entry=${idOf(1)}$`));
    await expect(marked(page)).toHaveCount(1);
    await expect(marked(page)).toContainText('phone 1');
    await expect(marked(page).getByRole('heading')).toBeInViewport({ ratio: 1 });
    // Framed, so that it does not hang on colour alone.
    await expect(marked(page)).toHaveCSS('outline-style', 'solid');

    // The tab leads to the whole «Історія», pressed on it and from another tab alike.
    await tab(page, 'Історія').click();
    await expect(page).toHaveURL(/\/salons\/s1\/history$/);
    await expect(marked(page)).toHaveCount(0);
    await expect(page.getByTestId('history-entry')).toHaveCount(3);

    await page.goBack();
    await expect(marked(page)).toContainText('phone 1');
    await tab(page, 'Активність').click();
    await expect(page.getByTestId('activity-row')).toHaveCount(3);
    await tab(page, 'Історія').click();
    await expect(page.getByTestId('history-entry')).toHaveCount(3);
    await expect(page).toHaveURL(/\/salons\/s1\/history$/);
    await expect(marked(page)).toHaveCount(0);
  });

  for (const { who, target, address } of [
    { who: 'a Салон', target: SALON, address: '/salons/s1/history' },
    {
      who: 'a Майстер салону',
      target: { type: 'master', id: 'm1', salonId: 's1', action: 'salon.master.update' },
      address: '/salons/s1/masters/m1/history',
    },
    {
      who: 'a Незалежний майстер',
      target: { type: 'master', id: 'm1', salonId: null, action: 'master.profile.update' },
      address: '/independent-masters/m1/history',
    },
    {
      who: 'a Клієнт',
      target: { type: 'client', id: 'c1', salonId: null, action: 'client.block' },
      address: '/clients/c1/history',
    },
  ]) {
    test(`reads on to a change of the second page, on the card of ${who}`, async ({
      page,
      mockBackend,
    }) => {
      const asked: { target: string | null; cursor: string | null }[] = [];
      await mockBackend(ADMIN, {
        ...CARDS,
        [ACTIVITY]: pageOf([activityOf(1, target)]),
        [AUDIT]: ({ searchParams }) => {
          asked.push({ target: searchParams.get('target'), cursor: searchParams.get('cursor') });
          return searchParams.has('cursor')
            ? pageOf([change(1, target)], 'next-2')
            : pageOf([change(4, target), change(3, target), change(2, target)], 'next-1');
        },
      });
      await signIn(page, ADMIN, '/activity-log');

      await openChange(page, 0);

      await expect(page).toHaveURL(new RegExp(`${address}\\?entry=${idOf(1)}$`));
      await expect(marked(page)).toContainText('phone 1');
      await expect(marked(page).getByRole('heading')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('history-entry')).toHaveCount(4);
      // Found, it reads no further.
      await expect(page.getByTestId('history-more')).toBeEnabled();
      const whose = `${target.type}:${target.id}`;
      await expect
        .poll(() => asked)
        .toEqual([
          { target: whose, cursor: null },
          { target: whose, cursor: 'next-1' },
        ]);
    });
  }

  test('gives up after five pages, as if none was asked for; should «Ще» bring it, it is shown and marked', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    await mockBackend(ADMIN, {
      ...CARDS,
      // One change a page, the newest first: the seventh is the oldest.
      [AUDIT]: ({ searchParams }) => {
        const cursor = searchParams.get('cursor');
        cursors.push(cursor);
        const read = Number(cursor ?? 0);
        return pageOf([change(7 - read)], read < 6 ? String(read + 1) : null);
      },
    });
    await signIn(page, ADMIN, `/salons/s1/history?entry=${idOf(2)}`);

    const entries = page.getByTestId('history-entry');
    await expect(entries).toHaveCount(5);
    await expect(page.getByTestId('history-more')).toBeEnabled();
    await expect(marked(page)).toHaveCount(0);

    await page.getByTestId('history-more').click();

    await expect(entries).toHaveCount(6);
    await expect(marked(page)).toContainText('phone 2');
    await expect(marked(page).getByRole('heading')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('history-more')).toBeEnabled();
    await expect.poll(() => cursors).toEqual([null, '1', '2', '3', '4', '5']);
  });

  test('stops at a refused page, and goes on from there with the next press on «Ще»', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    await mockBackend(ADMIN, {
      ...CARDS,
      [AUDIT]: ({ searchParams }) => {
        const cursor = searchParams.get('cursor');
        cursors.push(cursor);
        if (cursor === null) {
          return pageOf([change(3)], 'next-1');
        }
        if (cursor === 'next-1') {
          return cursors.length === 2
            ? apiError(500, 'INTERNAL_SERVER_ERROR')
            : pageOf([change(2)], 'next-2');
        }
        return pageOf([change(1)]);
      },
    });
    await signIn(page, ADMIN, `/salons/s1/history?entry=${idOf(1)}`);

    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(page.getByTestId('history-more')).toBeEnabled();
    await expect(page.getByTestId('history-entry')).toHaveCount(1);

    await page.getByTestId('history-more').click();

    await expect(marked(page)).toContainText('phone 1');
    await expect.poll(() => cursors).toEqual([null, 'next-1', 'next-1', 'next-2']);
  });

  test('ignores an entry that is no id: the first page, as without one', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    await mockBackend(ADMIN, {
      ...CARDS,
      [AUDIT]: ({ searchParams }) => {
        cursors.push(searchParams.get('cursor'));
        return searchParams.has('cursor') ? pageOf([change(1)]) : pageOf([change(2)], 'next-1');
      },
    });
    await signIn(page, ADMIN, '/salons/s1/history?entry=a1');

    await expect(page.getByTestId('history-entry')).toHaveCount(1);
    await expect(page.getByTestId('history-more')).toBeEnabled();
    await page.getByTestId('history-more').click();

    await expect(page.getByTestId('history-entry')).toHaveCount(2);
    await expect(marked(page)).toHaveCount(0);
    await expect.poll(() => cursors).toEqual([null, 'next-1']);
  });

  test('asked for another change on the list it already shows, reads on to that one', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...CARDS,
      [AUDIT]: ({ searchParams }) =>
        searchParams.has('cursor') ? pageOf([change(1)]) : pageOf([change(3), change(2)], 'next-1'),
    });
    await signIn(page, ADMIN, `/salons/s1/history?entry=${idOf(2)}`);
    await expect(marked(page)).toContainText('phone 2');

    await goBackTo(page, `/salons/s1/history?entry=${idOf(1)}`);

    await expect(marked(page)).toContainText('phone 1');
    await expect(page.getByTestId('history-entry')).toHaveCount(3);
  });

  test('come back to with Back, marks the change and leaves the page where it was', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...CARDS,
      [ACTIVITY]: pageOf([]),
      [AUDIT]: pageOf([change(3), change(2), change(1)]),
    });
    await signIn(page, ADMIN, `/salons/s1/history?entry=${idOf(1)}`);
    const heading = marked(page).getByRole('heading');
    await expect(heading).toBeInViewport({ ratio: 1 });

    const workspace = page.locator('.shell-workspace');
    await workspace.evaluate((main) => (main.scrollTop = 0));
    await expect(heading).not.toBeInViewport();
    await tab(page, 'Активність').click();
    await expect(page.getByTestId('activity-empty')).toBeVisible();
    await page.goBack();

    await expect(marked(page)).toContainText('phone 1');
    expect(await workspace.evaluate((main) => main.scrollTop)).toBe(0);
  });
});

test.describe('the Журнал дій opened from a change of the platform’s settings', () => {
  test('opens and marks its row, on the second page too; another filter drops it', async ({
    page,
    mockBackend,
  }) => {
    const older = Array.from({ length: 30 }, (_, index) => change(index + 2, SETTINGS)).reverse();
    await mockBackend(ADMIN, {
      ...CARDS,
      [ACTIVITY]: pageOf([activityOf(1, SETTINGS)]),
      [AUDIT]: ({ searchParams }) =>
        searchParams.has('cursor') ? pageOf([change(1, SETTINGS)]) : pageOf(older, 'next-1'),
    });
    await signIn(page, ADMIN, '/activity-log');

    await openChange(page, 0);

    await expect(page).toHaveURL(new RegExp(`/audit-log\\?.*&entry=${idOf(1)}$`));
    await expect(marked(page)).toHaveCount(1);
    await expect(marked(page)).toBeInViewport({ ratio: 1 });
    await expect(marked(page)).toHaveCSS('outline-style', 'solid');
    // It alone is open, with its values.
    await expect(marked(page).getByTestId('audit-row-toggle')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.getByTestId('audit-details')).toHaveCount(1);
    await expect(page.getByTestId('audit-details')).toContainText('phone 1');
    await expect(page.getByTestId('audit-details')).toBeInViewport();

    // Shut by hand it stays marked.
    await marked(page).getByTestId('audit-row-toggle').click();
    await expect(page.getByTestId('audit-details')).toHaveCount(0);
    await expect(marked(page)).toHaveCount(1);

    await choose(page.getByTestId('audit-filter-target-type'), 'Клієнт');
    await expect(page).toHaveURL(/\/audit-log\?.*targetType=client/);
    expect(new URL(page.url()).searchParams.has('entry')).toBe(false);
    await expect(page.getByTestId('audit-row')).toHaveCount(30);
    await expect(marked(page)).toHaveCount(0);
  });

  test('«Оновити» starts from the newest rows and does not go for it again', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    await mockBackend(ADMIN, {
      ...CARDS,
      [AUDIT]: ({ searchParams }) => {
        cursors.push(searchParams.get('cursor'));
        return searchParams.has('cursor')
          ? pageOf([change(1, SETTINGS)])
          : pageOf([change(3, SETTINGS), change(2, SETTINGS)], 'next-1');
      },
    });
    await signIn(page, ADMIN, `/audit-log?entry=${idOf(1)}`);
    await expect(page.getByTestId('audit-details')).toContainText('phone 1');
    await expect(page.getByTestId('audit-row')).toHaveCount(3);

    await page.getByTestId('audit-refresh').click();

    await expect(page.getByTestId('audit-row')).toHaveCount(2);
    await expect(page.getByTestId('audit-more')).toBeEnabled();
    await expect(page.getByTestId('audit-details')).toHaveCount(0);
    await page.getByTestId('audit-more').click();
    await expect(marked(page)).toHaveCount(1);
    await expect(page.getByTestId('audit-details')).toHaveCount(0);
    await expect.poll(() => cursors).toEqual([null, 'next-1', null, 'next-1']);
  });
});
