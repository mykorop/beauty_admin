import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
  NO_ANSWER,
} from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';

/**
 * The header of a card and the tab open under it tell the same story. What is done from the header is
 * read into the open «Історія»: a Блокування, its lifting, the масове скасування. The last of them is
 * read into the open «Записи» too, and an action over one Запис there into the number of future
 * Записи in the header.
 *
 * What each action sends and says is in its own suite: blocking, bulk-cancel, appointment-actions.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const BLOCKED = {
  status: 'blocked',
  blockedAt: '2026-09-22T08:00:00.000Z',
  blockedReason: 'Fraud reports',
};

/** Two days ahead: every Запис is still to come while a spec runs. */
const DAY = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

const PROFILE = {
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
  phone: '+37360000001',
  email: 'ana@bookme.md',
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
};

type Fields = Record<string, unknown>;

type Target = {
  kind: string;
  /** The address of the card, and the one of admin-api. */
  path: string;
  api: string;
  /** As the Журнал дій names it. */
  target: string;
  profile: (overrides?: Fields) => Fields;
  lifted: { action: string; words: string };
  laid: { action: string; words: string };
};
/** One with Записи of its own: whose they are. */
type Venue = Target & { place: Fields };

const SALON: Venue = {
  kind: 'Салон',
  path: '/salons/s1',
  api: '/admin/salons/s1',
  target: 'salon:s1',
  profile: (overrides = {}) => ({
    ...PROFILE,
    salonId: 's1',
    name: 'Beauty Lab',
    ownerName: 'Ana Rusu',
    ...overrides,
  }),
  place: { masterId: 'm2', masterName: 'Ion Popa', salonId: 's1' },
  lifted: { action: 'salon.unblock', words: 'Зняття Блокування Салону' },
  laid: { action: 'salon.block', words: 'Блокування Салону' },
};
const MASTER: Venue = {
  kind: 'Незалежний майстер',
  path: '/independent-masters/m1',
  api: '/admin/masters/m1',
  target: 'master:m1',
  profile: (overrides = {}) => ({
    ...PROFILE,
    masterId: 'm1',
    name: 'Ana Rusu',
    specialization: 'barber',
    salon: null,
    ...overrides,
  }),
  place: { masterId: 'm1', masterName: 'Ana Rusu', salonId: null },
  lifted: { action: 'master.unblock', words: 'Зняття Блокування Майстра' },
  laid: { action: 'master.block', words: 'Блокування Майстра' },
};
const CLIENT: Target = {
  kind: 'Клієнт',
  path: '/clients/c1',
  api: '/admin/clients/c1',
  target: 'client:c1',
  profile: (overrides = {}) => ({
    clientId: 'c1',
    name: 'Maria Rusu',
    firstName: 'Maria',
    lastName: 'Rusu',
    email: 'maria@bookme.md',
    phone: '+37360000001',
    avatarUrl: '',
    language: 'uk',
    status: 'active',
    deletedAt: null,
    blockedAt: null,
    blockedReason: null,
    createdAt: '2026-01-10T22:30:00.000Z',
    updatedAt: '2026-05-02T11:30:00.000Z',
    ...overrides,
  }),
  lifted: { action: 'client.unblock', words: 'Зняття Блокування Клієнта' },
  laid: { action: 'client.block', words: 'Блокування Клієнта' },
};

/**
 * One profile as admin-api keeps it, Заблокований to begin with, and its Журнал дій: what a write
 * changes, every later read answers.
 */
