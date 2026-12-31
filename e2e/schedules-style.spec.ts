import type { Page, TestInfo } from '@playwright/test';
import { apiError, apiOk, holdResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, test } from './fixtures/app.fixture';
import { expectKeyboardKept } from './fixtures/dialog-keyboard';

const NOW = '2026-09-23T09:00:00Z';
const NAME = 'Олександра Константинопольська — îngrijire și înfrumusețare';
const salon = {
  salonId: 's1',
  name: 'Atelier de frumusețe — îngrijire și înfrumusețare',
  ownerName: NAME,
  timezone: 'Europe/Chisinau',
  status: 'active',
  email: 'atelier@example.test',
  phone: '+37360000001',
  language: 'ro',
  shortLinks: { random: null, handle: null },
  createdAt: NOW,
  updatedAt: NOW,
};
const master = { ...salon, masterId: 'm1', name: NAME, salon: null };
const roster = { masterId: 'm2', masterName: NAME, isOwner: false, status: 'ACTIVE' };
const client = {
  ...salon,
  clientId: 'c1',
  name: NAME,
  firstName: 'Олександра',
  lastName: 'Константинопольська',
};
const week = Array.from({ length: 7 }, (_, dayOfWeek) => ({
  dayOfWeek,
  isOpen: dayOfWeek !== 0,
  slots: dayOfWeek === 0 ? [] : [{ start: '09:00', end: '18:00' }],
}));
const schedule = {
  weeklyHours: week,
  todayDate: '2026-09-23',
  timezone: salon.timezone,
  schedulePattern: { anchorDate: '2026-09-01', cycleLength: 4, workingOffsets: [0, 1, 2] },
  timeOff: [
    {
      groupId: 'g1',
      type: 'DAY_OFF',
      fromDate: '2026-09-24',
      toDate: '2026-09-24',
      slots: [],
      reason: NAME,
    },
    {
      groupId: 'g2',
      type: 'CUSTOM_HOURS',
      fromDate: '2026-09-25',
      toDate: '2026-09-25',
      slots: [{ start: '12:00', end: '15:00' }],
      reason: 'Особливі години / Program special',
    },
    {
      groupId: 'g3',
      type: 'BLOCKED',
      fromDate: '2026-09-28',
      toDate: '2026-09-28',
      slots: [],
      reason: 'Заблокований проміжок / Interval blocat',
    },
  ],
  appointments: [
    {
      appointmentId: 'a1',
      startTime: '2026-09-23T10:00:00Z',
      endTime: '2026-09-23T11:00:00Z',
      status: 'BOOKED',
    },
    {
      appointmentId: 'a2',
      startTime: '2026-09-23T12:00:00Z',
      endTime: '2026-09-23T13:00:00Z',
      status: 'CANCELLED',
    },
  ],
};
const routes: MockRoutes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons/s1': apiOk(salon),
  'GET /admin/masters/m1': apiOk(master),
  'GET /admin/clients/c1': apiOk(client),
  'GET /admin/salons/s1/masters/m2': apiOk(roster),
  'GET /admin/salons/s1/hours': apiOk({
    days: week.map((day) => (day.dayOfWeek === 6 ? { ...day, isOpen: false, slots: [] } : day)),
  }),
  'GET /admin/salons/s1/masters/m2/schedule': apiOk(schedule),
  'GET /admin/masters/m1/schedule': apiOk(schedule),
  'PUT /admin/salons/s1/masters/m2/hours': apiError(
    400,
    'MASTER_HOURS_OUTSIDE_SALON_HOURS',
    'Outside salon hours',
    {
      dayOfWeek: 1,
      outsideSlot: { start: '08:00', end: '18:00' },
      salonSlots: [{ start: '09:00', end: '18:00' }],
    },
  ),
  'PUT /admin/salons/s1/hours': apiError(
    409,
    'ROSTER_HOURS_OUTSIDE_SALON_HOURS',
    'Roster masters work outside the new salon hours',
    {
      masters: ['m2', 's1'].map((masterId) => ({
        masterId,
        masterName: NAME,
        dayOfWeek: 1,
        slots: [
          { start: '09:00', end: '13:00' },
          { start: '14:00', end: '18:00' },
        ],
      })),
    },
  ),
};

