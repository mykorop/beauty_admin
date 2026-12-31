import type { Page } from '@playwright/test';
import {
  apiError,
  type ApiMock,
  apiOk,
  holdAfterFirst,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, goBackTo, signIn, test } from './fixtures/app.fixture';
import { expectEveryAction, expectNotBegun } from './fixtures/appointment-offers';
import { choose } from './fixtures/select';

/**
 * One Запис open at a time in a list of Записи, and every answer about a Запис landing where it
 * belongs while the list moves on under it: another Запис opened, the open one closed, the filters
 * or the target changed, the day gathered again.
 *
 * A details read belongs to the opening that asked for it. An action's answer belongs to the list
 * it was taken in: its row takes it even when the row has been closed since, but it never fills
 * another Запис's details, never reopens a closed one and never reaches a new list. Nor does
 * the Запис read anew after a refusal. A page appended to a list, a poll that hands the same
 * gathered day back, or that day gathered again is still that list: the open Запис stays open with
 * its dialog while the list has it, and is read once more when the day has been gathered again. A
 * moved Запис goes to its place in the order of the list, and nothing else changes that order. A
 * gathered day keeps what a list of it has taken in: the next one cut from it by status has the
 * change too, until a gathering has read it.
 *
 * The Салон's tab carries the whole matrix. The Незалежний майстер's and the Майстер салону's each
 * prove their own wiring with one case. A Клієнт's history and the platform's list — a gathered day
 * or a narrowed window — each carry the cases their own reading adds: an older page, the Клієнт
 * changing, polls of a gathering, a failed or a new one.
 *
 * Every late answer is held by the mock and let go at a chosen moment. Where a spec has to show
 * that a late answer changed nothing, the page makes a request of its own after it and waits for
 * that one to be drawn — the Блокування dialog states the upcoming count, the Клієнт's history
 * draws an older page, the day is polled again: by then the late answer has had its chance.
 */

test.use({ timezoneId: 'America/Los_Angeles' });
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(NOW)));

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SALON_TAB = '/salons/s1/appointments';
const SALON_LIST = 'GET /admin/salons/s1/appointments';
const SALON_UPCOMING = 'GET /admin/salons/s1/appointments/upcoming-count';
const DETAILS_A1 = 'GET /admin/appointments/a1';
const DETAILS_A2 = 'GET /admin/appointments/a2';
const STATUS_A1 = 'PATCH /admin/appointments/a1';
const SLOTS_A1 = 'GET /admin/appointments/a1/available-slots';
const MOVE_A1 = 'PATCH /admin/appointments/a1/reschedule';

const DAY = '2026-09-25';
/** 09:20 in Chișinău: the visit of Maria is running, so it can be closed; the others are ahead. */
const NOW = `${DAY}T06:20:00Z`;
/** The clock the card showed — the one every action sends back. */
const SEEN = '2026-09-20T10:00:00.000Z';

const salon = {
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
  bufferMinutes: 0,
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
};

const independentMaster = {
  masterId: 'm1',
  name: 'Ana Rusu',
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
  phone: '+37360000009',
  email: 'ana@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
};

const rosterMaster = {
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
};

/** Maria at 09:00, Elena at 11:00 and Olga at 13:00 in Chișinău — «заброньовано» unless said. */
const CLIENTS = { a1: 'Maria Client', a2: 'Elena Client', a3: 'Olga Client' } as const;
const HOURS = { a1: '06', a2: '08', a3: '10' } as const;

const appointment = (id: keyof typeof CLIENTS, overrides: Record<string, unknown> = {}) => ({
  appointmentId: id,
  startTime: `${DAY}T${HOURS[id]}:00:00Z`,
  endTime: `${DAY}T${HOURS[id]}:45:00Z`,
  status: 'BOOKED',
  clientName: CLIENTS[id],
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  ...overrides,
});

const details = (id: keyof typeof CLIENTS, overrides: Record<string, unknown> = {}) => ({
  ...appointment(id),
  updatedAt: SEEN,
  timezone: 'Europe/Chisinau',
  clientId: `client-${id}`,
  clientPhone: '+37360000001',
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  ...overrides,
});

const listOf = (items: unknown[]): MockResponse => apiOk({ timezone: 'Europe/Chisinau', items });

const salonRoutes = (extra: MockRoutes = {}): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon),
  'GET /admin/salons/s1/masters': apiOk({ items: [rosterMaster] }),
  [SALON_LIST]: listOf([appointment('a1'), appointment('a2')]),
  [DETAILS_A1]: apiOk(details('a1')),
  [DETAILS_A2]: apiOk(details('a2')),
  [SALON_UPCOMING]: apiOk({ count: 2 }),
  ...extra,
});

const rows = (page: Page) => page.getByTestId('appointment-row');
const opened = (page: Page) => page.getByTestId('appointment-details');

async function expectOpen(page: Page, index: number | null): Promise<void> {
  const toggles = rows(page).getByTestId('appointment-row-toggle');
  const count = await toggles.count();
  for (let i = 0; i < count; i++) {
    await expect(toggles.nth(i)).toHaveAttribute('aria-expanded', String(i === index));
  }
  await expect(opened(page)).toHaveCount(index === null ? 0 : 1);
}

/** Asks to cancel the open Запис, with a reason, and confirms. */
async function cancelOpened(page: Page): Promise<void> {
  await page.getByTestId('appointment-action-CANCELLED').click();
  await page.getByTestId('reason-input').fill('Клієнт попросив');
  await page.getByTestId('reason-confirm').click();
}

/** The routes of the moves of `a1`: each time one free hour, and the Запис as the move leaves it. */
const movesOfA1 = (...moved: { startTime: string }[]): MockRoutes => {
  let moves = 0;
  return {
    [SLOTS_A1]: () =>
      apiOk({
        timezone: 'Europe/Chisinau',
        slotOptions: moved.slice(moves, moves + 1).map(({ startTime }) => ({
          date: DAY,
          localTime: '12:00',
          startAtUtc: startTime,
          utcOffset: '+03:00',
          status: 'available',
        })),
      }),
    [MOVE_A1]: () => apiOk(details('a1', moved[moves++])),
  };
};

/** Moves the open Запис to the one free hour, and waits until the dialog has closed. */
async function moveOpened(page: Page): Promise<void> {
  await page.getByTestId('appointment-action-reschedule').click();
  await page.getByTestId('reschedule-slot').click();
  await page.getByTestId('reschedule-confirm').click();
  await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
}

const clientsInOrder = (page: Page) => rows(page).getByTestId('appointment-row-client');

/**
 * The card's own round trip: the Блокування dialog asks for the upcoming count and states it. A
 * late answer let go before this has been drawn by the time it is.
 */