function kept({ api, target, profile, lifted, laid }: Target) {
  const [targetType, targetId] = target.split(':');
  const log = {
    entries: [] as unknown[],
    add(action: string, reason: string) {
      this.entries.unshift({
        auditId: `au${this.entries.length + 1}`,
        adminId: 'e2e-user-sub',
        adminEmail: ADMIN.email,
        targetType,
        targetId,
        salonId: null,
        action,
        createdAt: '2026-09-22T08:00:00.000Z',
        changes: [],
        reason,
        affected: [],
      });
    },
  };
  log.add(laid.action, 'The first one');
  const state = { now: profile(BLOCKED) };
  const written = (action: string, next: Fields) => (_url: URL, body: unknown) => {
    state.now = profile(next);
    log.add(action, (body as { reason: string }).reason);
    return apiOk(state.now);
  };
  const routes: MockRoutes = {
    'GET /admin/me': ME,
    [`GET ${api}`]: () => apiOk(state.now),
    'GET /admin/audit': (url) =>
      apiOk({
        items: url.searchParams.get('target') === target ? [...log.entries] : [],
        nextCursor: null,
      }),
    [`POST ${api}/unblock`]: written(lifted.action, {}),
    [`POST ${api}/block`]: written(laid.action, BLOCKED),
  };
  return { log, state, routes };
}

const IDS = ['a1', 'a2', 'a3'];

/** Its three Записи still ahead, kept likewise. */
function threeAhead({ api, place }: Venue) {
  const cancelled = new Set<string>();
  /** The windows «Записи» has asked for. */
  const asked: string[] = [];
  const row = (id: string) => ({
    appointmentId: id,
    startTime: `${DAY}T0${IDS.indexOf(id) + 6}:00:00Z`,
    endTime: `${DAY}T0${IDS.indexOf(id) + 6}:45:00Z`,
    status: cancelled.has(id) ? 'CANCELLED' : 'BOOKED',
    clientName: `Client ${id}`,
    serviceNames: ['Стрижка'],
    totalPrice: 350,
    currency: 'MDL',
    isManual: false,
    ...place,
  });
  const details = (id: string, overrides: Fields = {}) =>
    apiOk({
      ...row(id),
      updatedAt: '2026-09-20T10:00:00.000Z',
      timezone: 'Europe/Chisinau',
      clientId: 'c1',
      clientPhone: '+37360000001',
      salonName: null,
      venueStatus: 'blocked',
      services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
      totalDurationMinutes: 45,
      notes: null,
      ...overrides,
    });
  const routes: MockRoutes = {
    [`GET ${api}/appointments`]: (url) => {
      asked.push(url.search);
      return apiOk({ timezone: 'Europe/Chisinau', items: IDS.map(row) });
    },
    [`GET ${api}/appointments/upcoming-count`]: () => apiOk({ count: IDS.length - cancelled.size }),
    [`POST ${api}/appointments/cancel-upcoming`]: () => {
      const left = IDS.filter((id) => !cancelled.has(id));
      left.forEach((id) => cancelled.add(id));
      return apiOk({ cancelled: left.length, failed: 0, remaining: 0 });
    },
    ...Object.fromEntries(IDS.map((id) => [`GET /admin/appointments/${id}`, () => details(id)])),
    'PATCH /admin/appointments/a1': () => {
      cancelled.add('a1');
      return details('a1');
    },
  };
  return { cancelled, asked, details, routes };
}

const entries = (page: Page) => page.getByTestId('history-entry');
const rows = (page: Page) => page.getByTestId('appointment-row');
const states = (page: Page) => page.getByTestId('appointment-row-status');
const opened = (page: Page) => page.getByTestId('appointment-details');

/** Presses a button that asks for a reason, and confirms with one. */
async function act(page: Page, button: string, reason: string): Promise<void> {
  await page.getByTestId(button).click();
  await page.getByTestId('reason-input').fill(reason);
  await page.getByTestId('reason-confirm').click();
}