const appointment = {
  appointmentId: 'a1',
  startTime: '2026-09-24T06:00:00Z',
  endTime: '2026-09-24T06:45:00Z',
  status: 'BOOKED',
  clientId: 'c1',
  clientName: NAME,
  masterId: 'm2',
  masterName: NAME,
  salonId: 's1',
  venueName: salon.name,
  timezone: salon.timezone,
  serviceNames: ['Відновлення та професійний догляд за волоссям'],
  totalPrice: 1250.5,
  currency: 'MDL',
  isManual: true,
};
const details = {
  ...appointment,
  updatedAt: NOW,
  clientPhone: salon.phone,
  salonName: salon.name,
  venueStatus: 'active',
  services: [
    { serviceId: 'svc1', name: appointment.serviceNames[0], durationMinutes: 45, price: 1250.5 },
  ],
  totalDurationMinutes: 45,
  notes: 'За узгодженням із Клієнтом / Conform solicitării clientului',
};
const items = [
  appointment,
  ...['COMPLETED', 'CANCELLED', 'NO_SHOW', 'BOOKED'].map((status, index) => ({
    ...appointment,
    appointmentId: `a${index + 2}`,
    status,
    isManual: false,
    startTime: '2026-09-22T06:00:00Z',
    endTime: '2026-09-22T06:45:00Z',
  })),
];
const appointmentRoutes: MockRoutes = {
  ...routes,
  'GET /admin/salons': apiOk({ items: [salon], builtAt: NOW }),
  'GET /admin/masters': apiOk({ items: [master], builtAt: NOW }),
  'GET /admin/clients': apiOk({ items: [client], builtAt: NOW }),
  'GET /admin/salons/s1/masters': apiOk({ items: [roster] }),
  'GET /admin/appointments': apiOk({ items }),
  'GET /admin/appointments/day': apiOk({
    run: null,
    result: {
      runId: 'r1',
      date: '2026-09-24',
      builtAt: NOW,
      timeZone: salon.timezone,
      scannedItems: 5,
      items,
    },
  }),
  'GET /admin/salons/s1/appointments': apiOk({ items, timezone: salon.timezone }),
  'GET /admin/masters/m1/appointments': apiOk({ items, timezone: salon.timezone }),
  'GET /admin/salons/s1/masters/m2/appointments': apiOk({ items, timezone: salon.timezone }),
  'GET /admin/clients/c1/appointments': apiOk({ items, nextCursor: null }),
  'GET /admin/appointments/a1': apiOk(details),
  'GET /admin/appointments/a1/available-slots': apiOk({
    timezone: salon.timezone,
    slotOptions: [
      {
        date: '2026-09-24',
        localTime: '09:00',
        startAtUtc: appointment.startTime,
        utcOffset: '+03:00',
        status: 'available',
      },
      {
        date: '2026-09-24',
        localTime: '10:00',
        startAtUtc: '2026-09-24T07:00:00Z',
        utcOffset: '+03:00',
        status: 'booked',
      },
      {
        date: '2026-09-24',
        localTime: '11:00',
        startAtUtc: '2026-09-24T08:00:00Z',
        utcOffset: '+03:00',
        status: 'too_short',
      },
      {
        date: '2026-09-24',
        localTime: '14:00',
        startAtUtc: '2026-09-24T11:00:00Z',
        utcOffset: '+03:00',
        status: 'available',
      },
    ],
  }),
  'PATCH /admin/appointments/a1/reschedule': apiError(409, 'SLOT_UNAVAILABLE'),
};