async function cardRoundTrip(page: Page): Promise<void> {
  await page.getByTestId('block-open').click();
  await expect(page.getByTestId('block-upcoming')).toContainText('2');
  await page.getByTestId('reason-cancel').click();
  await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
}

test.describe('Записи Салону', () => {
  const lateReads = [
    {
      title: 'details answered after another Запис was opened stay out of it',
      answer: apiOk(details('a1', { notes: 'Про Марію' })),
    },
    {
      title: 'a failure answered after another Запис was opened stays out of it',
      answer: apiError(404, 'NOT_FOUND'),
    },
  ];
  for (const { title, answer } of lateReads) {
    test(title, async ({ page, mockBackend }) => {
      const late = holdResponse(answer);
      const next = holdResponse(apiOk(details('a2')));
      await mockBackend(
        ADMIN,
        salonRoutes({ [DETAILS_A1]: late.respond, [DETAILS_A2]: next.respond }),
      );
      await signIn(page, ADMIN, SALON_TAB);

      await rows(page).nth(0).click();
      await late.requested;
      await rows(page).nth(1).click();
      await next.requested;

      // The next Запис is still being read when the last one's answer lands.
      await late.release();
      await cardRoundTrip(page);

      await expectOpen(page, 1);
      await expect(opened(page).getByTestId('appointment-details-loading')).toBeVisible();
      await expect(opened(page).getByTestId('appointment-details-failed')).toHaveCount(0);

      await next.release();
      await expect(opened(page).getByTestId('appointment-details-client')).toHaveText(
        'Elena Client',
      );
      await expect(opened(page).getByTestId('appointment-details-notes')).not.toContainText(
        'Марію',
      );
      await expectOpen(page, 1);
    });
  }

  test('a Запис closed before its details answer stays closed', async ({ page, mockBackend }) => {
    const lateFailure = holdResponse(apiError(404, 'NOT_FOUND'));
    await mockBackend(ADMIN, salonRoutes({ [DETAILS_A1]: lateFailure.respond }));
    await signIn(page, ADMIN, SALON_TAB);

    await rows(page).nth(0).click();
    await lateFailure.requested;
    await rows(page).nth(0).click();
    await expectOpen(page, null);

    await lateFailure.release();
    await cardRoundTrip(page);

    await expectOpen(page, null);
  });

  test('a failed read is its own opening’s: the next one loads afresh, and so does a retry', async ({
    page,
    mockBackend,
  }) => {
    const slowNext = holdResponse(apiOk(details('a2')));
    let reads = 0;
    await mockBackend(
      ADMIN,
      salonRoutes({
        [DETAILS_A1]: () =>
          reads++ === 0 ? apiError(500, 'INTERNAL_ERROR') : apiOk(details('a1')),
        [DETAILS_A2]: slowNext.respond,
      }),
    );
    await signIn(page, ADMIN, SALON_TAB);

    await rows(page).nth(0).click();
    await expect(opened(page).getByTestId('appointment-details-failed')).toBeVisible();

    await rows(page).nth(1).click();
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-loading')).toBeVisible();
    await expect(opened(page).getByTestId('appointment-details-failed')).toHaveCount(0);
    await slowNext.release();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await rows(page).nth(0).click();
    await expectOpen(page, 0);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Maria Client');
    await expect(opened(page).getByTestId('appointment-details-failed')).toHaveCount(0);
  });

  test('an action under a «заброньовано» filter redraws its row and its details, and the row stays', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf([appointment('a1'), appointment('a2')]);
        },
        [STATUS_A1]: apiOk(details('a1', { status: 'CANCELLED' })),
      }),
    );
    await signIn(page, ADMIN, `${SALON_TAB}?status=BOOKED`);

    await rows(page).nth(0).click();
    await cancelOpened(page);

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-actions-closed')).toBeVisible();
    // Absorbed, not re-read: under this filter a re-read would drop the row from under its card.
    await expect(rows(page)).toHaveCount(2);
    await expectOpen(page, 0);
    expect(asked.map((params) => params.get('status'))).toEqual(['BOOKED']);
  });

  test('a moved Запис stands where its new time belongs with its details open, out of the period too, and a cancelled one stays', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf([appointment('a1'), appointment('a2'), appointment('a3')]);
        },
        ...movesOfA1(
          { startTime: `${DAY}T09:00:00Z` },
          { startTime: '2099-01-01T09:00:00Z' },
          { startTime: '2020-01-01T09:00:00Z' },
        ),
        [STATUS_A1]: apiOk(
          details('a1', { startTime: '2020-01-01T09:00:00Z', status: 'CANCELLED' }),
        ),
        'PATCH /admin/appointments/a2': apiOk(details('a2', { status: 'CANCELLED' })),
      }),
    );
    await signIn(page, ADMIN, SALON_TAB);
    await rows(page).nth(0).click();

    for (const [place, order] of [
      [1, ['Elena Client', 'Maria Client', 'Olga Client']],
      [2, ['Elena Client', 'Olga Client', 'Maria Client']],
      [0, ['Maria Client', 'Elena Client', 'Olga Client']],
    ] as const) {
      await moveOpened(page);
      await expect(clientsInOrder(page)).toHaveText(order);
      await expectOpen(page, place);
      await expect(opened(page).getByTestId('appointment-details-client')).toHaveText(
        'Maria Client',
      );
    }

    await cancelOpened(page);
    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await rows(page).nth(1).click();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');
    await cancelOpened(page);
    await expect(rows(page).nth(1).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(clientsInOrder(page)).toHaveText(['Maria Client', 'Elena Client', 'Olga Client']);
    // Put there by the panel: the list was read once.
    expect(asked).toHaveLength(1);
  });

  test('an action answered after another Запис was opened redraws its own row, not the open details', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    const mock = await mockBackend(ADMIN, salonRoutes({ [STATUS_A1]: lateCancel.respond }));
    await signIn(page, ADMIN, SALON_TAB);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    // The confirmation's mask keeps a pointer off the list while the action is under way. The list
    // must not lean on that, so the other row is clicked through the page itself.
    await rows(page).nth(1).dispatchEvent('click');
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Заброньовано');
    await expect(opened(page).getByTestId('appointment-actions')).toBeVisible();
    await expect(rows(page).nth(1).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
    expect(mock.bodies[STATUS_A1]).toEqual([
      { status: 'CANCELLED', updatedAt: SEEN, reason: 'Клієнт попросив' },
    ]);
  });

  test('a Запис read anew after a refusal changes only its own row once another is open', async ({
    page,
    mockBackend,
  }) => {
    const reads = holdAfterFirst((_, call) =>
      apiOk(details('a1', call === 0 ? {} : { status: 'CANCELLED', clientName: 'Maria Rusu' })),
    );
    const mock = await mockBackend(
      ADMIN,
      salonRoutes({ [DETAILS_A1]: reads.respond, [STATUS_A1]: apiError(409, 'EDIT_CONFLICT') }),
    );
    await signIn(page, ADMIN, SALON_TAB);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await expect.poll(() => reads.held.length).toBe(1);
    // Past the confirmation's mask, as above.
    await rows(page).nth(1).dispatchEvent('click');
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await reads.held[0].release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(rows(page).nth(0).getByTestId('appointment-row-client')).toHaveText('Maria Rusu');
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');
    await expect(opened(page).getByTestId('appointment-actions')).toBeVisible();
    await expect(rows(page).nth(1).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
    expect(mock.bodies[STATUS_A1]).toHaveLength(1);
  });

  test('an action answered after its Запис was closed redraws the row without reopening it', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(ADMIN, salonRoutes({ [STATUS_A1]: lateCancel.respond }));
    await signIn(page, ADMIN, SALON_TAB);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    // Past the confirmation's mask, as above.
    await rows(page).nth(0).dispatchEvent('click');
    await expectOpen(page, null);

    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expectOpen(page, null);
  });

  test('an action answered after its Запис was reopened lands in its row and its details alike', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(ADMIN, salonRoutes({ [STATUS_A1]: lateCancel.respond }));
    await signIn(page, ADMIN, SALON_TAB);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    // Past the confirmation's mask, as above: closed, and opened again before the answer.
    await rows(page).nth(0).dispatchEvent('click');
    await rows(page).nth(0).dispatchEvent('click');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Заброньовано');

    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-actions-closed')).toBeVisible();
    await expectOpen(page, 0);
  });

  test('an action answered after the filters changed leaves the list read since as it was read', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      salonRoutes({
        [SALON_LIST]: (url) =>
          listOf(
            url.searchParams.has('status')
              ? [appointment('a1'), appointment('a2')]
              : [appointment('a1'), appointment('a2'), appointment('a3', { status: 'COMPLETED' })],
          ),
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, `${SALON_TAB}?status=BOOKED`);
    await expect(page).toHaveURL(/from=.*status=BOOKED/);
    const window = new URL(page.url()).searchParams;

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    // Back to the same window with no status filter: a list of its own.
    await goBackTo(page, `${SALON_TAB}?from=${window.get('from')}&to=${window.get('to')}`);
    await expect(rows(page)).toHaveCount(3);
    await expectOpen(page, null);

    await lateCancel.release();
    await cardRoundTrip(page);

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
    await expectOpen(page, null);
  });
});