test.describe('відкрита «Історія»', () => {
  for (const target of [SALON, MASTER, CLIENT]) {
    test(`${target.kind}: shows a Блокування lifted and laid from the header, without being left`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...kept(target).routes,
        [`GET ${target.api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      });
      await signIn(page, ADMIN, `${target.path}/history`);
      await expect(entries(page)).toHaveText([/The first one/]);

      await act(page, 'block-open', 'Documents received');
      await expect(entries(page)).toHaveText([/Documents received/, /The first one/]);
      await expect(entries(page).first()).toContainText(target.lifted.words);
      await expect(page.getByTestId('card-status')).toHaveText('Активний');

      await act(page, 'block-open', 'Fraud again');
      await expect(entries(page)).toHaveText([
        /Fraud again/,
        /Documents received/,
        /The first one/,
      ]);
      await expect(entries(page).first()).toContainText(target.laid.words);
      // On opening, and once after each of the two.
      expect(mock.bodies['GET /admin/audit']).toHaveLength(3);
    });
  }

  test('shows the масове скасування run from the banner', async ({ page, mockBackend }) => {
    const { log, routes } = kept(SALON);
    const { routes: ahead } = threeAhead(SALON);
    const cancelUpcoming = `POST ${SALON.api}/appointments/cancel-upcoming`;
    await mockBackend(ADMIN, {
      ...routes,
      ...ahead,
      [cancelUpcoming]: () => {
        log.add('appointment.bulk-cancel', 'The salon is closed');
        return apiOk({ cancelled: 3, failed: 0, remaining: 0 });
      },
    });
    await signIn(page, ADMIN, `${SALON.path}/history`);
    await expect(entries(page)).toHaveCount(1);

    await act(page, 'upcoming-cancel-open', 'The salon is closed');

    await expect(entries(page)).toHaveText([/Масове скасування Записів/, /The first one/]);
  });

  test('is read again when the answer to a Блокування was lost, for it may be laid', async ({
    page,
    mockBackend,
  }) => {
    const { log, state, routes } = kept(SALON);
    state.now = SALON.profile();
    await mockBackend(ADMIN, {
      ...routes,
      [`GET ${SALON.api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      [`POST ${SALON.api}/block`]: () => {
        log.add('salon.block', 'Fraud again');
        return NO_ANSWER;
      },
    });
    await signIn(page, ADMIN, `${SALON.path}/history`);
    await expect(entries(page)).toHaveCount(1);

    await act(page, 'block-open', 'Fraud again');

    await expect(entries(page)).toHaveText([/Fraud again/, /The first one/]);
    // Whether to repeat it is for the administrator to decide, so the dialog has kept the reason.
    await expect(page.getByTestId('reason-input')).toHaveValue('Fraud again');
  });

  test('shows what somebody else did first, once the refused action has had the card read again', async ({
    page,
    mockBackend,
  }) => {
    const { log, state, routes } = kept(SALON);
    await mockBackend(ADMIN, {
      ...routes,
      [`GET ${SALON.api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      [`POST ${SALON.api}/unblock`]: () => {
        state.now = SALON.profile();
        log.add('salon.unblock', 'Lifted by a colleague');
        return apiError(409, 'PROFILE_NOT_BLOCKED');
      },
    });
    await signIn(page, ADMIN, `${SALON.path}/history`);
    await expect(entries(page)).toHaveCount(1);

    await act(page, 'block-open', 'Documents received');

    await expect(entries(page)).toHaveText([/Lifted by a colleague/, /The first one/]);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
  });

  test('shows a newer Блокування that stopped the lifting, behind the dialog that stays', async ({
    page,
    mockBackend,
  }) => {
    const { log, state, routes } = kept(SALON);
    const mock = await mockBackend(ADMIN, {
      ...routes,
      [`GET ${SALON.api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      [`POST ${SALON.api}/unblock`]: () => {
        state.now = SALON.profile({ ...BLOCKED, blockedAt: '2026-09-23T06:30:00.000Z' });
        log.add('salon.block', 'Laid by a colleague');
        return apiError(409, 'BLOCK_CHANGED');
      },
    });
    await signIn(page, ADMIN, `${SALON.path}/history`);
    await expect(entries(page)).toHaveCount(1);

    await act(page, 'block-open', 'Documents received');

    await expect(entries(page)).toHaveText([/Laid by a colleague/, /The first one/]);
    await expect(page.getByTestId('reason-input')).toHaveValue('Documents received');
    expect(mock.bodies['GET /admin/audit']).toHaveLength(2);
  });

  test('takes the list read after the action over one still on its way', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = kept(SALON);
    const now = routes['GET /admin/audit'] as (url: URL) => MockResponse;
    const early = holdResponse(apiOk({ items: [], nextCursor: null }));
    let reads = 0;
    await mockBackend(ADMIN, {
      ...routes,
      [`GET ${SALON.api}/appointments/upcoming-count`]: apiOk({ count: 2 }),
      'GET /admin/audit': (url) => (reads++ === 0 ? early.respond() : now(url)),
    });
    await signIn(page, ADMIN, `${SALON.path}/history`);
    await early.requested;

    await act(page, 'block-open', 'Documents received');
    await expect(entries(page)).toHaveCount(2);
    await early.release();

    // The card's own round trip: by the time its answer is drawn, the late one has had its chance.
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('block-upcoming')).toContainText('2');
    await expect(entries(page)).toHaveText([/Documents received/, /The first one/]);
  });
});

