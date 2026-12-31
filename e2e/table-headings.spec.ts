import type { Locator, Page } from '@playwright/test';
import { apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, EMPTY_STATS, expect, LANGUAGES, signIn, test } from './fixtures/app.fixture';
import { detailedStatsResult } from './fixtures/detailed-stats';
import { openSelect, optionsOf } from './fixtures/select';

/**
 * The column headings of a table longer than the window stay under the panel's header, from the
 * width at which the tables fit their frames. Narrower frames scroll sideways instead:
 * table-scroll-cue.spec.ts.
 */

const DATE = '2026-12-23T22:30:00.000Z';
const PERSON = 'Олександра Константинопольська';
const SALON = 'Atelier de frumusețe — îngrijire și înfrumusețare';
const SERVICE = 'Відновлення та професійний догляд за волоссям';
const EMAIL = 'alexandra.konstantinopolska.frumusete@atelier-de-frumusete.example';

const many = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index));

/** A Салон, a Незалежний майстер or a Клієнт: each list and card reads the id of its own. */
const profile = (index: number) => ({
  salonId: `s${index}`,
  masterId: `m${index}`,
  clientId: `c${index}`,
  name: index % 2 ? SALON : PERSON,
  ownerName: PERSON,
  firstName: 'Олександра',
  lastName: 'Константинопольська',
  city: 'Chișinău',
  cityCode: '0100000',
  specialization: 'barber',
  email: EMAIL,
  phone: '+37360000001',
  rating: 4.8,
  reviewCount: 12,
  language: 'ro',
  timezone: 'Europe/Chisinau',
  status: index % 3 ? 'active' : 'blocked',
  salon: null,
  shortLinks: { random: null, handle: null },
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  createdAt: DATE,
  updatedAt: DATE,
});
const master = (index: number) => ({
  masterId: `m${index}`,
  masterName: PERSON,
  email: EMAIL,
  masterAvatar: '',
  isOwner: index === 0,
  specialization: 'barber',
  status: index % 2 ? 'ACTIVE' : 'INACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 1234,
  joinedAt: DATE,
  updatedAt: DATE,
});
const invite = (index: number) => ({
  inviteId: `i${index}`,
  email: EMAIL,
  specialization: 'barber',
  commissionPercent: 35,
  status: index % 2 ? 'SENT' : 'DECLINED',
  respondedAt: index % 2 ? null : DATE,
  deliveryFailed: true,
  createdAt: DATE,
  expiresAt: DATE,
});
const services = apiOk({
  items: many(30, (index) => ({
    serviceId: `v${index}`,
    name: SERVICE,
    description: '',
    category: 'haircut',
    durationMinutes: 1440,
    price: 12500.5,
    currency: 'MDL',
    priceUnit: 'PER_HOUR',
    isActive: index % 2 === 0,
    hiddenFromClients: true,
    masterCopyCount: 3,
    catalog: { price: 12000, durationMinutes: 1380, isActive: true, hiddenFromClients: true },
    createdAt: DATE,
    updatedAt: DATE,
  })),
});
const appointment = (index: number) => ({
  appointmentId: `a${index}`,
  startTime: DATE,
  endTime: '2026-12-23T23:30:00.000Z',
  status: 'BOOKED',
  clientId: 'c1',
  clientName: PERSON,
  masterId: 'm1',
  masterName: PERSON,
  salonId: 's1',
  venueName: SALON,
  timezone: 'Europe/Chisinau',
  serviceNames: [SERVICE],
  totalPrice: 12500.5,
  currency: 'MDL',
  isManual: true,
});
const appointments = apiOk({
  items: many(30, appointment),
  timezone: 'Europe/Chisinau',
  nextCursor: null,
});
const reviews = apiOk({
  items: many(30, (index) => ({
    reviewId: `r${index}`,
    appointmentId: 'a1',
    clientId: 'c1',
    clientName: PERSON,
    salonId: 's1',
    salonName: SALON,
    masterId: 'm1',
    masterName: PERSON,
    masterRating: 2,
    salonRating: 3,
    comment: SERVICE,
    createdAt: DATE,
    hiddenAt: index % 2 ? DATE : null,
    hiddenReason: index % 2 ? SERVICE : null,
  })),
  nextCursor: null,
});
const week = many(7, (dayOfWeek) => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start: '09:00', end: '18:00' }],
}));
const profiles = apiOk({ builtAt: DATE, items: many(100, profile) });