test.describe('Записи Незалежного майстра', () => {
  test('an action answered after another Запис was opened redraws its own row only', async ({
    page,
    mockBackend,
  }) => {
    const own = { masterId: 'm1', masterName: 'Ana Rusu', salonId: null };
    const lateCancel = holdResponse(
      apiOk(details('a1', { ...own, salonName: null, status: 'CANCELLED' })),
    );
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(independentMaster),
      'GET /admin/masters/m1/appointments': listOf([
        appointment('a1', own),
        appointment('a2', own),
      ]),
      [DETAILS_A1]: apiOk(details('a1', { ...own, salonName: null })),
      [DETAILS_A2]: apiOk(details('a2', { ...own, salonName: null })),
      [STATUS_A1]: lateCancel.respond,
    });
    await signIn(page, ADMIN, '/independent-masters/m1/appointments');

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;
    // Past the confirmation's mask, as on the Салон's tab.
    await rows(page).nth(1).dispatchEvent('click');
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Заброньовано');
    await expect(opened(page).getByTestId('appointment-details-salon')).toHaveText(
      'Незалежний майстер',
    );
  });
});

test.describe('Записи Майстра салону', () => {
  test('an action under a «заброньовано» filter redraws his row and its details, and the row stays', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      salonRoutes({
        'GET /admin/salons/s1/masters/m2': apiOk(rosterMaster),
        [SALON_LIST]: (url) => {
          asked.push(url.searchParams);
          return listOf([appointment('a1'), appointment('a2')]);
        },
        [STATUS_A1]: apiOk(details('a1', { status: 'NO_SHOW' })),
      }),
    );
    await signIn(page, ADMIN, '/salons/s1/masters/m2/appointments?status=BOOKED');

    await rows(page).nth(0).click();
    await page.getByTestId('appointment-action-NO_SHOW').click();
    await page.getByTestId('reason-confirm').click();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Не з’явився');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Не з’явився');
    await expect(rows(page)).toHaveCount(2);
    expect(asked.map((params) => [params.get('status'), params.get('masterId')])).toEqual([
      ['BOOKED', 'm2'],
    ]);
  });
});

const CLIENT_TAB = '/clients/c1/appointments';
const CLIENT_FEED = 'GET /admin/clients/c1/appointments';

const clientProfile = (clientId: string, name: string) => ({
  clientId,
  name,
  firstName: name.split(' ')[0],
  lastName: name.split(' ')[1],
  email: `${clientId}@bookme.md`,
  phone: '+37360000001',
  avatarUrl: '',
  language: 'uk',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
});

/** A row of a list that spans venues: the venue and its clock travel on the row. */
const venueRow = (id: keyof typeof CLIENTS, overrides: Record<string, unknown> = {}) =>
  appointment(id, { venueName: 'Beauty Lab', timezone: 'Europe/Chisinau', ...overrides });

const feedOf = (items: unknown[], nextCursor: string | null = null): MockResponse =>
  apiOk({ items, nextCursor });

/**
 * One page further back the feed holds a3, a Незалежний майстер's Запис booked on a clock with no
 * summer time: 10:00Z is 14:00 in Tbilisi whatever the season, and 03:00 or 02:00 here.
 */
const OLDER = venueRow('a3', {
  venueName: 'Ana Rusu',
  salonId: null,
  masterName: 'Ana Rusu',
  timezone: 'Asia/Tbilisi',
});

const clientFeed = (url: URL): MockResponse =>
  url.searchParams.get('cursor') === 'next-1'
    ? feedOf([OLDER])
    : feedOf([venueRow('a1'), venueRow('a2')], 'next-1');

const clientRoutes = (extra: MockRoutes = {}): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/clients/c1': apiOk(clientProfile('c1', 'Maria Client')),
  [CLIENT_FEED]: clientFeed,
  [DETAILS_A1]: apiOk(details('a1')),
  [DETAILS_A2]: apiOk(details('a2')),
  ...extra,
});

/**
 * The feed's own round trip: its older page is asked for and drawn. A late answer let go before
 * this has been drawn by the time it is. Once per spec — the feed has one older page. Pressed
 * through the page itself, past a confirmation's mask if one is open.
 */
async function olderPage(page: Page): Promise<void> {
  await page.getByTestId('appointments-more').dispatchEvent('click');
  await expect(rows(page)).toHaveCount(3);
}