test.describe('відкриті «Записи»', () => {
  for (const venue of [SALON, MASTER]) {
    test(`${venue.kind}: are read again after the масове скасування from the banner`, async ({
      page,
      mockBackend,
    }) => {
      const { asked, routes } = threeAhead(venue);
      await mockBackend(ADMIN, {
        ...kept(venue).routes,
        ...routes,
        [`GET ${venue.api}/masters`]: apiOk({ items: [] }),
      });
      await signIn(page, ADMIN, `${venue.path}/appointments`);
      await expect(states(page)).toHaveText(['Заброньовано', 'Заброньовано', 'Заброньовано']);
      await rows(page).first().click();
      await expect(page.getByTestId('appointment-actions')).toBeVisible();

      await act(page, 'upcoming-cancel-open', 'The salon is closed');

      await expect(states(page)).toHaveText(['Скасовано', 'Скасовано', 'Скасовано']);
      await expect(page.getByTestId('appointment-actions')).toHaveCount(0);
      await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
      // Once more, and the same window.
      expect(asked).toHaveLength(2);
      expect(asked[1]).toBe(asked[0]);
    });
  }

  test('are read again also when the answer to the масове скасування was lost, and can be asked for once more', async ({
    page,
    mockBackend,
  }) => {
    const { cancelled, asked, routes } = threeAhead(MASTER);
    const list = routes[`GET ${MASTER.api}/appointments`] as (url: URL) => MockResponse;
    await mockBackend(ADMIN, {
      ...kept(MASTER).routes,
      ...routes,
      [`GET ${MASTER.api}/appointments`]: (url) => {
        const answer = list(url);
        return asked.length === 2 ? apiError(500, 'INTERNAL_SERVER_ERROR') : answer;
      },
      // API Gateway gives up on a run that goes on.
      [`POST ${MASTER.api}/appointments/cancel-upcoming`]: () => {
        cancelled.add('a1').add('a2');
        return { status: 504, body: { message: 'Endpoint request timed out' } };
      },
    });
    await signIn(page, ADMIN, `${MASTER.path}/appointments`);
    await expect(rows(page)).toHaveCount(3);

    await act(page, 'upcoming-cancel-open', 'The salon is closed');
    await expect(page.getByTestId('card-upcoming-count')).toContainText('1');
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

    await page.getByTestId('appointments-failed-retry').click();
    await expect(states(page)).toHaveText(['Скасовано', 'Скасовано', 'Заброньовано']);
  });

  test('stay as they are, with the Запис open in them, when a Блокування is lifted', async ({
    page,
    mockBackend,
  }) => {
    const { asked, routes } = threeAhead(MASTER);
    await mockBackend(ADMIN, { ...kept(MASTER).routes, ...routes });
    await signIn(page, ADMIN, `${MASTER.path}/appointments`);
    await rows(page).first().click();
    await expect(page.getByTestId('appointment-actions')).toBeVisible();

    await act(page, 'block-open', 'Documents received');
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

    await expect(opened(page)).toHaveCount(1);
    await expect(page.getByTestId('appointment-actions')).toBeVisible();
    // The card's own round trip: a list asked for with the lifting would have been here before it.
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('block-upcoming')).toContainText('3');
    expect(asked).toHaveLength(1);
  });
});