async function fits(page: Page) {
  for (const note of await page.getByTestId('appointment-row-stale').all()) {
    expect(await note.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(
    true,
  );
}
async function capture(page: Page, info: TestInfo, name: string, modal = false) {
  await page.evaluate(() => document.fonts.ready);
  const target =
    name === 'calendar'
      ? page.getByTestId('schedule-calendar')
      : name === 'rotation'
        ? page.getByTestId('rotation-form')
        : null;
  if (target) {
    await target.screenshot({ path: info.outputPath(`${name}.png`), animations: 'disabled' });
  } else {
    await page.screenshot({
      path: info.outputPath(`${name}.png`),
      fullPage: !modal,
      animations: 'disabled',
    });
  }
}

test.use({ timezoneId: 'Europe/Chisinau', reducedMotion: 'reduce', colorScheme: 'light' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(NOW));
});

const ONE_COUNTED: Record<string, string> = {
  uk: 'Записів: 1',
  ru: 'Записей: 1',
  ro: 'Programări: 1',
};
const samples = [
  { width: 1440, height: 1000, language: 'uk' },
  { width: 1024, height: 900, language: 'ro' },
  { width: 768, height: 1000, language: 'ru' },
  { width: 390, height: 844, language: 'ro' },
  { width: 720, height: 500, language: 'uk' },
];
for (const sample of samples) {
  test.describe(`${sample.width}px ${sample.language}`, () => {
    test.use({ viewport: { width: sample.width, height: sample.height } });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        sample.language,
      );
    });
    test('schedule, hours and rotation stay readable with local calendar scrolling', async ({
      page,
      mockBackend,
    }, info) => {
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, '/salons/s1/masters/m2/schedule');
      const today = page
        .getByTestId('calendar-day')
        .filter({ has: page.getByTestId('calendar-today') });
      await expect(today).toHaveCSS('background-color', 'rgb(30, 32, 36)');
      await expect(today.getByTestId('calendar-appointments')).toHaveText(
        ONE_COUNTED[sample.language],
      );
      await expect(today.getByTestId('calendar-cancelled')).toContainText('1');
      await fits(page);
      if (sample.width === 1440) await capture(page, info, 'calendar');
      await page.getByTestId('hours-edit').click();
      await fits(page);
      const first = page.getByTestId('hours-edit-day').first();
      await first.getByTestId('hours-start').fill('');
      await expect(page.getByTestId('hours-save')).toBeDisabled();
      if (sample.width === 390) await capture(page, info, 'hours-invalid');
      await first.getByTestId('hours-start').fill('08:00');
      await expect(first.getByTestId('hours-outside')).toBeVisible();
      if (sample.width === 390) await capture(page, info, 'hours');
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-refusal')).toBeVisible();
      await fits(page);
      if (sample.width === 390) await capture(page, info, 'hours-refusal');
      await page.getByTestId('hours-cancel').click();
      await page.getByTestId('rotation-edit').click();
      await expect(page.getByTestId('rotation-form')).toBeVisible();
      await fits(page);
      if (sample.width === 1024) await capture(page, info, 'rotation');
      await page.getByTestId('rotation-cancel').click();
      await page.getByTestId('time-off-add').click();
      await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
      await fits(page);
      if (sample.width === 768) await capture(page, info, 'time-off');
      await page.goto('/salons/s1/hours');
      await expect(page.getByTestId('hours-day')).toHaveCount(7);
      await fits(page);
      await page.getByTestId('hours-edit').click();
      await fits(page);
      await first.getByTestId('hours-start').fill('10:00');
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-refusal-schedule')).toHaveCount(2);
      await fits(page);
      if (sample.width === 390) await capture(page, info, 'roster-refusal');
      await page.goto('/independent-masters/m1/schedule');
      await expect(page.getByTestId('calendar-today')).toBeVisible();
      await fits(page);
    });
    test('appointment lists and rescheduling keep their theme, viewport and keyboard focus', async ({
      page,
      mockBackend,
    }, info) => {
      await mockBackend(ADMIN, appointmentRoutes);
      await signIn(page, ADMIN, '/appointments?date=2026-09-24');
      await expect(page.getByTestId('appointment-row')).toHaveCount(5);
      await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
      await fits(page);
      await page.getByTestId('appointments-filter-status').click();
      await expect(page.getByRole('listbox')).toHaveCSS('color', 'rgb(245, 242, 235)');
      if (sample.width === 1440) await capture(page, info, 'appointments');
      await page.keyboard.press('Escape');
      await page.getByTestId('appointment-row-toggle').first().focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('appointment-details-total')).toContainText('MDL');
      if (sample.width === 1440) await capture(page, info, 'appointment-details');
      const trigger = page.getByTestId('appointment-action-reschedule');
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('reschedule-day')).toBeFocused();
      await fits(page);
      const dialog = page.getByRole('dialog');
      const box = await dialog.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(sample.width);
      await page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }).click();
      await page
        .getByTestId('reschedule-reason')
        .fill('Сторони домовились — la solicitarea clientului');
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press(i < 4 ? 'Tab' : 'Shift+Tab');
        expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
      }
      if ([390, 720].includes(sample.width)) await capture(page, info, 'reschedule', true);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      for (const path of [
        '/salons/s1/appointments',
        '/salons/s1/masters/m2/appointments',
        '/independent-masters/m1/appointments',
        '/clients/c1/appointments',
      ]) {
        await page.goto(path);
        await expect(page.getByTestId('appointment-row')).toHaveCount(5);
        await fits(page);
        await page.getByTestId('appointment-row-toggle').first().click();
        await expect(page.getByTestId('appointment-details-total')).toContainText('MDL');
        await fits(page);
      }
    });
  });
}