const routes: MockRoutes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut'],
    specializations: ['barber'],
    serviceCurrencies: ['MDL'],
  }),
  'GET /admin/salons': profiles,
  'GET /admin/masters': profiles,
  'GET /admin/clients': profiles,
  'GET /admin/salons/s1': apiOk(profile(1)),
  'GET /admin/clients/c1': apiOk(profile(1)),
  'GET /admin/salons/s1/masters': apiOk({ items: many(30, master) }),
  'GET /admin/salons/s1/masters/m1': apiOk(master(1)),
  'GET /admin/appointments': appointments,
  'GET /admin/salons/s1/appointments': appointments,
  'GET /admin/clients/c1/appointments': appointments,
  'GET /admin/appointments/a14': apiOk({
    ...appointment(14),
    updatedAt: DATE,
    clientPhone: '+37360000001',
    salonName: SALON,
    venueStatus: 'active',
    services: [{ serviceId: 'v1', name: SERVICE, durationMinutes: 60, price: 12500.5 }],
    totalDurationMinutes: 60,
    notes: SERVICE,
  }),
  'GET /admin/reviews': reviews,
  'GET /admin/clients/c1/reviews': reviews,
  'GET /admin/audit': apiOk({
    items: many(40, (index) => ({
      auditId: `u${index}`,
      adminId: 'e2e-user-sub',
      adminEmail: EMAIL,
      targetType: 'salon',
      targetId: 's1',
      salonId: 's1',
      action: 'salon.profile.update',
      createdAt: DATE,
      reason: null,
      affected: [],
      changes: [{ field: 'phone', before: '+37360000001', after: '+37360000002' }],
    })),
    nextCursor: null,
  }),
  'GET /admin/activity': apiOk({
    items: many(40, (index) => ({
      activityId: `t${index}`,
      createdAt: DATE,
      stage: 'dev',
      service: 'client-api',
      route: 'PATCH /client/appointments/{appointmentId}/cancel',
      pathParams: { appointmentId: 'a1' },
      actor: { id: 'c1', role: 'client', name: PERSON },
      claimedActorId: null,
      salonId: 's1',
      masterId: null,
      place: { type: 'salon', id: 's1', name: SALON },
      outcome: 'rejected',
      status: 409,
      error: { code: 'SLOT_UNAVAILABLE', message: 'Taken' },
      durationMs: 12345,
      requestBody: null,
      requestBodyTruncated: false,
      client: null,
      requestId: 'req-1',
      traceId: null,
      sentryEventId: null,
    })),
    nextCursor: null,
  }),
  'GET /admin/salons/s1/services': services,
  'GET /admin/salons/s1/masters/m1/services': services,
  'GET /admin/salons/s1/invites': apiOk({
    items: many(30, invite),
    nextCursor: null,
  }),
  'GET /admin/salons/s1/hours': apiOk({ days: week }),
  'GET /admin/salons/s1/masters/m1/schedule': apiOk({
    weeklyHours: week,
    todayDate: '2026-12-23',
    timezone: 'Europe/Chisinau',
    schedulePattern: null,
    timeOff: many(30, (index) => ({
      groupId: `g${index}`,
      type: 'CUSTOM_HOURS',
      fromDate: '2026-12-24',
      toDate: '2026-12-26',
      slots: [{ start: '12:00', end: '15:00' }],
      reason: SALON,
    })),
    appointments: [],
  }),
  'GET /admin/stats/basic': EMPTY_STATS,
  'GET /admin/stats/detailed': apiOk({
    run: null,
    result: detailedStatsResult({
      attention: {
        window: { from: '2026-08-25', to: '2026-09-23' },
        items: many(30, (index) => ({
          kind: 'salonMaster',
          id: `m${index}`,
          salonId: 's1',
          salonName: SALON,
          name: PERSON,
          city: 'Chișinău',
          createdAt: DATE,
          lastAppointmentAt: DATE,
          flags: ['noRecentAppointments', 'incompleteProfile', 'noServices'],
          gaps: ['description', 'photos'],
        })),
      },
    }),
  }),
};