/** Picks a status in the feed's own filter. */
async function pickStatus(page: Page, label: string): Promise<void> {
  await choose(page.getByTestId('appointments-filter-status'), label);
}

test.describe('Записи Клієнта', () => {
  test('a Запис moved to another Незалежний майстер since the list was read names their venue and its clock once opened', async ({
    page,
    mockBackend,
  }) => {
    const row = venueRow('a1', { venueName: 'Ion Popa', salonId: null });
    const moved = { masterId: 'm1', masterName: 'Ana Rusu', salonId: null, salonName: null };
    await mockBackend(
      ADMIN,
      clientRoutes({
        [CLIENT_FEED]: feedOf([row]),
        [DETAILS_A1]: apiOk(
          details('a1', { ...moved, startTime: `${DAY}T10:00:00Z`, timezone: 'Asia/Tbilisi' }),
        ),
      }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);
    await expect(rows(page).getByTestId('appointment-row-venue')).toContainText('Ion Popa');

    await rows(page).click();

    await expect(rows(page).getByTestId('appointment-row-master')).toHaveText('Ana Rusu');
    await expect(rows(page).getByTestId('appointment-row-venue')).toContainText('Ana Rusu');
    await expect(rows(page).getByTestId('appointment-row-timezone')).toHaveText('Asia/Tbilisi');
    await expect(rows(page).getByTestId('appointment-row-when')).toContainText('14:00');
  });

  test('details answered after another Запис was opened stay out of it', async ({
    page,
    mockBackend,
  }) => {
    const late = holdResponse(apiOk(details('a1', { notes: 'Про Марію' })));
    const next = holdResponse(apiOk(details('a2')));
    await mockBackend(
      ADMIN,
      clientRoutes({ [DETAILS_A1]: late.respond, [DETAILS_A2]: next.respond }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);

    await rows(page).nth(0).click();
    await late.requested;
    await rows(page).nth(1).click();
    await next.requested;

    // The next Запис is still being read when the last one's answer lands.
    await late.release();
    await olderPage(page);

    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-loading')).toBeVisible();

    await next.release();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText(
      'Elena Client',
    );
    await expect(opened(page).getByTestId('appointment-details-notes')).not.toContainText(
      'Марію',
    );
    await expectOpen(page, 1);
  });

  test('an action answered after another Запис was opened redraws its own row, not the open details', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(ADMIN, clientRoutes({ [STATUS_A1]: lateCancel.respond }));
    await signIn(page, ADMIN, CLIENT_TAB);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;
    // Past the confirmation's mask, as on a Салон's tab.
    await rows(page).nth(1).dispatchEvent('click');
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Заброньовано');
    await expect(opened(page).getByTestId('appointment-actions')).toBeVisible();
  });

  test('a cancellation under a «заброньовано» filter redraws its row and its details, and the row stays', async ({
    page,
    mockBackend,
  }) => {
    const asked: (string | null)[] = [];
    await mockBackend(
      ADMIN,
      clientRoutes({
        [CLIENT_FEED]: (url) => {
          asked.push(url.searchParams.get('status'));
          return feedOf(
            url.searchParams.has('status')
              ? [venueRow('a1'), venueRow('a2')]
              : [venueRow('a1'), venueRow('a2'), venueRow('a3', { status: 'COMPLETED' })],
          );
        },
        [STATUS_A1]: apiOk(details('a1', { status: 'CANCELLED' })),
      }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);
    await expect(rows(page)).toHaveCount(3);
    await pickStatus(page, 'Заброньовано');
    await expect(rows(page)).toHaveCount(2);

    await rows(page).nth(0).click();
    await cancelOpened(page);

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-actions-closed')).toBeVisible();
    // Absorbed, not re-read: under this filter a re-read would drop the row from under its card.
    await expect(rows(page)).toHaveCount(2);
    await expectOpen(page, 0);
    expect(asked).toEqual([null, 'BOOKED']);
  });

  test('an action answered after the status filter changed leaves the list read since as it was read', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      clientRoutes({
        [CLIENT_FEED]: (url) =>
          url.searchParams.has('cursor')
            ? feedOf([OLDER])
            : feedOf(
                url.searchParams.has('status')
                  ? [venueRow('a1'), venueRow('a2')]
                  : [venueRow('a1'), venueRow('a2'), venueRow('a3', { status: 'COMPLETED' })],
                'next-1',
              ),
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);
    await expect(rows(page)).toHaveCount(3);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;
    // Closed past the confirmation's mask, so the filter can be reached as a pointer reaches it.
    await rows(page).nth(0).dispatchEvent('click');
    await expectOpen(page, null);

    await pickStatus(page, 'Заброньовано');
    await expect(rows(page)).toHaveCount(2);
    await expectOpen(page, null);

    await lateCancel.release();
    await olderPage(page);

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
    await expectOpen(page, null);
  });

  test('an older page drawn under an open Запис leaves it open, each row on its own clock', async ({
    page,
    mockBackend,
  }) => {
    const cursors: (string | null)[] = [];
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      clientRoutes({
        [CLIENT_FEED]: (url) => {
          cursors.push(url.searchParams.get('cursor'));
          return clientFeed(url);
        },
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);

    await rows(page).nth(0).click();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Maria Client');
    await cancelOpened(page);
    await lateCancel.requested;

    await olderPage(page);

    await expectOpen(page, 0);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Maria Client');
    expect(cursors).toEqual([null, 'next-1']);
    await expect(page.getByTestId('appointments-more')).toHaveCount(0);
    const older = rows(page).nth(2);
    await expect(older.getByTestId('appointment-row-venue')).toHaveText(
      'Ana Rusu Незалежний майстер',
    );
    await expect(older.getByTestId('appointment-row-timezone')).toHaveText('Asia/Tbilisi');
    await expect(older.getByTestId('appointment-row-when')).toContainText('14:00');

    // The page drawn since is the same list: the action taken before it still lands in both.
    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expectOpen(page, 0);
  });

  test('a moved Запис stands where its new time belongs, newest first, and an older page brings none a second time', async ({
    page,
    mockBackend,
  }) => {
    const by = (masterName: string) => ({ masterName });
    // Read newest first: by 17:00, 13:00 and 11:00 UTC, then one closed long ago.
    const a1 = { ...by('Ana Rusu'), startTime: `${DAY}T17:00:00Z` };
    const a3 = { ...by('Ion Popa'), startTime: `${DAY}T13:00:00Z` };
    const a2 = { ...by('Olga Lupu'), startTime: `${DAY}T11:00:00Z` };
    const closed = venueRow('a3', {
      ...by('Dan Moraru'),
      appointmentId: 'a4',
      status: 'COMPLETED',
    });
    const older = venueRow('a3', { ...by('Vera Balan'), appointmentId: 'a5', status: 'NO_SHOW' });
    const moved = { ...a1, startTime: `${DAY}T09:00:00Z` };
    const cancelled = { ...a2, status: 'CANCELLED' };
    await mockBackend(
      ADMIN,
      clientRoutes({
        // Filed anew by what was done to them, both come again behind the cursor.
        [CLIENT_FEED]: (url) =>
          url.searchParams.has('cursor')
            ? feedOf([venueRow('a1', moved), venueRow('a2', cancelled), older])
            : feedOf(
                [venueRow('a1', a1), venueRow('a3', a3), venueRow('a2', a2), closed],
                'next-1',
              ),
        [DETAILS_A1]: apiOk(details('a1', a1)),
        [DETAILS_A2]: apiOk(details('a2', a2)),
        ...movesOfA1(moved),
        'PATCH /admin/appointments/a2': apiOk(details('a2', cancelled)),
      }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);
    const masters = rows(page).getByTestId('appointment-row-master');

    await rows(page).nth(0).click();
    await moveOpened(page);
    // After the open ones that start later, and still above what is closed.
    await expect(masters).toHaveText(['Ion Popa', 'Olga Lupu', 'Ana Rusu', 'Dan Moraru']);
    await expectOpen(page, 2);

    await rows(page).nth(1).click();
    await expect(opened(page).getByTestId('appointment-details-master')).toHaveText('Olga Lupu');
    await cancelOpened(page);
    await expect(rows(page).nth(1).getByTestId('appointment-row-status')).toHaveText('Скасовано');

    await page.getByTestId('appointments-more').click();
    await expect(masters).toHaveText([
      'Ion Popa',
      'Olga Lupu',
      'Ana Rusu',
      'Dan Moraru',
      'Vera Balan',
    ]);
    await expectOpen(page, 1);
  });

  test('an action answered after the card moved to another Клієнт and back leaves the list read since as it was read', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      clientRoutes({
        'GET /admin/clients/c2': apiOk(clientProfile('c2', 'Olga Client')),
        'GET /admin/clients/c2/appointments': feedOf([venueRow('a3')]),
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, CLIENT_TAB);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    await goBackTo(page, '/clients/c2/appointments');
    await expect(page.getByTestId('card-title')).toHaveText('Olga Client');
    await expect(rows(page)).toHaveCount(1);
    await goBackTo(page, CLIENT_TAB);
    await expect(page.getByTestId('card-title')).toHaveText('Maria Client');
    await expect(rows(page)).toHaveCount(2);
    await expectOpen(page, null);

    await lateCancel.release();
    await olderPage(page);

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
    await expectOpen(page, null);
  });
});

const PLATFORM_LIST = 'GET /admin/appointments';
const DAY_STATE = 'GET /admin/appointments/day';
const DAY_VIEW = `/appointments?date=${DAY}`;

/** The page polls every two seconds while a gathering reads. */
const FOLLOW = { timeout: 10_000 };

const run = (runId: string, status: string, overrides: Record<string, unknown> = {}) => ({
  runId,
  status,
  startedAt: SEEN,
  finishedAt: status === 'running' ? null : SEEN,
  scannedItems: 1000,
  estimatedItems: 5000,
  errorCode: null,
  ...overrides,
});

/** What a gathering left: the day's Записи as the table was read by `runId`. */
const gathered = (runId: string, items: unknown[], builtAt = SEEN) => ({
  runId,
  date: DAY,
  builtAt,
  timeZone: 'Europe/Chisinau',
  scannedItems: 5000,
  items,
});

const dayState = (state: { run: unknown; result: unknown }): MockResponse => apiOk(state);

/** A gathering still reading, the day's previous list on screen beneath it. */
const reading = (polled: number) =>
  dayState({
    run: run('run-2', 'running', { scannedItems: polled * 100 }),
    result: gathered('run-1', [venueRow('a1'), venueRow('a2')]),
  });

/** The day gathered and nothing reading. */
const GATHERED_ONCE = dayState({
  run: run('run-1', 'succeeded'),
  result: gathered('run-1', [venueRow('a1'), venueRow('a2')]),
});

/** When the backend stored a change made after the gathering that `SEEN` dates. */
const LATER = '2026-09-20T10:05:00.000Z';

/** The day being gathered anew over its list `before`, until `finish` puts `items` in its place. */
const gatheredAgain = (items: unknown[], before = [venueRow('a1'), venueRow('a2')]) => {
  let finished = false;
  return {
    routes: {
      [DAY_STATE]: () =>
        dayState(
          finished
            ? {
                run: run('run-2', 'succeeded'),
                result: gathered('run-2', items, '2026-09-20T10:10:00.000Z'),
              }
            : { run: run('run-2', 'running'), result: gathered('run-1', before) },
        ),
    },
    finish: (): void => {
      finished = true;
    },
  };
};

const statusFilter = (page: Page) => page.getByTestId('appointments-filter-status');
const statusOf = (page: Page, index: number) =>
  rows(page).nth(index).getByTestId('appointment-row-status');

/**
 * What every view of the page loads besides its list: the pickers' own lists, left empty — these
 * specs open their views by address.
 */
const platformRoutes = (extra: MockRoutes = {}): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons': apiOk({ builtAt: SEEN, items: [] }),
  'GET /admin/masters': apiOk({ builtAt: SEEN, items: [] }),
  'GET /admin/clients': apiOk({ builtAt: SEEN, items: [] }),
  'GET /admin/salons/s1/masters': apiOk({ items: [rosterMaster] }),
  [DETAILS_A1]: apiOk(details('a1')),
  [DETAILS_A2]: apiOk(details('a2')),
  ...extra,
});

/** Waits for two more polls of the day to reach the backend — the page's own round trip. */
async function morePolls(polls: () => number): Promise<void> {
  const seen = polls();
  await expect.poll(polls, FOLLOW).toBeGreaterThanOrEqual(seen + 2);
}

test.describe('Записи платформи за день', () => {
  test('a Запис open while the day is gathered again stays open, and so does what an action changed in it', async ({
    page,
    mockBackend,
  }) => {
    let polls = 0;
    await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: () => reading(++polls),
        [STATUS_A1]: apiOk(details('a1', { status: 'CANCELLED' })),
      }),
    );
    await signIn(page, ADMIN, `${DAY_VIEW}&status=BOOKED`);
    await expect(rows(page)).toHaveCount(2);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');

    // Every poll answers with the same previous list: it is not a new one.
    await morePolls(() => polls);

    await expectOpen(page, 0);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-actions-closed')).toBeVisible();
  });

  test('a moved Запис stands where its new time belongs, and stays there while the day is gathered again', async ({
    page,
    mockBackend,
  }) => {
    let polls = 0;
    await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: () => reading(++polls),
        ...movesOfA1({ startTime: `${DAY}T09:00:00Z` }),
      }),
    );
    await signIn(page, ADMIN, DAY_VIEW);
    await expect(clientsInOrder(page)).toHaveText(['Maria Client', 'Elena Client']);

    await rows(page).nth(0).click();
    await moveOpened(page);
    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Maria Client']);

    await morePolls(() => polls);

    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Maria Client']);
    await expectOpen(page, 1);
  });

  test('a Запис given another status in the gathered day is found under it and no longer under the old one, with nothing asked', async ({
    page,
    mockBackend,
  }) => {
    let changed = {};
    const mock = await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: GATHERED_ONCE,
        [DETAILS_A1]: () => apiOk(details('a1', changed)),
        [STATUS_A1]: () => {
          changed = { status: 'NO_SHOW', updatedAt: LATER };
          return apiOk(details('a1', changed));
        },
      }),
    );
    await signIn(page, ADMIN, `${DAY_VIEW}&status=BOOKED`);
    await rows(page).nth(0).click();
    await page.getByTestId('appointment-action-NO_SHOW').click();
    await page.getByTestId('reason-confirm').click();
    await expect(statusOf(page, 0)).toHaveText('Не з’явився');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    // It stays under its open card for as long as this list is shown.
    await expect(clientsInOrder(page)).toHaveText(['Maria Client', 'Elena Client']);
    await expectOpen(page, 0);
    const asked = mock.authorizations.length;

    await choose(statusFilter(page), 'Не з’явився');
    await expect(clientsInOrder(page)).toHaveText(['Maria Client']);
    await expect(statusOf(page, 0)).toHaveText('Не з’явився');
    await expectOpen(page, null);

    await choose(statusFilter(page), 'Заброньовано');
    await expect(clientsInOrder(page)).toHaveText(['Elena Client']);

    await statusFilter(page).locator('.p-select-clear-icon').click();
    await expect(clientsInOrder(page)).toHaveText(['Maria Client', 'Elena Client']);
    await expect(statusOf(page, 0)).toHaveText('Не з’явився');

    await rows(page).nth(0).click();
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Не з’явився');
    await expect(statusOf(page, 0)).toHaveText('Не з’явився');
    // The details just opened are all that was asked for since the action.
    expect(mock.authorizations.length).toBe(asked + 1);
  });

  test('a Запис moved in the gathered day keeps its new time and place under another status, and after another day', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: (url) =>
          url.searchParams.get('date') === DAY
            ? GATHERED_ONCE
            : dayState({ run: null, result: null }),
        ...movesOfA1({ startTime: `${DAY}T09:00:00Z` }),
      }),
    );
    await signIn(page, ADMIN, DAY_VIEW);
    await rows(page).nth(0).click();
    await moveOpened(page);
    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Maria Client']);
    const when = rows(page).nth(1).getByTestId('appointment-row-when');
    const newTime = await when.innerText();

    await choose(statusFilter(page), 'Заброньовано');
    await expectOpen(page, null);
    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Maria Client']);
    await expect(when).toHaveText(newTime);

    await rows(page).nth(0).click();
    await expectOpen(page, 0);
    await goBackTo(page, '/appointments?date=2026-09-01');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    await goBackTo(page, DAY_VIEW);
    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Maria Client']);
    await expectOpen(page, null);
    await expect(when).toHaveText(newTime);
  });

  test('a change made while the day is gathered stays until a gathering that began after it', async ({
    page,
    mockBackend,
  }) => {
    // Both gatherings answer «заброньовано»: the first read the row before the change, the second
    // began to read after it.
    const items = [venueRow('a1'), venueRow('a2')];
    const states = {
      before: reading(1),
      during: dayState({
        run: run('run-3', 'running'),
        result: gathered('run-2', [...items, venueRow('a3')]),
      }),
      after: dayState({
        run: run('run-3', 'succeeded'),
        result: gathered('run-3', items, '2026-09-20T10:10:00.000Z'),
      }),
    };
    let state: keyof typeof states = 'before';
    let changed = {};
    const mock = await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: () => states[state],
        [DETAILS_A1]: () => apiOk(details('a1', changed)),
        [STATUS_A1]: () => {
          changed = { status: 'CANCELLED', updatedAt: LATER };
          return apiOk(details('a1', changed));
        },
      }),
    );
    await signIn(page, ADMIN, DAY_VIEW);
    await rows(page).nth(0).click();
    await cancelOpened(page);
    await expect(statusOf(page, 0)).toHaveText('Скасовано');

    state = 'during';
    await expect(rows(page)).toHaveCount(3, FOLLOW);
    await expect(statusOf(page, 0)).toHaveText('Скасовано');

    await expect.poll(() => mock.bodies[DETAILS_A1].length).toBe(2);
    // Folded, so that the next list says what was gathered: an open Запис would be read once more.
    await rows(page).nth(0).click();
    await expectOpen(page, null);
    state = 'after';
    await expect(rows(page)).toHaveCount(2, FOLLOW);
    await expect(statusOf(page, 0)).toHaveText('Заброньовано');
  });

  test('a failed gathering leaves the previous list on screen, and the Запис open in it', async ({
    page,
    mockBackend,
  }) => {
    let failed = false;
    await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: () =>
          failed
            ? dayState({
                run: run('run-2', 'failed', { errorCode: 'TIMED_OUT' }),
                result: gathered('run-1', [venueRow('a1'), venueRow('a2')]),
              })
            : reading(1),
      }),
    );
    await signIn(page, ADMIN, DAY_VIEW);

    await rows(page).nth(1).click();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    failed = true;

    await expect(page.getByTestId('appointments-day-failed')).toContainText('не встигло', FOLLOW);
    await expect(page.getByTestId('appointments-day-progress')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');
  });

  test('a Запис whose details are still being read when the day has been gathered again stays open and shows them', async ({
    page,
    mockBackend,
  }) => {
    const lateDetails = holdResponse(apiOk(details('a1')));
    const day = gatheredAgain([venueRow('a1'), venueRow('a2'), venueRow('a3')]);
    const mock = await mockBackend(
      ADMIN,
      platformRoutes({ ...day.routes, [DETAILS_A1]: lateDetails.respond }),
    );
    await signIn(page, ADMIN, DAY_VIEW);

    await rows(page).nth(0).click();
    await lateDetails.requested;
    await expect(opened(page).getByTestId('appointment-details-loading')).toBeVisible();

    day.finish();
    await expect(rows(page)).toHaveCount(3, FOLLOW);
    await expectOpen(page, 0);
    await expect(opened(page).getByTestId('appointment-details-loading')).toBeVisible();

    await lateDetails.release();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Maria Client');
    await expectOpen(page, 0);
    expect(mock.bodies[DETAILS_A1], 'read once').toHaveLength(1);
  });

  test('an action answered after the day was gathered again is drawn in it, and told', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(
      apiOk(details('a1', { status: 'CANCELLED', updatedAt: LATER })),
    );
    const day = gatheredAgain([venueRow('a1'), venueRow('a2'), venueRow('a3')]);
    const mock = await mockBackend(
      ADMIN,
      platformRoutes({ ...day.routes, [STATUS_A1]: lateCancel.respond }),
    );
    await signIn(page, ADMIN, DAY_VIEW);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    day.finish();
    await expect(rows(page)).toHaveCount(3, FOLLOW);
    await expect.poll(() => mock.bodies[DETAILS_A1].length).toBe(2);
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(statusOf(page, 0)).toHaveText('Заброньовано');

    await lateCancel.release();

    await expect(page.locator('.p-toast-message')).toHaveText(['Запис скасовано.']);
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(statusOf(page, 0)).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expectOpen(page, 0);
  });

  /** Before the others, at 08:00: only the new gathering has it. */
  const NEW_ROW = {
    ...venueRow('a2', { clientName: 'Ana Client' }),
    appointmentId: 'a0',
    startTime: `${DAY}T05:00:00Z`,
    endTime: `${DAY}T05:45:00Z`,
  };
  /** `a1` as the business has moved it meanwhile: behind the others, to 15:00. */
  const MOVED = {
    startTime: `${DAY}T12:00:00Z`,
    endTime: `${DAY}T12:45:00Z`,
    updatedAt: LATER,
  };
  const BEFORE = [venueRow('a1'), venueRow('a2'), venueRow('a3')];
  const IN_PLACE = ['Ana Client', 'Maria Client', 'Elena Client', 'Olga Client'];
  const BEHIND = ['Ana Client', 'Elena Client', 'Olga Client', 'Maria Client'];
  for (const { found, items, changed, order } of [
    {
      found: 'where it stood',
      items: [NEW_ROW, ...BEFORE],
      changed: { updatedAt: SEEN },
      order: IN_PLACE,
    },
    {
      found: 'moved in the new list',
      items: [NEW_ROW, venueRow('a2'), venueRow('a3'), venueRow('a1', MOVED)],
      changed: MOVED,
      order: BEHIND,
    },
    {
      found: 'moved since the new list was read',
      items: [NEW_ROW, ...BEFORE],
      changed: MOVED,
      order: BEHIND,
    },
  ]) {
    /** The day gathered again under the open `a1`, whose details say `changed` from then on. */
    const regather = () => {
      const day = gatheredAgain(items, BEFORE);
      let now = {};
      return {
        routes: { ...day.routes, [DETAILS_A1]: () => apiOk(details('a1', now)) },
        /** Settles once the new list and the Запис read again are drawn. */
        finish: async (page: Page, mock: ApiMock): Promise<void> => {
          now = { ...changed, notes: 'Прочитано знову' };
          day.finish();
          await expect(rows(page)).toHaveCount(4, FOLLOW);
          await expect(opened(page).getByTestId('appointment-details-notes')).toHaveText(
            'Прочитано знову',
          );
          await expect(clientsInOrder(page)).toHaveText(order);
          await expectOpen(page, order.indexOf('Maria Client'));
          expect(mock.bodies[DETAILS_A1], 'read once more').toHaveLength(2);
        },
      };
    };

    test(`the day gathered again keeps the dialog of a cancellation with the reason being typed: ${found}`, async ({
      page,
      mockBackend,
    }) => {
      const day = regather();
      const mock = await mockBackend(
        ADMIN,
        platformRoutes({
          ...day.routes,
          [STATUS_A1]: apiOk(details('a1', { ...changed, status: 'CANCELLED' })),
        }),
      );
      await signIn(page, ADMIN, DAY_VIEW);
      await rows(page).nth(0).click();
      await page.getByTestId('appointment-action-CANCELLED').click();
      const reason = page.getByTestId('reason-input');
      await expect(reason).toBeFocused();
      await page.keyboard.insertText('Клієнт');

      await day.finish(page, mock);

      await expect(reason).toBeFocused();
      await page.keyboard.insertText(' попросив');
      await expect(reason).toHaveValue('Клієнт попросив');
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(statusOf(page, order.indexOf('Maria Client'))).toHaveText('Скасовано');
      expect(mock.bodies[STATUS_A1]).toEqual([
        { status: 'CANCELLED', updatedAt: changed.updatedAt, reason: 'Клієнт попросив' },
      ]);
    });

    test(`the day gathered again keeps «Перенести» with its hour, its reason and the focus: ${found}`, async ({
      page,
      mockBackend,
    }) => {
      const day = regather();
      const hour = (localTime: string, utcHour: string) => ({
        date: DAY,
        localTime,
        startAtUtc: `${DAY}T${utcHour}:00:00Z`,
        utcOffset: '+03:00',
        status: 'available',
      });
      const mock = await mockBackend(
        ADMIN,
        platformRoutes({
          ...day.routes,
          [SLOTS_A1]: apiOk({
            timezone: 'Europe/Chisinau',
            slotOptions: [hour('09:00', '06'), hour('15:00', '12'), hour('17:00', '14')],
          }),
        }),
      );
      await signIn(page, ADMIN, DAY_VIEW);
      await rows(page).nth(0).click();
      await page.getByTestId('appointment-action-reschedule').click();
      await expect(page.getByTestId('reschedule-day')).toBeFocused();
      await page.getByTestId('reschedule-reason').fill('Сторони домовились');
      const picked = page.getByTestId('reschedule-slot').filter({ hasText: '17:00' });
      await picked.press('Enter');
      await expect(picked).toHaveAttribute('aria-pressed', 'true');

      await day.finish(page, mock);

      // The hours are read again only if the Запис has changed.
      const reads = changed.updatedAt === SEEN ? 1 : 2;
      await expect.poll(() => mock.bodies[SLOTS_A1].length).toBe(reads);
      await expect(picked).toBeEnabled();
      await expect(picked).toBeFocused();
      await expect(picked).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('reschedule-reason')).toHaveValue('Сторони домовились');
      await expect(page.getByTestId('reschedule-confirm')).toBeEnabled();

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('reschedule-dialog')).toHaveCount(0);
      await expect(page.getByTestId('appointment-action-reschedule')).toBeFocused();
      expect(mock.bodies[SLOTS_A1]).toHaveLength(reads);
    });
  }

  test('a Запис that somebody else has marked «завершено» loses its dialog once the day is gathered again, and its details stay', async ({
    page,
    mockBackend,
  }) => {
    const closed = { status: 'COMPLETED', updatedAt: LATER };
    const day = gatheredAgain([venueRow('a1', closed), venueRow('a2'), venueRow('a3')]);
    let now = {};
    await mockBackend(
      ADMIN,
      platformRoutes({ ...day.routes, [DETAILS_A1]: () => apiOk(details('a1', now)) }),
    );
    await signIn(page, ADMIN, DAY_VIEW);
    await rows(page).nth(0).click();
    await page.getByTestId('appointment-action-CANCELLED').click();
    await page.getByTestId('reason-input').fill('Клієнт попросив');

    now = closed;
    day.finish();

    await expect(rows(page)).toHaveCount(3, FOLLOW);
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Завершено');
    await expect(opened(page).getByTestId('appointment-actions-closed')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(statusOf(page, 0)).toHaveText('Завершено');
    await expectOpen(page, 0);
  });

  test('a Запис whose visit has begun meanwhile can be closed once the day is gathered again', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date(`${DAY}T05:50:00Z`));
    const day = gatheredAgain([venueRow('a1'), venueRow('a2'), venueRow('a3')]);
    await mockBackend(ADMIN, platformRoutes(day.routes));
    await signIn(page, ADMIN, DAY_VIEW);
    await rows(page).nth(0).click();
    await expectNotBegun(page);

    await page.clock.setFixedTime(new Date(NOW));
    day.finish();

    await expect(rows(page)).toHaveCount(3, FOLLOW);
    await expectEveryAction(page);
    await expectOpen(page, 0);
  });

  test('a Запис that the day gathered again has no more closes, with its dialog', async ({
    page,
    mockBackend,
  }) => {
    // Somebody else has cancelled it: the day still has it, «заброньовано» does not.
    const day = gatheredAgain([
      venueRow('a1', { status: 'CANCELLED' }),
      venueRow('a2'),
      venueRow('a3'),
    ]);
    await mockBackend(ADMIN, platformRoutes(day.routes));
    await signIn(page, ADMIN, `${DAY_VIEW}&status=BOOKED`);
    await rows(page).nth(0).click();
    await page.getByTestId('appointment-action-CANCELLED').click();
    await page.getByTestId('reason-input').fill('Клієнт попросив');

    day.finish();

    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Olga Client'], FOLLOW);
    await expectOpen(page, null);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('an action answered after the status filter changed leaves the list drawn since as it was drawn', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      platformRoutes({
        [DAY_STATE]: dayState({
          run: run('run-1', 'succeeded'),
          result: gathered('run-1', [venueRow('a1'), venueRow('a2', { status: 'COMPLETED' })]),
        }),
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, DAY_VIEW);
    await expect(rows(page)).toHaveCount(2);

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    // The same gathered day, cut by status in the browser: a list of its own.
    await goBackTo(page, `${DAY_VIEW}&status=BOOKED`);
    await expect(rows(page)).toHaveCount(1);
    await expectOpen(page, null);

    await lateCancel.release();
    // A round trip of the list's own: the Запис is opened again and read afresh.
    await rows(page).nth(0).click();
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Заброньовано');

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
  });
});

