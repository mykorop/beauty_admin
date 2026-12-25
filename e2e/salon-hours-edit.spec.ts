import type { Page } from '@playwright/test';
import { apiError, apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { expectFieldsNameTheirDay, expectSplitDayWarned } from './fixtures/schedule-fields';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const PUT = 'PUT /admin/salons/s1/hours';

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: '',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
  phone: '+37360000001',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 0,
  reviewCount: 0,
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

const open = (dayOfWeek: number, start = '09:00', end = '18:00') => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start, end }],
});
const closed = (dayOfWeek: number) => ({ dayOfWeek, isOpen: false, slots: [] });
const LUNCH_BREAK = [
  { start: '09:00', end: '13:00' },
  { start: '14:00', end: '19:00' },
];

/** Monday one window, Tuesday with a lunch break, Sunday closed, the rest never set. */
const STORED = { days: [closed(0), open(1), { dayOfWeek: 2, isOpen: true, slots: LUNCH_BREAK }] };

const routes = (put: MockRoutes[string]) => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon()),
  'GET /admin/salons/s1/hours': apiOk(STORED),
  [PUT]: put,
});

/** The new week leaves these masters of the Ростер outside it, each on the day named. */
const rosterRefusal = (...masters: Record<string, unknown>[]) =>
  apiError(
    409,
    'ROSTER_HOURS_OUTSIDE_SALON_HOURS',
    'A roster master works outside the new salon hours',
    { masters },
  );

/** Rows are Monday first: row 0 is Monday, row 6 Sunday. */
const row = (page: Page, index: number) => page.getByTestId('hours-edit-day').nth(index);