type Table = {
  what: string;
  path: string;
  row: string;
  /** The narrowest window whose headings stay. */
  from: number;
};
const TABLES: Table[] = [
  { what: 'Салони', path: '/salons?size=100', row: 'salon-row', from: 1360 },
  {
    what: 'Незалежні майстри',
    path: '/independent-masters?size=100',
    row: 'master-row',
    from: 1360,
  },
  { what: 'Клієнти', path: '/clients?size=100', row: 'client-row', from: 1360 },
  { what: 'the Каталог послуг', path: '/salons/s1/services', row: 'service-row', from: 1360 },
  { what: 'the Ростер', path: '/salons/s1/roster', row: 'roster-row', from: 1360 },
  { what: 'Інвайти', path: '/salons/s1/invites', row: 'invite-row', from: 1360 },
  {
    what: 'the services of a Майстер салону',
    path: '/salons/s1/masters/m1/services',
    row: 'copy-row',
    from: 1360,
  },
  {
    what: 'Відсутності',
    path: '/salons/s1/masters/m1/schedule',
    row: 'time-off-row',
    from: 1360,
  },
  { what: '«Потребують уваги»', path: '/dashboard', row: 'attention-row', from: 1360 },
  { what: 'Записи', path: '/appointments?salonId=s1', row: 'appointment-row', from: 1360 },
  {
    what: 'the Записи of a Салон',
    path: '/salons/s1/appointments',
    row: 'appointment-row',
    from: 1360,
  },
  {
    what: 'the Записи of a Клієнт',
    path: '/clients/c1/appointments',
    row: 'appointment-row',
    from: 1360,
  },
  { what: 'Журнал дій', path: '/audit-log', row: 'audit-row', from: 1360 },
  { what: 'Журнал активності', path: '/activity-log', row: 'activity-row', from: 1360 },
  { what: 'Відгуки', path: '/reviews?salonId=s1', row: 'review-row', from: 1408 },
  { what: 'the Відгуки of a Клієнт', path: '/clients/c1/reviews', row: 'review-row', from: 1408 },
];

const tableOf = (page: Page, { row }: Pick<Table, 'row'>): Locator =>
  page.getByRole('table').filter({ has: page.getByTestId(row) });

/** Scrolls until this row lies under the headings. */
const scrollPast = (row: Locator) =>
  row.evaluate((node) => {
    const main = node.closest('main')!;
    main.scrollTop += node.getBoundingClientRect().top - main.getBoundingClientRect().top;
  });

/** How far below the panel's header the headings stand, and whether anything lies over them. */
const headingsOf = (table: Locator) =>
  table.evaluate((node: HTMLTableElement) => {
    const { left, top, width, height } = node.tHead!.getBoundingClientRect();
    // Closer together than any button is wide.
    const points = Array.from({ length: Math.floor(width / 20) }, (_, index) =>
      document.elementFromPoint(left + 10 + index * 20, top + height / 2),
    );
    return {
      // `|| 0` for a negative zero.
      belowHeader: Math.round(top - node.closest('main')!.getBoundingClientRect().top) || 0,
      covered: points.some((found) => !node.tHead!.contains(found)),
    };
  });

/** Scrolls this row under the headings, until the page has settled and they stand over it. */
const expectHeadingsOver = (table: Locator, row: Locator, what?: string) =>
  expect(async () => {
    await scrollPast(row);
    expect(await headingsOf(table), what).toEqual({ belowHeader: 0, covered: false });
  }).toPass({ timeout: 30_000 });

/** Whether the frame cuts the table or what its last cells hold, or the window the page. */
const cut = (table: Locator) =>
  table.evaluate((node: HTMLTableElement) => {
    const main = node.closest('main')!;
    const { right } = node.getBoundingClientRect();
    const lastCells = [...node.rows].map((row) => [...row.cells].at(-1)!);
    return {
      byFrame:
        right > node.parentElement!.getBoundingClientRect().right + 1 ||
        lastCells.some((cell) => cell.scrollWidth > cell.clientWidth),
      byWindow: main.scrollWidth > main.clientWidth,
    };
  });

test.use({ timezoneId: 'Europe/Chisinau', viewport: { width: 1440, height: 900 } });

for (const { what, path, row } of TABLES) {
  test(`the headings of ${what} stay under the header while the rows scroll`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes);
    await signIn(page, ADMIN, path);
    await expectHeadingsOver(tableOf(page, { row }), page.getByTestId(row).nth(14));
  });
}