test.describe('Записи платформи для одного Салону, Майстра чи Клієнта', () => {
  test('a cancellation under a «заброньовано» filter redraws its row and its details, and the row stays', async ({
    page,
    mockBackend,
  }) => {
    const asked: URLSearchParams[] = [];
    await mockBackend(
      ADMIN,
      platformRoutes({
        [PLATFORM_LIST]: (url) => {
          asked.push(url.searchParams);
          return apiOk({ items: [venueRow('a1'), venueRow('a2')] });
        },
        [STATUS_A1]: apiOk(details('a1', { status: 'CANCELLED' })),
      }),
    );
    await signIn(page, ADMIN, '/appointments?salonId=s1&status=BOOKED');

    await rows(page).nth(0).click();
    await cancelOpened(page);

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    await expect(opened(page).getByTestId('appointment-actions-closed')).toBeVisible();
    // Absorbed, not re-read: under this filter a re-read would drop the row from under its card.
    await expect(rows(page)).toHaveCount(2);
    await expectOpen(page, 0);
    expect(asked.map((params) => [params.get('salonId'), params.get('status')])).toEqual([
      ['s1', 'BOOKED'],
    ]);
  });

  test('a moved Запис stands where its new time belongs, with its details open', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      platformRoutes({
        [PLATFORM_LIST]: apiOk({ items: [venueRow('a1'), venueRow('a2'), venueRow('a3')] }),
        ...movesOfA1({ startTime: `${DAY}T09:00:00Z` }),
      }),
    );
    await signIn(page, ADMIN, '/appointments?salonId=s1');

    await rows(page).nth(0).click();
    await moveOpened(page);

    await expect(clientsInOrder(page)).toHaveText(['Elena Client', 'Maria Client', 'Olga Client']);
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Maria Client');
  });

  test('an action answered after another Запис was opened redraws its own row, not the open details', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      platformRoutes({
        [PLATFORM_LIST]: apiOk({ items: [venueRow('a1'), venueRow('a2')] }),
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, '/appointments?salonId=s1');

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;
    // Past the confirmation's mask, as on a Салон's tab.
    await rows(page).nth(1).dispatchEvent('click');
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await lateCancel.release();

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText('Скасовано');
    await expectOpen(page, 1);
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Заброньовано');
    await expect(opened(page).getByTestId('appointment-actions')).toBeVisible();
  });

  test('an action answered after the list was narrowed to someone else leaves the list read since as it was read', async ({
    page,
    mockBackend,
  }) => {
    const lateCancel = holdResponse(apiOk(details('a1', { status: 'CANCELLED' })));
    await mockBackend(
      ADMIN,
      platformRoutes({
        [PLATFORM_LIST]: (url) =>
          apiOk({
            items: url.searchParams.has('clientId')
              ? [venueRow('a1'), venueRow('a2'), venueRow('a3')]
              : [venueRow('a1'), venueRow('a2')],
          }),
        [STATUS_A1]: lateCancel.respond,
      }),
    );
    await signIn(page, ADMIN, '/appointments?salonId=s1');
    await expect(page).toHaveURL(/from=/);
    const window = new URL(page.url()).searchParams;

    await rows(page).nth(0).click();
    await cancelOpened(page);
    await lateCancel.requested;

    await goBackTo(
      page,
      `/appointments?clientId=client-a1&from=${window.get('from')}&to=${window.get('to')}`,
    );
    await expect(rows(page)).toHaveCount(3);
    await expectOpen(page, null);

    await lateCancel.release();
    // A round trip of the list's own: another Запис is opened and read.
    await rows(page).nth(1).click();
    await expect(opened(page).getByTestId('appointment-details-client')).toHaveText('Elena Client');

    await expect(rows(page).nth(0).getByTestId('appointment-row-status')).toHaveText(
      'Заброньовано',
    );
  });
});