const LISTS = [
  ['platform', '/appointments?date=2026-09-24'],
  ['salon', '/salons/s1/appointments'],
  ['client', '/clients/c1/appointments'],
];
for (const [list, path] of LISTS) {
  test(`«Скасовано» stays a tag at rest, under the pointer and in the open details, ${list} list`, async ({
    page,
    mockBackend,
  }, info) => {
    const tagColour = 'rgb(71, 75, 83)';
    const raised = 'rgb(37, 40, 45)';
    const cancelled = items.find((item) => item.status === 'CANCELLED')!;
    await mockBackend(ADMIN, {
      ...appointmentRoutes,
      [`GET /admin/appointments/${cancelled.appointmentId}`]: apiOk({ ...details, ...cancelled }),
    });
    await signIn(page, ADMIN, path);
    const row = page.getByTestId('appointment-row').filter({ hasText: 'Скасовано' });
    const rowTag = row.getByTestId('appointment-row-status');
    await page.mouse.move(0, 0);
    await expect(row).not.toHaveCSS('background-color', raised);
    await expect(rowTag).toHaveCSS('background-color', tagColour);
    await row.hover();
    await expect(row).toHaveCSS('background-color', raised);
    await expect(rowTag).toHaveCSS('background-color', tagColour);
    await row.getByTestId('appointment-row-toggle').click();
    const opened = page.getByTestId('appointment-details');
    const openedTag = opened.getByTestId('appointment-details-status');
    await expect(openedTag).toHaveText('Скасовано');
    await expect(opened).toHaveCSS('background-color', raised);
    await expect(openedTag).toHaveCSS('background-color', tagColour);
    // The pointer is still over the row, open now.
    await expect(row).toHaveCSS('background-color', raised);
    await expect(rowTag).toHaveCSS('background-color', tagColour);
    await capture(page, info, `cancelled-${list}`);
  });
}

for (const { code } of LANGUAGES) {
  test(`«Ручний запис» stands under the service, flush with its name, ${code}`, async ({
    page,
    mockBackend,
  }, info) => {
    await page.addInitScript(
      (language) => localStorage.setItem('bookme.admin.language', language),
      code,
    );
    // Short enough to leave the mark room beside it at 1440px.
    const short = [{ ...appointment, serviceNames: ['Стрижка'] }];
    const answer = apiOk({ items: short, timezone: salon.timezone, nextCursor: null });
    await mockBackend(ADMIN, {
      ...appointmentRoutes,
      'GET /admin/appointments/day': apiOk({
        run: null,
        result: {
          runId: 'r1',
          date: '2026-09-24',
          builtAt: NOW,
          timeZone: salon.timezone,
          scannedItems: 1,
          items: short,
        },
      }),
      'GET /admin/salons/s1/appointments': answer,
      'GET /admin/clients/c1/appointments': answer,
    });
    await signIn(page, ADMIN, LISTS[0][1]);
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    for (const [list, path] of LISTS) {
      if (path !== LISTS[0][1]) await page.goto(path);
      const mark = page.getByTestId('appointment-row-manual');
      await expect(mark).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const { indent, below, spill, lines } = await mark.evaluate((node) => {
          const linesOf = (text: Node) => {
            const range = document.createRange();
            range.selectNodeContents(text);
            return [...range.getClientRects()];
          };
          const cell = node.closest('td')!;
          const name = linesOf(cell.firstChild!);
          const words = linesOf(node.querySelector('.p-tag-label')!.firstChild!);
          const box = node.getBoundingClientRect();
          return {
            indent: box.left - name[0].left,
            below: box.top >= name.at(-1)!.bottom,
            spill: cell.scrollWidth - cell.clientWidth,
            lines: new Set(words.map((line) => line.top)).size,
          };
        });
        const where = `${list} list at ${width}px`;
        expect(indent, `indent of the mark, ${where}`).toBeCloseTo(0, 1);
        expect(below, `the mark is under the name, ${where}`).toBe(true);
        expect(spill, `the mark stays in its column, ${where}`).toBe(0);
        // At 1024px the columns are at their narrowest and the mark may take two lines. At 1440px only
        // «Programare manuală» is still wider than its column, in the platform's list.
        if (width === 1440 && !(code === 'ro' && list === 'platform')) {
          expect(lines, `lines of the mark, ${where}`).toBe(1);
        }
      }
      if (code === 'uk') await capture(page, info, `manual-${list}`);
    }
  });
}