test.describe('число майбутніх Записів у шапці', () => {
  test('follows a Запис cancelled on «Записи», and that one stays open', async ({
    page,
    mockBackend,
  }) => {
    const { asked, routes } = threeAhead(MASTER);
    await mockBackend(ADMIN, { ...kept(MASTER).routes, ...routes });
    await signIn(page, ADMIN, `${MASTER.path}/appointments`);
    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 3.');
    await rows(page).first().click();

    await act(page, 'appointment-action-CANCELLED', 'The client has asked');

    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 2.');
    await expect(states(page)).toHaveText(['Скасовано', 'Заброньовано', 'Заброньовано']);
    await expect(opened(page).getByTestId('appointment-details-status')).toHaveText('Скасовано');
    expect(asked, 'the tab does not read its own list again').toHaveLength(1);
  });

  test('follows it also when «Записи» are left before the answer', async ({
    page,
    mockBackend,
  }) => {
    const { cancelled, details, routes } = threeAhead(MASTER);
    const late = holdResponse(details('a1', { status: 'CANCELLED' }));
    await mockBackend(ADMIN, {
      ...kept(MASTER).routes,
      ...routes,
      'PATCH /admin/appointments/a1': late.respond,
    });
    await signIn(page, ADMIN, `${MASTER.path}/appointments`);
    await rows(page).first().click();
    await act(page, 'appointment-action-CANCELLED', 'The client has asked');
    await late.requested;

    // Past the confirmation's mask.
    await page.getByTestId('card-tab').filter({ hasText: 'Профіль' }).dispatchEvent('click');
    await expect(page.getByTestId('field-name')).toBeVisible();
    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 3.');
    cancelled.add('a1');
    await late.release();

    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 2.');
  });

  test('is read again after a refusal that finds the Запис changed', async ({
    page,
    mockBackend,
  }) => {
    const { cancelled, routes } = threeAhead(MASTER);
    await mockBackend(ADMIN, {
      ...kept(MASTER).routes,
      ...routes,
      'PATCH /admin/appointments/a1': () => {
        cancelled.add('a1');
        return apiError(409, 'APPOINTMENT_ALREADY_CANCELLED');
      },
    });
    await signIn(page, ADMIN, `${MASTER.path}/appointments`);
    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 3.');
    await rows(page).first().click();

    await act(page, 'appointment-action-CANCELLED', 'The client has asked');

    await expect(page.getByTestId('card-upcoming-count')).toContainText('Майбутніх Записів: 2.');
    await expect(states(page).first()).toHaveText('Скасовано');
  });

  test('is not read for a card that has stated none', async ({ page, mockBackend }) => {
    const { state, routes: profile } = kept(MASTER);
    state.now = MASTER.profile();
    const { routes } = threeAhead(MASTER);
    const mock = await mockBackend(ADMIN, { ...profile, ...routes });
    await signIn(page, ADMIN, `${MASTER.path}/appointments`);
    await rows(page).first().click();

    await act(page, 'appointment-action-CANCELLED', 'The client has asked');
    await expect(states(page).first()).toHaveText('Скасовано');
    // Sent after the answer was drawn: a count asked for with that would have come before it.
    await rows(page).nth(1).click();
    await expect(page.getByTestId('appointment-actions')).toBeVisible();

    expect(mock.bodies[`GET ${MASTER.api}/appointments/upcoming-count`]).toBeUndefined();
  });
});
