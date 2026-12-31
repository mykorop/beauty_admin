import type { Page } from '@playwright/test';
import { apiOk, type MockResponse } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { choose } from './fixtures/select';

/**
 * A screen that prints its moments in Chișinău time says so in one line over its table. «Активність»
 * of a card is on that clock whatever the card's own is, and says so where the two differ.
 * The line of «Записи», whose rows are on their own clocks, is in `platform-appointments.spec.ts`.
 */

// Far from Chișinău on purpose: neither the line nor the moments are the browser's.
test.use({ timezoneId: 'America/Los_Angeles' });

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const NO_PROFILES = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });
const AT = '2026-09-21T10:00:00.000Z';

const REVIEWS = apiOk({
  items: [
    {
      reviewId: 'r1',
      appointmentId: 'appt-1',
      clientId: 'c1',
      clientName: 'Maria Rusu',
      salonId: 's1',
      masterId: 'm1',
      masterRating: 5,
      salonRating: 4,
      comment: 'Дякую',
      createdAt: AT,
      hiddenAt: null,
      hiddenReason: null,
    },
  ],
  nextCursor: null,
});

const AUDIT = apiOk({
  items: [
    {
      auditId: 'a1',
      adminId: 'e2e-user-sub',
      adminEmail: ADMIN.email,
      targetType: 'salon',
      targetId: 's1',
      salonId: 's1',
      action: 'salon.profile.update',
      createdAt: AT,
      changes: [],
      reason: null,
      affected: [],
    },
  ],
  nextCursor: null,
});

const ACTIVITY = apiOk({
  items: [
    {
      activityId: 'act-1',
      createdAt: AT,
      stage: 'dev',
      service: 'client-api',
      route: 'PATCH /client/appointments/{appointmentId}/cancel',
      pathParams: { appointmentId: 'appt-1' },
      actor: { id: 'c1', role: 'client', name: 'Maria Rusu' },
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
    },
  ],
  nextCursor: null,
});

const PROFILE = {
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
};

const salon = (timezone: string): MockResponse =>
  apiOk({ ...PROFILE, salonId: 's1', name: 'Beauty Lab', ownerName: 'Ana Rusu', timezone });
const master = (timezone: string): MockResponse =>
  apiOk({ ...PROFILE, masterId: 'm1', name: 'Ion Popa', salon: null, timezone });
const SALON_MASTER = apiOk({
  masterId: 'm1',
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
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
});
const CLIENT = apiOk({
  ...PROFILE,
  clientId: 'c1',
  name: 'Maria Rusu',
  firstName: 'Maria',
  lastName: 'Rusu',
  email: 'maria@bookme.md',
  phone: '+37360000001',
  avatarUrl: '',
  language: 'uk',
});

const note = (page: Page) => page.getByTestId('platform-clock-note');

for (const { screen, path, route, answer, moment } of [
  {
    screen: 'Журнал дій',
    path: '/audit-log',
    route: 'GET /admin/audit',
    answer: AUDIT,
    moment: 'audit-row',
  },
  {
    screen: 'Журнал активності',
    path: '/activity-log',
    route: 'GET /admin/activity',
    answer: ACTIVITY,
    moment: 'activity-time',
  },
  {
    screen: 'Відгуки',
    path: '/reviews?salonId=s1',
    route: 'GET /admin/reviews',
    answer: REVIEWS,
    moment: 'review-when',
  },
]) {
  test(`${screen} says that its dates and times are Chișinău’s`, async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': NO_PROFILES,
      'GET /admin/masters': NO_PROFILES,
      [route]: answer,
    });
    await signIn(page, ADMIN, path);

    // 10:00Z is 13:00 in Chișinău in September.
    await expect(page.getByTestId(moment)).toContainText('13:00');
    await expect(note(page)).toHaveText('Дати й час — за часом Кишинева.');
    const language = page.getByTestId('language-switcher');
    await choose(language, 'Русский');
    await expect(note(page)).toHaveText('Дата и время — по времени Кишинёва.');
    await choose(language, 'Română');
    await expect(note(page)).toHaveText('Data și ora sunt după ora Chișinăului.');
  });
}

for (const { card, path } of [
  { card: 'a Салон', path: '/salons/s1' },
  { card: 'a Незалежний майстер', path: '/independent-masters/m1' },
  { card: 'a Майстер салону', path: '/salons/s1/masters/m1' },
]) {
  for (const { timezone, says, lines } of [
    { timezone: 'America/New_York', says: 'says whose clock it is on', lines: 1 },
    { timezone: 'Europe/Chisinau', says: 'has nothing to say of the clock', lines: 0 },
  ]) {
    test(`«Активність» of ${card} in ${timezone} ${says}`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': salon(timezone),
        'GET /admin/masters/m1': master(timezone),
        'GET /admin/salons/s1/masters/m1': SALON_MASTER,
        'GET /admin/activity': ACTIVITY,
      });
      await signIn(page, ADMIN, `${path}/activity`);

      await expect(page.getByTestId('activity-time')).toContainText('13:00');
      await expect(note(page)).toHaveCount(lines);
    });
  }
}

test('«Активність» of a Клієнт has nothing to say of the clock: his card is on the same one', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/clients/c1': CLIENT,
    'GET /admin/activity': ACTIVITY,
  });
  await signIn(page, ADMIN, '/clients/c1/activity');

  await expect(page.getByTestId('activity-time')).toContainText('13:00');
  await expect(note(page)).toHaveCount(0);
});

test('the «Відгуки» of a card are on the venue’s clock, so nothing is said of Chișinău’s', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons/s1': salon('America/New_York'),
    'GET /admin/reviews': REVIEWS,
  });
  await signIn(page, ADMIN, '/salons/s1/reviews');

  // 10:00Z is 06:00 in New York in September.
  await expect(page.getByTestId('review-when')).toContainText('06:00');
  await expect(note(page)).toHaveCount(0);
});