test.describe('narrow dialogs', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('rescheduling keeps focus and the chosen slot while busy and after a refusal', async ({
    page,
    mockBackend,
  }, info) => {
    await mockBackend(ADMIN, appointmentRoutes);
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await page.getByTestId('appointment-row-toggle').first().click();
    await page.getByTestId('appointment-action-reschedule').click();
    await page.getByTestId('reschedule-slot').filter({ hasText: '14:00' }).click();
    await page.getByTestId('reschedule-reason').fill('Сторони домовились');
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/admin/appointments/a1/reschedule', async (route) => {
      await held;
      await route.fallback();
    });
    await page.getByTestId('reschedule-confirm').click();
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();
    await expect(page.getByTestId('reschedule-cancel')).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.locator('.p-dialog-mask').click({ position: { x: 2, y: 2 } });
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Tab');
    expect(
      await page.getByRole('dialog').evaluate((node) => node.contains(document.activeElement)),
    ).toBe(true);
    await capture(page, info, 'reschedule-busy', true);
    release();
    await expect(page.getByText('Цей слот уже зайнятий. Оберіть інший.')).toBeVisible();
    await expect(page.getByTestId('reschedule-reason')).toHaveValue('Сторони домовились');
    await expect(page.getByTestId('reschedule-slot').filter({ hasText: '14:00' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('reschedule-confirm')).toBeEnabled();
    await fits(page);
    await capture(page, info, 'reschedule-refusal', true);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('appointment-action-reschedule')).toBeFocused();
  });

  test('a click on the text or a greyed hour of rescheduling leaves the keyboard in it', async ({
    page,
    mockBackend,
  }) => {
    const held = holdResponse(apiError(409, 'SLOT_UNAVAILABLE'));
    await mockBackend(ADMIN, {
      ...appointmentRoutes,
      'PATCH /admin/appointments/a1/reschedule': held.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await page.getByTestId('appointment-row-toggle').first().click();
    const trigger = page.getByTestId('appointment-action-reschedule');
    const dialog = page.getByRole('dialog');
    const hour = (time: string) => page.getByTestId('reschedule-slot').filter({ hasText: time });
    const parts = [
      dialog.locator('.p-dialog-title'),
      page.getByTestId('reschedule-current'),
      hour('10:00'),
      dialog.locator('.p-dialog-footer'),
    ];

    for (const part of parts) {
      await trigger.press('Enter');
      await expect(page.getByTestId('reschedule-day')).toBeFocused();
      await expect(hour('10:00')).toBeDisabled();
      // Without a chosen hour «Перенести» is disabled, so «Закрити» is the last control.
      await expectKeyboardKept(dialog, part, {
        first: dialog.locator('.p-dialog-header').getByRole('button', { name: 'Закрити' }),
        last: page.getByTestId('reschedule-cancel'),
      });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }

    await trigger.press('Enter');
    await expect(page.getByTestId('reschedule-day')).toBeFocused();
    await hour('14:00').click();
    await page.getByTestId('reschedule-confirm').click();
    await held.requested;
    await expect(page.getByTestId('reschedule-confirm')).toBeDisabled();
    const reason = page.getByTestId('reschedule-reason');
    for (const part of parts) {
      await expectKeyboardKept(dialog, part, { first: reason, last: reason });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeFocused();
    }
    await held.release();
    await expect(page.getByTestId('reschedule-confirm')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('bulk cancellation keeps profile context, required reason and partial result readable', async ({
    page,
    mockBackend,
  }, info) => {
    await mockBackend(ADMIN, {
      ...appointmentRoutes,
      'GET /admin/salons/s1': apiOk({
        ...salon,
        status: 'blocked',
        blockedReason: 'За зверненням власника',
        blockedAt: NOW,
      }),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 12 }),
      'POST /admin/salons/s1/appointments/cancel-upcoming': apiOk({
        cancelled: 10,
        failed: 2,
        remaining: 2,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/appointments');
    await page.getByTestId('upcoming-cancel-open').click();
    await expect(page.getByTestId('reason-message')).toContainText(salon.name);
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(page.getByTestId('reason-input')).toBeFocused();
    await page.getByTestId('reason-input').fill('За зверненням власника Салону');
    await fits(page);
    await capture(page, info, 'bulk-cancel', true);
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('upcoming-cancel-open')).toBeFocused();
    await expect(page.getByTestId('card-upcoming-count')).toContainText('2');
    await expect(page.locator('.p-toast-message')).toBeVisible();
    await fits(page);
    await capture(page, info, 'bulk-result');
  });
});

const WEEK_FORMS = [
  ['salon', '/salons/s1/hours'],
  ['salon-master', '/salons/s1/masters/m2/schedule'],
  ['independent-master', '/independent-masters/m1/schedule'],
];
for (const { code } of LANGUAGES) {
  test(`the opening and the closing time of a day share one line of the week form, ${code}`, async ({
    page,
    mockBackend,
  }, info) => {
    await page.addInitScript(
      (language) => localStorage.setItem('bookme.admin.language', language),
      code,
    );
    await mockBackend(ADMIN, routes);
    await signIn(page, ADMIN, WEEK_FORMS[0][1]);
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    for (const [form, path] of WEEK_FORMS) {
      if (path !== WEEK_FORMS[0][1]) await page.goto(path);
      await page.getByTestId('hours-edit').click();
      const days = page.getByTestId('hours-edit-day');
      await expect(days).toHaveCount(7);
      // Monday says under its hours what is wrong with it, the other days have nothing to say.
      await days.first().getByTestId('hours-start').fill('');
      await expect(days.first().getByTestId('hours-error')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [1440, 1024, 768, 640, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const open = await days
          .filter({ has: page.getByTestId('hours-end') })
          .evaluateAll((nodes) =>
            nodes.map((day) => {
              const find = (selector: string) => day.querySelector<HTMLElement>(selector);
              const weekday = find('.hours-day-name')!;
              const name = weekday.getBoundingClientRect();
              const fields = [...day.querySelectorAll<HTMLElement>('input[type="time"]')];
              const [start, end] = fields.map((field) => field.getBoundingClientRect());
              const error = find('[data-testid="hours-error"]')?.getBoundingClientRect();
              const row = find('.hours-edit-row')!.getBoundingClientRect();
              return {
                weekday: weekday.textContent,
                together: end.top === start.top && end.left > start.right,
                besideName: start.top < name.bottom && name.top < start.bottom,
                inside: end.right <= row.right,
                errorBelow: !error || error.top >= end.bottom,
                // A field too narrow for its time cuts «AM» and «PM» off, and no `scrollWidth` tells.
                whole: fields.every((field) => {
                  const drawn = field.offsetWidth;
                  field.style.cssText = 'width: max-content; max-width: none; flex: none';
                  const needed = field.offsetWidth;
                  field.style.cssText = '';
                  return drawn >= needed;
                }),
              };
            }),
          );
        // The Салон is closed on Saturday too.
        expect(open.length, `open days, ${form} at ${width}px`).toBe(form === 'salon' ? 5 : 6);
        for (const day of open) {
          const where = `${day.weekday}, ${form} at ${width}px`;
          expect(day.whole, `the hours are not cut, ${where}`).toBe(true);
          expect(day.inside, `the hours stay in their row, ${where}`).toBe(true);
          expect(day.errorBelow, `what is wrong stands under the hours, ${where}`).toBe(true);
          // Below about 370px two whole fields do not fit side by side.
          if (width > 320) {
            expect(day.together, `the two times share one line, ${where}`).toBe(true);
          }
          if (width >= 640) {
            expect(day.besideName, `the hours stand beside the weekday, ${where}`).toBe(true);
          }
        }
        if (code === 'uk' && width === 1440) await capture(page, info, `week-${form}`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });
}

/** `salon.edit.reason`, the name of the reason that goes into the Журнал дій. */
const REASON_LABELS: Record<string, string> = {
  uk: 'Причина зміни (необов’язково)',
  ru: 'Причина изменения (необязательно)',
  ro: 'Motivul modificării (opțional)',
};
for (const { code } of LANGUAGES) {
  test(`the reason of removing a Відсутність is named in full above its field, also after typing, ${code}`, async ({
    page,
    mockBackend,
  }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(
      (language) => localStorage.setItem('bookme.admin.language', language),
      code,
    );
    await mockBackend(ADMIN, routes);
    await signIn(page, ADMIN, '/salons/s1/masters/m2/schedule');
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    for (const kind of ['salon-master', 'independent-master']) {
      if (kind === 'independent-master') await page.goto('/independent-masters/m1/schedule');
      const row = page.getByTestId('time-off-row').first();
      await row.getByTestId('time-off-remove').click();
      const reason = row.getByTestId('time-off-remove-reason');
      const label = row.getByText(REASON_LABELS[code], { exact: true });
      await page.evaluate(() => document.fonts.ready);
      for (const typed of ['', 'Помилка адміністратора']) {
        await reason.fill(typed);
        await expect(reason).toHaveCSS('outline-style', 'solid');
        await expect(label).toBeVisible();
        await expect(reason).toHaveAccessibleName(REASON_LABELS[code]);
        const { cut, room } = await label.evaluate((node) => {
          const words = document.createRange();
          words.selectNodeContents(node);
          const field = node.closest('td')!.querySelector('input')!;
          const { outlineOffset, outlineWidth } = getComputedStyle(field);
          const frame = parseFloat(outlineOffset) + parseFloat(outlineWidth);
          return {
            cut: node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight,
            room: field.getBoundingClientRect().top - frame - words.getBoundingClientRect().bottom,
          };
        });
        const where = `${kind}, typed «${typed}»`;
        expect(cut, `the name is cut, ${where}`).toBe(false);
        expect(room, `from the name to the focus frame, ${where}`).toBeGreaterThanOrEqual(0);
      }
      if (code === 'uk') await capture(page, info, `removal-${kind}`);
    }
  });
}

for (const { code } of LANGUAGES) {
  test(`a two-digit number of Записи keeps its words on one line of the narrowest day, ${code}`, async ({
    page,
    mockBackend,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.addInitScript(
      (language) => localStorage.setItem('bookme.admin.language', language),
      code,
    );
    const appointments = Array.from({ length: 12 }, (_, index) => ({
      ...schedule.appointments[0],
      appointmentId: `a${index}`,
    }));
    await mockBackend(ADMIN, {
      ...routes,
      'GET /admin/salons/s1/masters/m2/schedule': apiOk({ ...schedule, appointments }),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/schedule');
    const count = page.getByTestId('calendar-appointments');
    await expect(count).toContainText('12');
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    await page.evaluate(() => document.fonts.ready);

    const { lines, room } = await count.evaluate((node) => {
      const words = document.createRange();
      words.selectNodeContents(node);
      const cell = node.closest('[data-testid="calendar-day"]')!;
      const padding = parseFloat(getComputedStyle(cell).paddingRight);
      return {
        lines: new Set([...words.getClientRects()].map((line) => line.top)).size,
        room: cell.getBoundingClientRect().right - padding - words.getBoundingClientRect().right,
      };
    });
    expect(lines).toBe(1);
    expect(room).toBeGreaterThanOrEqual(0);
  });
}

test('today remains legible in the next month and the calendar scrolls by keyboard', async ({
  page,
  mockBackend,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-09-30T09:00:00Z'));
  await mockBackend(ADMIN, {
    ...routes,
    'GET /admin/masters/m1/schedule': apiOk({ ...schedule, todayDate: '2026-09-30' }),
  });
  await signIn(page, ADMIN, '/independent-masters/m1/schedule');
  await page.getByTestId('calendar-next').click();
  await expect(page.getByTestId('calendar-month')).toContainText('жовтень');
  await expect(page.getByTestId('calendar-day').first()).toHaveAttribute('data-date', '2026-09-28');
  await expect(page.getByTestId('calendar-today')).toHaveCSS('color', 'rgb(24, 26, 29)');
  const calendar = page.getByTestId('schedule-calendar').getByRole('region');
  await page.keyboard.press('Tab');
  await calendar.focus();
  await expect(calendar).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => calendar.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
});
