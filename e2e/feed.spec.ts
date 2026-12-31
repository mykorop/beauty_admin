import { apiError, apiOk, holdResponse, type MockResponse } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { MARIA_ROUTES } from './fixtures/client';
import { fillDay } from './fixtures/date-field';
import { scrollOf } from './fixtures/scroll';

/**
 * Every стрічка of the panel — «Історія» of a card, «Інвайти» of a Салон, the Журнал дій, the
 * Журнал активності, Відгуки and Записи of a Клієнт — is read the same way: a page, then «Ще» for
 * the next one. What is read stays read; a refused page is a toast and «Ще» again; a press while a
 * page is on its way asks for nothing more; new filters start the list over and a page of the old
 * list never lands in the new.
 *
 * «Ще» pressed from the keyboard hands the focus to the first row it brought: that is tried on every
 * list, for each has a button of its own. Any other case sits on the feed where it was once broken,
 * or where it is easiest to see.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const AUDIT = 'GET /admin/audit';
const INVITES = 'GET /admin/salons/s1/invites';
const REFUSED = apiError(500, 'INTERNAL_SERVER_ERROR');

const salon = (overrides: Record<string, unknown> = {}) => ({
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
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

const auditEntry = (overrides: Record<string, unknown> = {}) => ({
  auditId: 'a1',
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: 'salon',
  targetId: 's1',
  salonId: 's1',
  action: 'salon.profile.update',
  createdAt: '2026-09-21T10:00:00.000Z',
  changes: [{ field: 'phone', before: '+37360000001', after: '+37360000002' }],
  reason: 'Owner asked by phone',
  affected: [],
  ...overrides,
});

const invite = (overrides: Record<string, unknown> = {}) => ({
  inviteId: 'i1',
  email: 'new.master@bookme.md',
  specialization: 'nail_specialist',
  commissionPercent: 35,
  status: 'SENT',
  respondedAt: null,
  deliveryFailed: false,
  createdAt: '2026-09-01T10:00:00.000Z',
  expiresAt: '2026-09-08T10:00:00.000Z',
  ...overrides,
});

const activityEntry = (number: number) => ({
  activityId: `act-${number}`,
  createdAt: '2026-09-21T10:00:00.000Z',
  stage: 'dev',
  service: 'client-api',
  route: 'PATCH /client/appointments/{appointmentId}/cancel',
  pathParams: { appointmentId: 'appt-1' },
  actor: { id: 'client-sub-1', role: 'client', name: null },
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
  requestId: `req-${number}`,
  traceId: null,
  sentryEventId: null,
  effects: [],
});

const review = (number: number) => ({
  reviewId: `r${number}`,
  appointmentId: `appt-${number}`,
  clientId: 'c1',
  clientName: 'Maria Rusu',
  masterId: 'm1',
  salonId: 's1',
  masterRating: 4,
  salonRating: 5,
  comment: 'Rude and late',
  createdAt: '2026-09-21T10:00:00.000Z',
  hiddenAt: null,
  hiddenReason: null,
});

const appointment = (number: number) => ({
  appointmentId: `appt-${number}`,
  startTime: '2026-09-21T10:00:00.000Z',
  endTime: '2026-09-21T11:00:00.000Z',
  status: 'COMPLETED',
  clientId: 'c1',
  clientName: 'Maria Rusu',
  masterId: 'm1',
  masterName: 'Ion Popa',
  salonId: 's1',
  venueName: 'Beauty Lab',
  timezone: 'Europe/Chisinau',
  serviceNames: ['Tuns'],
  totalPrice: 250,
  currency: 'MDL',
  isManual: false,
});

const pageOf = (items: unknown[], nextCursor: string | null = null): MockResponse =>
  apiOk({ items, nextCursor });

test.describe('«Ще» after a refusal', () => {
  test('a Салон’s «Історія» keeps what it read and brings the next page on the next press', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    let olderReads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [AUDIT]: (url) => {
        const cursor = url.searchParams.get('cursor');
        cursors.push(cursor);
        if (cursor === null) {
          return pageOf([auditEntry()], 'next-1');
        }
        return olderReads++ === 0 ? REFUSED : pageOf([auditEntry({ auditId: 'a2' })]);
      },
    });
    await signIn(page, ADMIN, '/salons/s1/history');
    const entries = page.getByTestId('history-entry');
    await expect(entries).toHaveCount(1);

    await page.getByTestId('history-more').click();

    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(entries).toHaveCount(1);
    await expect(page.getByTestId('history-failed')).toHaveCount(0);

    await page.getByTestId('history-more').click();

    await expect(entries).toHaveCount(2);
    await expect(page.getByTestId('history-more')).toHaveCount(0);
    expect(cursors).toEqual([null, 'next-1', 'next-1']);
  });

  test('a Салон’s «Інвайти» keep what they read and bring the next page on the next press', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    let olderReads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [INVITES]: (url) => {
        const cursor = url.searchParams.get('cursor');
        cursors.push(cursor);
        if (cursor === null) {
          return pageOf([invite()], 'next-1');
        }
        return olderReads++ === 0
          ? REFUSED
          : pageOf([invite({ inviteId: 'i2', email: 'older@bookme.md' })]);
      },
    });
    await signIn(page, ADMIN, '/salons/s1/invites');
    const rows = page.getByTestId('invite-row');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('invites-more').click();

    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('invites-failed')).toHaveCount(0);

    await page.getByTestId('invites-more').click();

    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('older@bookme.md');
    await expect(page.getByTestId('invites-more')).toHaveCount(0);
    expect(cursors).toEqual([null, 'next-1', 'next-1']);
  });
});

test.describe('«Оновити»', () => {
  test('leaves the rows on screen until the new first page has come, and when it is refused', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    const refused = holdResponse(REFUSED);
    let firstReads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        const cursor = url.searchParams.get('cursor');
        cursors.push(cursor);
        if (cursor !== null) {
          return pageOf([auditEntry({ auditId: 'a2' })]);
        }
        return ++firstReads === 2 ? refused.respond() : pageOf([auditEntry()], 'next-1');
      },
    });
    await signIn(page, ADMIN, '/audit-log');
    const rows = page.getByTestId('audit-row');
    const details = page.getByTestId('audit-details');
    const more = page.getByTestId('audit-more');
    const refresh = page.getByTestId('audit-refresh').getByRole('button');
    await expect(rows).toHaveCount(1);
    await more.click();
    await expect(rows).toHaveCount(2);
    await rows.nth(1).getByTestId('audit-row-toggle').click();
    await expect(details).toHaveCount(1);

    await refresh.click();
    await refused.requested;
    await expect(refresh).toBeDisabled();
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('audit-loading')).toHaveCount(0);
    // Pressed through the busy look, as a second tap lands before the button has redrawn.
    await refresh.dispatchEvent('click');
    await refused.release();

    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(refresh).toBeEnabled();
    await expect(rows).toHaveCount(2);
    await expect(details).toHaveCount(1);
    await expect(more).toHaveCount(0);
    await expect(page.getByTestId('audit-failed')).toHaveCount(0);

    await refresh.click();

    await expect(rows).toHaveCount(1);
    await expect(details).toHaveCount(0);
    await more.click();
    await expect(rows).toHaveCount(2);
    await expect(details).toHaveCount(0);
    await expect.poll(() => cursors).toEqual([null, 'next-1', null, null, 'next-1']);
  });

  test('gives way to a filter changed while it reads', async ({ page, mockBackend }) => {
    const late = holdResponse(pageOf([auditEntry({ auditId: 'late', targetId: 's9' })], 'next-l'));
    let unfiltered = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        if (url.searchParams.has('cursor')) {
          return pageOf([auditEntry({ auditId: 'f2', targetId: 's3' })]);
        }
        if (url.searchParams.has('from')) {
          return pageOf([auditEntry({ auditId: 'f1', targetId: 's2' })], 'next-f');
        }
        return ++unfiltered === 1 ? pageOf([auditEntry()]) : late.respond();
      },
    });
    await signIn(page, ADMIN, '/audit-log');
    const rows = page.getByTestId('audit-row');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('audit-refresh').click();
    await late.requested;
    await fillDay(page.getByTestId('audit-filter-from'), '2026-09-01');
    await expect(rows).toHaveText([/s2/]);

    await late.release();
    // The new list read further: by the time its page is drawn, the late one has had its chance.
    await page.getByTestId('audit-more').click();

    await expect(rows).toHaveText([/s2/, /s3/]);
    await expect(page.getByTestId('audit-more')).toHaveCount(0);
  });
});

test.describe('«Ще» while a page is on its way', () => {
  test('a second press asks for nothing more, and the page lands once', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    const older = holdResponse(pageOf([auditEntry({ auditId: 'a2' })]));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [AUDIT]: (url) => {
        const cursor = url.searchParams.get('cursor');
        cursors.push(cursor);
        return cursor === null ? pageOf([auditEntry()], 'next-1') : older.respond();
      },
    });
    await signIn(page, ADMIN, '/salons/s1/history');
    await expect(page.getByTestId('history-entry')).toHaveCount(1);

    await page.getByTestId('history-more').click();
    await older.requested;
    // Pressed through the busy look, as a second tap lands before the button has redrawn.
    await page.getByTestId('history-more').dispatchEvent('click');
    await older.release();

    await expect(page.getByTestId('history-entry')).toHaveCount(2);
    await expect(page.getByTestId('history-more')).toHaveCount(0);
    expect(cursors).toEqual([null, 'next-1']);
  });
});

test.describe('the keyboard after «Ще»', () => {
  /** What each kind of list shows; the rest of a row is made from its number. */
  const LISTS = [
    {
      name: 'the Журнал дій',
      address: '/audit-log',
      read: AUDIT,
      item: (number: number) => auditEntry({ auditId: `a${number}` }),
      row: 'audit-row',
      more: 'audit-more',
    },
    {
      name: 'the Журнал активності',
      address: '/activity-log',
      read: 'GET /admin/activity',
      item: activityEntry,
      row: 'activity-row',
      more: 'activity-more',
    },
    {
      name: 'the «Історія» of a card',
      address: '/salons/s1/history',
      read: AUDIT,
      item: (number: number) => auditEntry({ auditId: `a${number}` }),
      row: 'history-entry',
      more: 'history-more',
    },
    {
      name: 'the «Відгуки» of a card',
      address: '/salons/s1/reviews',
      read: 'GET /admin/reviews',
      item: review,
      row: 'review-row',
      more: 'reviews-more',
    },
    {
      name: 'the «Записи» of a Клієнт',
      address: '/clients/c1/appointments',
      read: 'GET /admin/clients/c1/appointments',
      item: appointment,
      row: 'appointment-row',
      more: 'appointments-more',
    },
    {
      name: 'the «Інвайти» of a Салон',
      address: '/salons/s1/invites',
      read: INVITES,
      item: (number: number) => invite({ inviteId: `i${number}` }),
      row: 'invite-row',
      more: 'invites-more',
    },
  ];

  /** Whether the focus is on something in the row, or on something that comes after it. */
  const isFocusFurther = (row: Element): boolean =>
    Boolean(
      row.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_FOLLOWING,
    );

  for (const { name, address, read, item, row, more: button } of LISTS) {
    test(`goes on from the first row that came, on the last page too: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const thirty = (from: number) => Array.from({ length: 30 }, (_, index) => item(from + index));
      await mockBackend(ADMIN, {
        ...MARIA_ROUTES,
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        [read]: (url) => {
          const from = Number(url.searchParams.get('cursor') ?? 0);
          return pageOf(thirty(from), from < 60 ? String(from + 30) : null);
        },
      });
      await signIn(page, ADMIN, address);
      const rows = page.getByTestId(row);
      const more = page.getByTestId(button);

      for (const shown of [30, 60]) {
        await expect(rows).toHaveCount(shown);
        await more.focus();
        const place = await scrollOf(page);
        expect(place).toBeGreaterThan(0);
        await page.keyboard.press('Enter');

        const added = rows.nth(shown);
        await expect(added).toBeFocused();
        await expect(rows).toHaveCount(shown + 30);
        await expect(more).toHaveCount(shown === 30 ? 1 : 0);
        await expect(added).toBeInViewport();
        await expect(added).toHaveCSS('outline-style', 'solid');
        // The frame of a table cuts what is drawn around a row; the cards of «Історія» have none.
        await expect(added).toHaveCSS('outline-offset', row === 'history-entry' ? '3px' : '-3px');
        expect(await scrollOf(page)).toBe(place);

        // After the last row of some lists nothing is left on the page for Tab.
        if (shown === 30) {
          await page.keyboard.press('Tab');
          expect(await added.evaluate(isFocusFurther)).toBe(true);
        }
      }
    });
  }

  test('stays on the button when no rows came, and on the last row when the button went too', async ({
    page,
    mockBackend,
  }) => {
    const refused = holdResponse(REFUSED);
    const empty = holdResponse(pageOf([], 'next-2'));
    const emptyLast = holdResponse(pageOf([]));
    const left = [refused, empty, emptyLast];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) =>
        url.searchParams.has('cursor')
          ? left.shift()!.respond()
          : pageOf([auditEntry(), auditEntry({ auditId: 'a2' })], 'next-1'),
    });
    await signIn(page, ADMIN, '/audit-log');
    const more = page.getByTestId('audit-more');
    const spinner = more.locator('.p-button-loading-icon');
    await more.focus();

    for (const answer of [refused, empty]) {
      await page.keyboard.press('Enter');
      await expect(spinner).toBeVisible();
      await answer.release();
      await expect(spinner).toHaveCount(0);
      await expect(more).toBeFocused();
    }

    await page.keyboard.press('Enter');
    await emptyLast.release();
    await expect(more).toHaveCount(0);
    await expect(page.getByTestId('audit-row').nth(1)).toBeFocused();
  });

  test('stays where it has gone while the page was on its way', async ({ page, mockBackend }) => {
    const older = holdResponse(pageOf([auditEntry({ auditId: 'a2' })]));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) =>
        url.searchParams.has('cursor') ? older.respond() : pageOf([auditEntry()], 'next-1'),
    });
    await signIn(page, ADMIN, '/audit-log');
    await page.getByTestId('audit-more').focus();
    await page.keyboard.press('Enter');
    await older.requested;

    await page.keyboard.press('Shift+Tab');
    const target = page.getByTestId('audit-target').first();
    await expect(target).toBeFocused();
    await older.release();

    await expect(page.getByTestId('audit-row')).toHaveCount(2);
    await expect(page.getByTestId('audit-more')).toHaveCount(0);
    await expect(target).toBeFocused();
  });
});

test.describe('new filters', () => {
  test('a page of the Журнал дій asked under the old filters never lands under the new ones', async ({
    page,
    mockBackend,
  }) => {
    const late = holdResponse(pageOf([auditEntry({ auditId: 'late', targetId: 's9' })]));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        const filtered = url.searchParams.has('from');
        const cursor = url.searchParams.get('cursor');
        if (!filtered) {
          return cursor === null ? pageOf([auditEntry()], 'next-1') : late.respond();
        }
        return cursor === null
          ? pageOf([auditEntry({ auditId: 'f1', targetId: 's2' })], 'next-f')
          : pageOf([auditEntry({ auditId: 'f2', targetId: 's3' })]);
      },
    });
    await signIn(page, ADMIN, '/audit-log');
    const rows = page.getByTestId('audit-row');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('audit-more').click();
    await late.requested;
    await fillDay(page.getByTestId('audit-filter-from'), '2026-09-01');
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).toContainText('s2');

    await late.release();
    // The new list read further: by the time its page is drawn, the late one has had its chance.
    await page.getByTestId('audit-more').click();

    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('s2');
    await expect(rows.nth(1)).toContainText('s3');
    await expect(page.getByTestId('audit-table')).not.toContainText('s9');
    await expect(page.getByTestId('audit-more')).toHaveCount(0);
  });
});