test.describe('salon hours editing', () => {
  test('sends the whole week: edited days as one window, untouched days as stored', async ({ page, mockBackend }) => {
    const saved = { days: [closed(0), open(1, '10:00', '20:00'), STORED.days[2], open(3), closed(4), closed(5), closed(6)] };
    const mock = await mockBackend(ADMIN, routes(apiOk(saved)));
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await expect(page.getByTestId('hours-edit-day')).toHaveCount(7);
    // Nothing changed yet — nothing to save.
    await expect(page.getByTestId('hours-save')).toBeDisabled();

    await row(page, 0).getByTestId('hours-start').fill('10:00');
    await row(page, 0).getByTestId('hours-end').fill('20:00');
    // Wednesday was never set: opening it offers the usual window.
    await row(page, 2).getByTestId('hours-open').check();
    await page.getByTestId('hours-reason').fill('Owner asked by phone');
    await page.getByTestId('hours-save').click();

    const days = page.getByTestId('hours-day');
    await expect(days.nth(0)).toContainText('10:00 – 20:00');
    await expect(days.nth(2)).toContainText('09:00 – 18:00');
    expect(mock.bodies[PUT]).toEqual([
      {
        salonHours: [
          closed(0),
          open(1, '10:00', '20:00'),
          // The lunch break nobody touched survives the one-window editor.
          { dayOfWeek: 2, isOpen: true, slots: LUNCH_BREAK },
          open(3),
          closed(4),
          closed(5),
          closed(6),
        ],
        // What the form was filled with, just as it was read.
        seenHours: STORED.days,
        reason: 'Owner asked by phone',
      },
    ]);
  });

  test('closing a day sends it closed and empties its window', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, routes(apiOk({ days: [closed(0), open(1), closed(2), closed(3), closed(4), closed(5), closed(6)] })));
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await row(page, 1).getByTestId('hours-open').uncheck();
    await expect(row(page, 1).getByTestId('hours-start')).toBeHidden();
    await page.getByTestId('hours-save').click();

    await expect(page.getByTestId('hours-day').nth(1)).toContainText('Зачинено');
    expect((mock.bodies[PUT][0] as { salonHours: unknown[] }).salonHours[2]).toEqual(closed(2));
  });

  test('names every field by its day, and describes it by the windows the day is stored with', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routes(apiOk(STORED)));
    await signIn(page, ADMIN, '/salons/s1/hours');
    await page.getByTestId('hours-edit').click();

    await expectFieldsNameTheirDay(page);

    const monday = page.getByLabel('понеділок, Відкриття', { exact: true });
    await expect(monday).toHaveValue('09:00');
    await expect(monday).toHaveAccessibleDescription('');
    const split =
      'Задано кілька вікон (09:00 – 13:00, 14:00 – 19:00). Вони збережуться, доки ви не зміните цей день; після зміни лишиться одне вікно.';
    const tuesday = row(page, 1);
    for (const field of ['hours-open', 'hours-start', 'hours-end']) {
      await expect(tuesday.getByTestId(field)).toHaveAccessibleDescription(split);
    }
  });

  test('warns that saving a changed day of two windows leaves one, typed back or not', async ({
    page,
    mockBackend,
  }) => {
    const twoWindows = (dayOfWeek: number) => ({ dayOfWeek, isOpen: true, slots: LUNCH_BREAK });
    const rest = [twoWindows(3), closed(4), closed(5), closed(6)];
    const stored = [closed(0), open(1), twoWindows(2), ...rest];
    const saved = [closed(0), open(1), open(2, '09:00', '19:00'), ...rest];
    const mock = await mockBackend(ADMIN, {
      ...routes(apiOk({ days: saved })),
      'GET /admin/salons/s1/hours': apiOk({ days: stored }),
    });
    await signIn(page, ADMIN, '/salons/s1/hours');
    await page.getByTestId('hours-edit').click();

    await expectSplitDayWarned(page, row(page, 1), '09:00 – 13:00, 14:00 – 19:00');
    // Wednesday, which nobody touched, keeps both of its windows.
    await expect(row(page, 2).getByTestId('hours-split')).toContainText('Вони збережуться');
    await page.getByTestId('hours-save').click();

    await expect(page.getByTestId('hours-form')).toHaveCount(0);
    await expect(page.getByTestId('hours-day').nth(1)).toContainText('09:00 – 19:00');
    expect(mock.bodies[PUT]).toEqual([{ salonHours: saved, seenHours: stored }]);
  });

  test('says under a day which hour it misses, and lets the day be closed without it', async ({
    page,
    mockBackend,
  }) => {
    const stored = [0, 1, 2, 3, 4, 5, 6].map((day) => (day === 2 ? STORED.days[2] : closed(day)));
    const mock = await mockBackend(ADMIN, routes(apiOk({ days: stored })));
    await signIn(page, ADMIN, '/salons/s1/hours');
    await page.getByTestId('hours-edit').click();
    const start = row(page, 0).getByTestId('hours-start');
    const save = page.getByTestId('hours-save');

    await start.fill('');
    await expectMarked(start, 'Вкажіть початок і кінець.');
    await expect(start).toHaveAccessibleName('понеділок, Відкриття');
    await expect(save).toBeDisabled();

    // Closed, the day goes without hours, so none can be missing.
    await row(page, 0).getByTestId('hours-open').uncheck();
    await expect(page.getByTestId('hours-error')).toHaveCount(0);
    await expect(save).toBeEnabled();
    await row(page, 0).getByTestId('hours-open').check();
    await expectMarked(start, 'Вкажіть початок і кінець.');
    await expect(save).toBeDisabled();

    await row(page, 0).getByTestId('hours-open').uncheck();
    await save.click();
    await expect(page.getByTestId('hours-day').nth(0)).toContainText('Зачинено');
    expect(mock.bodies[PUT]).toEqual([{ salonHours: stored, seenHours: STORED.days }]);
  });

  test('words a refused week by the domain rule it broke, and keeps the form as typed', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes(
        apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
          body: {
            salonHours: ['the week must have at least one open day'],
            'salonHours.1.slots.0.end': ['slot must cover at least one hour'],
          },
        }),
      ),
    );
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await row(page, 0).getByTestId('hours-end').fill('09:30');
    await page.getByTestId('hours-save').click();

    const refusals = page.getByTestId('hours-refusal');
    await expect(refusals).toHaveText([
      'У тижні має бути хоча б один відкритий день.',
      'Понеділок: вікно має тривати щонайменше 60 хвилин.',
    ]);
    await expect(row(page, 0).getByTestId('hours-end')).toHaveValue('09:30');
    // Worded in the form, not also as a toast.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);
  });

  test('names each master whose Робочий графік falls outside the new week, with his hours and a link to them', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...routes(
        rosterRefusal(
          { masterId: 'm1', masterName: 'Ion Ceban', dayOfWeek: 1, slots: open(1).slots },
          // The Власник-майстер: his card is under the id of the Салон.
          { masterId: 's1', masterName: 'Ana Rusu', dayOfWeek: 2, slots: LUNCH_BREAK },
          { masterId: 'm3', masterName: 'Vlad Popa', dayOfWeek: 4, slots: open(4).slots },
        ),
      ),
      'GET /admin/salons/s1/hours': apiOk({ days: [...STORED.days, open(4)] }),
    });
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await row(page, 0).getByTestId('hours-start').fill('10:00');
    // Thursday, when one of them works, closes altogether.
    await row(page, 3).getByTestId('hours-open').uncheck();
    await page.getByTestId('hours-save').click();

    const refusals = page.getByTestId('hours-refusal');
    const links = page.getByTestId('hours-refusal-schedule');
    const outside = (master: string, day: string) =>
      `Робочий графік Майстра ${master} виходить за нові Години роботи (${day}). Спершу змініть його графік. Відкрити Робочий графік`;
    await expect(refusals).toHaveText([
      outside('Ion Ceban', 'понеділок, 09:00 – 18:00'),
      outside('Ana Rusu', 'вівторок, 09:00 – 13:00, 14:00 – 19:00'),
      outside('Vlad Popa', 'четвер, 09:00 – 18:00'),
    ]);
    const [{ salonHours }] = mock.bodies[PUT] as { salonHours: unknown[] }[];
    expect(salonHours[4]).toEqual(closed(4));
    for (const [index, masterId] of ['m1', 's1', 'm3'].entries()) {
      const link = refusals.nth(index).getByRole('link');
      await expect(link).toHaveAttribute('href', `/salons/s1/masters/${masterId}/schedule`);
      await expect(link).toHaveAttribute('target', '_blank');
    }

    // Read out of its row, a link still says whose Робочий графік it opens.
    for (const [language, label] of [
      ['Русский', 'Открыть Рабочий график'],
      ['Română', 'Deschide programul Maestrului'],
      ['Українська', 'Відкрити Робочий графік'],
    ]) {
      await switchLanguage(page, language);
      await expect(links).toHaveText([label, label, label]);
      for (const [index, master] of ['Ion Ceban', 'Ana Rusu', 'Vlad Popa'].entries()) {
        await expect(links.nth(index)).toHaveAccessibleName(`${label}: ${master}`);
      }
    }
  });

  test('names a master in the way by the day alone when the backend does not tell his hours', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      routes(rosterRefusal({ masterId: 'm1', masterName: 'Ion Ceban', dayOfWeek: 4 })),
    );
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await row(page, 0).getByTestId('hours-end').fill('17:00');
    await page.getByTestId('hours-save').click();

    await expect(page.getByTestId('hours-refusal')).toHaveText([
      'Робочий графік Майстра Ion Ceban виходить за нові Години роботи (четвер). Спершу змініть його графік. Відкрити Робочий графік',
    ]);
    await expect(page.getByTestId('hours-refusal-schedule')).toHaveAttribute(
      'href',
      '/salons/s1/masters/m1/schedule',
    );
  });

  test('keeps the typed week while the master in the way is changed in a new tab, then saves it', async ({
    page,
    mockBackend,
  }) => {
    const rest = [closed(2), closed(3), closed(4), closed(5), closed(6)];
    const saved = [closed(0), open(1, '10:00', '18:00'), ...rest];
    let masterWeek = [closed(0), open(1), ...rest];
    const inTheWay = {
      masterId: 'm1',
      masterName: 'Ion Ceban',
      dayOfWeek: 1,
      slots: open(1).slots,
    };
    const mock = await mockBackend(ADMIN, {
      ...routes(() =>
        masterWeek[1].slots[0].start === '09:00' ? rosterRefusal(inTheWay) : apiOk({ days: saved }),
      ),
      'GET /admin/salons/s1/hours': apiOk({ days: [closed(0), open(1), ...rest] }),
      'GET /admin/salons/s1/masters/m1': apiOk({
        masterId: 'm1',
        masterName: 'Ion Ceban',
        isOwner: false,
        status: 'ACTIVE',
      }),
      'GET /admin/salons/s1/masters/m1/schedule': () =>
        apiOk({
          weeklyHours: masterWeek,
          schedulePattern: null,
          timeOff: [],
          appointments: [],
          todayDate: '2026-12-23',
          timezone: 'Europe/Chisinau',
        }),
      'PUT /admin/salons/s1/masters/m1/hours': (_url, body) => {
        masterWeek = (body as { masterHours: typeof masterWeek }).masterHours;
        return apiOk({ days: masterWeek });
      },
    });
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await row(page, 0).getByTestId('hours-start').fill('10:00');
    await page.getByTestId('hours-save').click();
    const opened = page.waitForEvent('popup');
    await page.getByTestId('hours-refusal-schedule').click();

    // Signed in already, and on the Робочий графік itself.
    const masterTab = await opened;
    await expect(masterTab).toHaveURL('/salons/s1/masters/m1/schedule');
    await expect(masterTab.getByTestId('card-title')).toHaveText('Ion Ceban');
    await masterTab.getByTestId('hours-edit').click();
    await row(masterTab, 0).getByTestId('hours-start').fill('10:00');
    await masterTab.getByTestId('hours-save').click();
    await expect(masterTab.getByTestId('hours-form')).toHaveCount(0);

    await expect(page).toHaveURL('/salons/s1/hours');
    await expect(row(page, 0).getByTestId('hours-start')).toHaveValue('10:00');
    await page.getByTestId('hours-save').click();

    await expect(page.getByTestId('hours-form')).toHaveCount(0);
    await expect(page.getByTestId('hours-day').nth(0)).toContainText('10:00 – 18:00');
    // The same week both times.
    const sent = mock.bodies[PUT] as { salonHours: unknown }[];
    expect(sent.map(({ salonHours }) => salonHours)).toEqual([saved, saved]);
  });

  test('names the Записи of the whole Ростер the new week leaves standing, and saves it over them once confirmed', async ({
    page,
    mockBackend,
  }) => {
    const week = [
      closed(0),
      open(1, '09:00', '14:00'),
      STORED.days[2],
      closed(3),
      closed(4),
      closed(5),
      closed(6),
    ];
    const booked = (appointmentId: string, masterId: string, startAtUtc: string) => ({
      appointmentId,
      masterId,
      startAtUtc,
      durationMinutes: 60,
      clientName: 'Irina',
      serviceNames: ['Manicure'],
      serviceIds: ['svc1'],
    });
    const mock = await mockBackend(
      ADMIN,
      routes((_url, body) =>
        (body as { allowExistingAppointments?: boolean }).allowExistingAppointments
          ? apiOk({ days: week })
          : apiError(409, 'SCHEDULE_CHANGE_HAS_APPOINTMENTS', 'Booked appointments no longer fit', {
              dates: ['2026-10-12', '2026-10-19'],
              appointmentCount: 3,
              // Two masters of the Ростер: the panel names how many and when, not whose.
              appointments: [
                booked('a1', 'm1', '2026-10-12T13:00:00.000Z'),
                booked('a2', 'm2', '2026-10-12T14:00:00.000Z'),
                booked('a3', 'm1', '2026-10-19T13:00:00.000Z'),
              ],
            }),
      ),
    );
    await signIn(page, ADMIN, '/salons/s1/hours');

    await page.getByTestId('hours-edit').click();
    await row(page, 0).getByTestId('hours-end').fill('14:00');
    await page.getByTestId('hours-save').click();

    // Nothing is saved and nothing is cancelled: the week stays as typed, and the Записи are named.
    const conflict = page.getByTestId('hours-conflict');
    await expect(conflict).toContainText('поза робочим часом: 3 (12 жовт. 2026');
    await expect(conflict).toContainText('19 жовт. 2026');
    await expect(page.getByTestId('hours-confirm')).toHaveText('Все одно зберегти');
    await expect(page.getByTestId('hours-refusal')).toHaveCount(0);
    await expect(page.locator('.p-toast-message')).toHaveCount(0);
    await expect(row(page, 0).getByTestId('hours-end')).toHaveValue('14:00');

    // Over a reason too long for the Журнал nothing is confirmed either, and it says why.
    const reason = page.getByTestId('hours-reason');
    await paste(reason, 'a'.repeat(501));
    await expectMarked(reason, 'Не більше 500 символів.');
    await expect(page.getByTestId('hours-save')).toBeDisabled();
    await expect(page.getByTestId('hours-confirm')).toBeDisabled();
    await reason.fill('');
    await expectUnmarked(reason);
    await expect(page.getByTestId('hours-confirm')).toBeEnabled();

    // The same conflict in another language.
    await page.getByTestId('language-switcher').click();
    await page.getByRole('option', { name: 'Română' }).click();
    await expect(conflict).toContainText('în afara orelor de lucru: 3');
    await page.getByTestId('hours-confirm').click();

    await expect(page.getByTestId('hours-form')).toHaveCount(0);
    await expect(page.getByTestId('hours-day').nth(0)).toContainText('09:00 – 14:00');
    await expect(page.locator('.p-toast-message')).toContainText('Programul de lucru a fost salvat.');
    expect(mock.bodies[PUT]).toEqual([
      { salonHours: week, seenHours: STORED.days },
      { salonHours: week, seenHours: STORED.days, allowExistingAppointments: true },
    ]);
  });

  test('offers no editing on a Deleted salon', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' })),
      // Not active, so the card asks how many Записи are still ahead of it (§12).
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/salons/s1/hours': apiOk(STORED),
    });
    await signIn(page, ADMIN, '/salons/s1/hours');

    await expect(page.getByTestId('hours-day')).toHaveCount(7);
    await expect(page.getByTestId('hours-edit')).toHaveCount(0);
  });

  test('words a change of hours in the «Історія» by day, not as raw rows', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'salon',
            targetId: 's1',
            salonId: 's1',
            action: 'salon.hours.update',
            createdAt: '2026-09-21T10:00:00.000Z',
            changes: [
              { field: 'hours.1.slots', before: [{ start: '09:00', end: '18:00' }], after: LUNCH_BREAK },
              { field: 'hours.3', before: null, after: closed(3) },
            ],
            reason: null,
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    await expect(page.getByTestId('history-entry')).toContainText('Зміна Годин роботи');
    const changes = page.getByTestId('history-change');
    await expect(changes.nth(0)).toContainText('Години роботи · понеділок · вікна');
    await expect(changes.nth(0)).toContainText('09:00 – 18:00');
    await expect(changes.nth(0)).toContainText('14:00 – 19:00');
    await expect(changes.nth(1)).toContainText('Години роботи · середа');
    await expect(changes.nth(1)).toContainText('Зачинено');
  });
});