for (const { code } of LANGUAGES) {
  test(`long names and emails fit in the narrowest window whose headings stay, ${code}`, async ({
    page,
    mockBackend,
  }) => {
    await page.addInitScript(
      (language) => localStorage.setItem('bookme.admin.language', language),
      code,
    );
    await mockBackend(ADMIN, routes);
    await signIn(page, ADMIN, TABLES[0].path);
    for (const { what, path, row, from } of TABLES) {
      await page.setViewportSize({ width: from, height: 900 });
      if (path !== TABLES[0].path) await page.goto(path);
      const table = tableOf(page, { row });
      await expectHeadingsOver(table, page.getByTestId(row).nth(14), what);
      await page.evaluate(() => document.fonts.ready);
      expect(await cut(table), what).toEqual({ byFrame: false, byWindow: false });
    }
  });
}

test('a table too wide even for a wide window is not cut: the page scrolls to its last column', async ({
  page,
  mockBackend,
}) => {
  const email = `${'long'.repeat(50)}@example.test`;
  await mockBackend(ADMIN, {
    ...routes,
    'GET /admin/salons/s1/invites': apiOk({
      items: many(30, (index) => ({ ...invite(index), email })),
      nextCursor: null,
    }),
  });
  await signIn(page, ADMIN, '/salons/s1/invites');
  const table = tableOf(page, { row: 'invite-row' });
  await expect(page.getByTestId('invite-row')).toHaveCount(30);
  expect(await cut(table)).toEqual({ byFrame: false, byWindow: true });

  await page.getByRole('region', { name: 'Інвайти' }).focus();
  await expect(async () => {
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('invite-expiresAt').first()).toBeInViewport({
      ratio: 1,
      timeout: 1,
    });
  }).toPass({ intervals: [50] });
});

test('the headings lie over an open Запис, and under the language list and a dialog', async ({
  page,
  mockBackend,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00Z'));
  await mockBackend(ADMIN, routes);
  await signIn(page, ADMIN, '/salons/s1/appointments');
  const table = tableOf(page, { row: 'appointment-row' });
  await page.getByTestId('appointment-row-toggle').nth(14).click();
  await expect(page.getByTestId('appointment-details-total')).toContainText('MDL');

  // Every line of the details passes under the headings, its buttons included.
  const details = page.getByTestId('appointment-details');
  const height = (await details.boundingBox())!.height;
  await expectHeadingsOver(table, details);
  for (let scrolled = 0; scrolled < height; scrolled += 20) {
    await page.locator('main').evaluate((main) => (main.scrollTop += 20));
    expect(await headingsOf(table)).toEqual({ belowHeader: 0, covered: false });
  }

  const switcher = page.getByTestId('language-switcher');
  await openSelect(switcher);
  const option = optionsOf(switcher).first();
  // Would be refused under something else; also waits for the list to stand still.
  await option.click({ trial: true });
  const { y, height: lines } = (await option.boundingBox())!;
  const headings = (await table.locator('thead').first().boundingBox())!;
  expect(y + lines / 2, 'the option lies over the headings').toBeGreaterThan(headings.y);
  expect(y + lines / 2).toBeLessThan(headings.y + headings.height);
  await page.keyboard.press('Escape');

  await page.getByTestId('appointment-action-CANCELLED').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await headingsOf(table)).toEqual({ belowHeader: 0, covered: true });
});

test('a row reached backwards by keyboard is not hidden under the headings', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, routes);
  await signIn(page, ADMIN, '/salons?size=100');
  for (const { path, row, button } of [
    { path: '/salons?size=100', row: 'salon-row', button: 'salon-name' },
    { path: '/salons/s1/services', row: 'service-row', button: 'service-edit' },
  ]) {
    if (path !== '/salons?size=100') await page.goto(path);
    await scrollPast(page.getByTestId(row).nth(18));
    await page.getByTestId(button).nth(20).focus();
    const headings = tableOf(page, { row }).locator('thead');
    for (let step = 0; step < 15; step += 1) {
      await page.keyboard.press('Shift+Tab');
      const focused = page.getByTestId(row).locator(':focus');
      await expect(focused).toHaveCount(1);
      const { y } = (await focused.boundingBox())!;
      const { y: top, height } = (await headings.boundingBox())!;
      expect(y, `${path}, step ${step}`).toBeGreaterThanOrEqual(top + height);
    }
  }
});
