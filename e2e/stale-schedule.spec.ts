import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  type HeldResponse,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { dayFirst, fillDay } from './fixtures/date-field';
import { expectMarked, paste } from './fixtures/field';

/**
 * A week and a Ротація are sent whole, so what somebody else has changed since the tab was opened
 * would be put back without a word. Each save therefore names what its form was filled with
 * (`seenHours`, `seenPattern`), and admin-api refuses it with `EDIT_CONFLICT` once something else is
 * stored. The form says so and saves nothing more until «Перезавантажити».
 *
 * The backend here holds one week and one Ротація and guards them as admin-api does (admin.md §5a,
 * §5g): by value, before it asks about the Записи.
 */

const NOW = '2026-12-10T09:00:00.000Z';
const CONFLICT = 'Дані змінились, поки ви редагували.';
const TOO_LONG = 'Не більше 500 символів.';

const ACCOUNT = {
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

const SALON_MASTER = {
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
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
};

type Slot = { start: string; end: string };
/** As `GET` answers it: a row from before the field has no `isOpen`. */
type Day = { dayOfWeek: number; isOpen?: boolean; slots: Slot[] };
type Pattern = { anchorDate: string; cycleLength: number; workingOffsets: number[] };

const open = (dayOfWeek: number, start = '09:00', end = '18:00'): Day => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start, end }],
});
const closed = (dayOfWeek: number): Day => ({ dayOfWeek, isOpen: false, slots: [] });

/** Mon–Fri 09–18, but for the ends given. */
const week = ({ thursday = '18:00', friday = '18:00' } = {}): Day[] => [
  closed(0),
  open(1),
  open(2),
  open(3),
  open(4, '09:00', thursday),
  open(5, '09:00', friday),
  closed(6),
];

/** The windows of each day, as every reader of admin-api reads them (`readStoredWeek`). */
const windowsOf = (days: Day[]): string =>
  JSON.stringify(
    [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => {
      const day = days.find((candidate) => candidate.dayOfWeek === dayOfWeek);
      return day && day.isOpen !== false ? day.slots : [];
    }),
  );
const cycleOf = (pattern: Pattern | null): string =>
  JSON.stringify(pattern && [pattern.anchorDate, pattern.cycleLength, pattern.workingOffsets]);

/** Whose week it is: where its tab stands, and what the tab reads and sends. */
type Place = {
  name: string;
  path: string;
  profile: MockRoutes;
  read: string;
  save: string;
  /** The field of the body that holds the week. */
  field: string;
  /** A row of the table outside the form. */
  row: string;
};
type MasterPlace = Place & { savePattern: string };

const SALON_CARD: MockRoutes = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/salons/s1': apiOk({
    ...ACCOUNT,
    salonId: 's1',
    name: 'Beauty Lab',
    ownerName: 'Ana Rusu',
  }),
};
const SALON: Place = {
  name: 'Салон',
  path: '/salons/s1/hours',
  profile: SALON_CARD,
  read: 'GET /admin/salons/s1/hours',
  save: 'PUT /admin/salons/s1/hours',
  field: 'salonHours',
  row: 'hours-day',
};
const MASTERS: MasterPlace[] = [
  {
    name: 'Майстер салону',
    path: '/salons/s1/masters/m2/schedule',
    profile: {
      ...SALON_CARD,
      'GET /admin/salons/s1/masters/m2': apiOk(SALON_MASTER),
      'GET /admin/salons/s1/hours': apiOk({
        days: [0, 1, 2, 3, 4, 5, 6].map((day) => open(day, '08:00', '21:00')),
      }),
    },
    read: 'GET /admin/salons/s1/masters/m2/schedule',
    save: 'PUT /admin/salons/s1/masters/m2/hours',
    field: 'masterHours',
    row: 'schedule-day',
    savePattern: 'PUT /admin/salons/s1/masters/m2/schedule-pattern',
  },
  {
    name: 'Незалежний майстер',
    path: '/independent-masters/m1/schedule',
    profile: {
      'GET /admin/me': SALON_CARD['GET /admin/me'],
      'GET /admin/masters/m1': apiOk({
        ...ACCOUNT,
        masterId: 'm1',
        name: 'Ion Popa',
        specialization: 'barber',
        salon: null,
      }),
    },
    read: 'GET /admin/masters/m1/schedule',
    save: 'PUT /admin/masters/m1/hours',
    field: 'masterHours',
    row: 'schedule-day',
    savePattern: 'PUT /admin/masters/m1/schedule-pattern',
  },
];

/** What is stored, for a test to change as somebody else would, and the routes over it. */
const backend = (place: Place & { savePattern?: string }, initial: Partial<Stored> = {}) => {
  const stored: Stored = { week: week(), pattern: null, asksAboutAppointments: false, ...initial };
  const later: HeldResponse[] = [];
  let reads = 0;

  const read = (): MockResponse =>
    apiOk(
      place === SALON
        ? { days: stored.week }
        : {
            weeklyHours: stored.week,
            schedulePattern: stored.pattern,
            timeOff: [],
            appointments: [],
            todayDate: NOW.slice(0, 10),
            timezone: 'Europe/Chisinau',
          },
    );

  const routes: MockRoutes = {
    ...place.profile,
    [place.read]: () => (reads++ > 0 && later.length > 0 ? later.shift()!.respond() : read()),
    [place.save]: (_url, body) => {
      const sent = body as Record<string, unknown>;
      const next = sent[place.field] as Day[];
      const before = windowsOf(stored.week);
      if (before !== windowsOf(sent['seenHours'] as Day[]) && before !== windowsOf(next)) {
        return apiError(409, 'EDIT_CONFLICT');
      }
      if (stored.asksAboutAppointments && !sent['allowExistingAppointments']) {
        return apiError(409, 'SCHEDULE_CHANGE_HAS_APPOINTMENTS', 'Booked appointments', {
          dates: ['2026-12-17'],
          appointmentCount: 1,
          appointments: [],
        });
      }
      stored.week = next;
      return apiOk({ days: stored.week });
    },
    ...(place.savePattern && {
      [place.savePattern]: (_url, body) => {
        const { pattern, seenPattern } = body as {
          pattern: (Pattern & { patternType: string }) | null;
          seenPattern: Pattern | null;
        };
        const before = cycleOf(stored.pattern);
        if (before !== cycleOf(seenPattern) && before !== cycleOf(pattern)) {
          return apiError(409, 'EDIT_CONFLICT');
        }
        const { patternType: _patternType, ...cycle } = pattern ?? {};
        stored.pattern = pattern && (cycle as Pattern);
        return apiOk({ schedulePattern: stored.pattern });
      },
    }),
  };
  /** Holds the next read, which answers with what is stored now, or with `answer`. */
  const holdNextRead = (answer?: MockResponse): HeldResponse => {
    const held = holdResponse(answer ?? read());
    later.push(held);
    return held;
  };
  return { stored, routes, holdNextRead };
};
type Stored = { week: Day[]; pattern: Pattern | null; asksAboutAppointments: boolean };

/** Rows are Monday first, in the form and in the table. */
const THURSDAY = 3;
const FRIDAY = 4;
const endOf = (page: Page, index: number) =>
  page.getByTestId('hours-edit-day').nth(index).getByTestId('hours-end');
const rotationDay = (page: Page, index: number) => page.getByTestId('rotation-day').nth(index);

for (const place of [SALON, ...MASTERS]) {
  test.describe(`a week changed since it was shown, ${place.name}`, () => {
    test('is not put back: the form says so, and saves again once it is reloaded', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes } = backend(place);
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      const row = page.getByTestId(place.row);
      await expect(row.nth(FRIDAY)).toContainText('09:00 – 18:00');

      // Before the form is even open.
      stored.week = week({ friday: '19:00' });
      await page.getByTestId('hours-edit').click();
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('hours-reason').fill('Owner asked by phone');
      await page.getByTestId('hours-save').click();

      const banner = page.getByTestId('hours-stale');
      const save = page.getByTestId('hours-save');
      await expect(banner).toContainText(CONFLICT);
      await expect(save).toBeDisabled();
      expect(stored.week).toEqual(week({ friday: '19:00' }));
      // Said in the form alone, and no rule of the week was broken.
      await expect(page.getByTestId('hours-refusal')).toHaveCount(0);
      await expect(page.locator('.p-toast-message')).toHaveCount(0);

      await endOf(page, THURSDAY).fill('16:00');
      await page.getByTestId('hours-reason').fill('Owner asked');
      await expect(banner).toBeVisible();
      await expect(save).toBeDisabled();

      await page.getByTestId('hours-reload').click();
      await expect(banner).toHaveCount(0);
      await expect(endOf(page, FRIDAY)).toHaveValue('19:00');
      await expect(endOf(page, THURSDAY)).toHaveValue('18:00');
      // Nothing is typed into the fresh week yet; the reason alone is kept.
      await expect(save).toBeDisabled();
      await expect(page.getByTestId('hours-reason')).toHaveValue('Owner asked');

      await endOf(page, THURSDAY).fill('17:00');
      await save.click();
      await expect(page.getByTestId('hours-form')).toHaveCount(0);
      await expect(row.nth(THURSDAY)).toContainText('09:00 – 17:00');
      await expect(row.nth(FRIDAY)).toContainText('09:00 – 19:00');
      await expect
        .poll(() => mock.bodies[place.save])
        .toEqual([
          {
            [place.field]: week({ thursday: '17:00' }),
            seenHours: week(),
            reason: 'Owner asked by phone',
          },
          {
            [place.field]: week({ thursday: '17:00', friday: '19:00' }),
            seenHours: week({ friday: '19:00' }),
            reason: 'Owner asked',
          },
        ]);
    });

    test('stays in question when the reload fails, and can be reloaded again', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes, holdNextRead } = backend(place);
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      stored.week = week({ friday: '19:00' });
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('hours-save').click();
      const banner = page.getByTestId('hours-stale');
      const reload = page.getByTestId('hours-reload');
      await expect(banner).toBeVisible();

      const failed = holdNextRead(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await reload.click();
      await failed.requested;
      // What is typed now would be lost.
      await expect(reload).toBeDisabled();
      await expect(endOf(page, THURSDAY)).toHaveAttribute('readonly', '');
      await expect(page.getByTestId('hours-cancel')).toBeDisabled();
      await failed.release();

      await expect(page.locator('.p-toast-message')).toHaveCount(1);
      await expect(reload).toBeEnabled();
      await expect(banner).toBeVisible();
      await expect(endOf(page, THURSDAY)).toHaveValue('17:00');
      await expect(endOf(page, FRIDAY)).toHaveValue('18:00');
      await expect(page.getByTestId('hours-save')).toBeDisabled();

      // A reason that would hold the save back does so after the reload as well.
      const reason = page.getByTestId('hours-reason');
      await paste(reason, 'a'.repeat(501));
      await reload.click();
      await expect(endOf(page, FRIDAY)).toHaveValue('19:00');
      await expect(banner).toHaveCount(0);
      await endOf(page, THURSDAY).fill('17:00');
      await expectMarked(reason, TOO_LONG);
      await expect(page.getByTestId('hours-save')).toBeDisabled();
    });

    test('has the focus on «Перезавантажити», and then on the first field', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes, holdNextRead } = backend(place, { asksAboutAppointments: true });
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      await endOf(page, THURSDAY).fill('17:00');
      await expect(page.getByTestId('hours-save')).toBeEnabled();
      await page.getByTestId('hours-save').press('Enter');
      await expect(page.getByTestId('hours-conflict')).toBeVisible();
      const reload = page.getByTestId('hours-reload');

      // By the button of a question that goes as it is pressed.
      stored.week = week({ friday: '19:00' });
      await page.getByTestId('hours-confirm').press('Enter');
      await expect(reload).toBeFocused();

      const failed = holdNextRead(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await reload.press('Enter');
      await failed.requested;
      await failed.release();
      await expect(page.locator('.p-toast-message')).toHaveCount(1);
      await expect(reload).toBeEnabled();
      await expect(reload).toBeFocused();

      await reload.press('Enter');
      await expect(endOf(page, FRIDAY)).toHaveValue('19:00');
      await expect(page.getByTestId('hours-open').first()).toBeFocused();
    });

    test('is noticed too when it changes under the question about the Записи', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes } = backend(place, { asksAboutAppointments: true });
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('hours-save').click();
      const question = page.getByTestId('hours-conflict');
      await expect(question).toBeVisible();

      stored.week = week({ friday: '19:00' });
      await page.getByTestId('hours-confirm').click();
      await expect(page.getByTestId('hours-stale')).toBeVisible();
      await expect(question).toHaveCount(0);
      await page.getByTestId('hours-reload').click();
      await expect(endOf(page, FRIDAY)).toHaveValue('19:00');

      // With nothing changed in between it saves over the Записи, under the same week.
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('hours-save').click();
      await expect(question).toBeVisible();
      await page.getByTestId('hours-confirm').click();
      await expect(page.getByTestId('hours-form')).toHaveCount(0);

      const old = { [place.field]: week({ thursday: '17:00' }), seenHours: week() };
      const fresh = {
        [place.field]: week({ thursday: '17:00', friday: '19:00' }),
        seenHours: week({ friday: '19:00' }),
      };
      await expect
        .poll(() => mock.bodies[place.save])
        .toEqual([
          old,
          { ...old, allowExistingAppointments: true },
          fresh,
          { ...fresh, allowExistingAppointments: true },
        ]);
    });

    test('is named as it was read, however old its rows are', async ({ page, mockBackend }) => {
      // Three rows: a lunch break, one from before `isOpen`, and a window too short to be saved now.
      const legacy: Day[] = [
        {
          dayOfWeek: 1,
          isOpen: true,
          slots: [
            { start: '09:00', end: '13:00' },
            { start: '14:00', end: '18:00' },
          ],
        },
        { dayOfWeek: 2, slots: [{ start: '09:00', end: '18:00' }] },
        open(3, '09:00', '09:30'),
      ];
      const { routes } = backend(place, { week: legacy });
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      await page.getByTestId('hours-edit-day').nth(1).getByTestId('hours-open').check();
      await endOf(page, 2).fill('18:00');
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-form')).toHaveCount(0);

      // The next save is over the week the last one was answered with.
      await page.getByTestId('hours-edit').click();
      await endOf(page, 2).fill('17:00');
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-form')).toHaveCount(0);

      const corrected = (wednesday: string) => [
        closed(0),
        legacy[0],
        open(2),
        open(3, '09:00', wednesday),
        closed(4),
        closed(5),
        closed(6),
      ];
      await expect
        .poll(() => mock.bodies[place.save])
        .toEqual([
          { [place.field]: corrected('18:00'), seenHours: legacy },
          { [place.field]: corrected('17:00'), seenHours: corrected('18:00') },
        ]);
    });
  });
}

const TWO_OF_FOUR: Pattern = {
  anchorDate: '2026-12-07',
  cycleLength: 4,
  workingOffsets: [0, 1],
};
const THREE_OF_FIVE: Pattern = {
  anchorDate: '2026-12-08',
  cycleLength: 5,
  workingOffsets: [0, 1, 2],
};

for (const place of MASTERS) {
  test.describe(`a Ротація changed since it was shown, ${place.name}`, () => {
    for (const { what, shown, now } of [
      { what: 'changed', shown: TWO_OF_FOUR, now: THREE_OF_FIVE },
      { what: 'set', shown: null, now: THREE_OF_FIVE },
      { what: 'removed', shown: TWO_OF_FOUR, now: null },
    ]) {
      test(`${what}: the form says so, and saves again once it is reloaded`, async ({
        page,
        mockBackend,
      }) => {
        const { stored, routes } = backend(place, { pattern: shown });
        const mock = await mockBackend(ADMIN, routes);
        await signIn(page, ADMIN, place.path);
        await expect(page.getByTestId('rotation-summary')).toContainText(
          shown ? 'Цикл 4 дн.' : 'Ротації немає',
        );

        stored.pattern = now;
        await page.getByTestId('rotation-edit').click();
        await page.getByTestId('rotation-length').fill('3');
        await page.getByTestId('rotation-save').click();

        const banner = page.getByTestId('rotation-stale');
        const save = page.getByTestId('rotation-save');
        const remove = page.getByTestId('rotation-remove');
        await expect(banner).toContainText(CONFLICT);
        expect(stored.pattern).toEqual(now);
        await expect(page.locator('.p-toast-message')).toHaveCount(0);

        // Nothing typed takes it back.
        await rotationDay(page, 1).uncheck();
        await page.getByTestId('rotation-length').fill('6');
        await fillDay(page.getByTestId('rotation-anchor'), '2026-12-14');
        await page.getByTestId('rotation-reason').fill('Master asked');
        await expect(banner).toBeVisible();
        await expect(save).toBeDisabled();
        if (shown) {
          await expect(remove).toBeDisabled();
        }

        await page.getByTestId('rotation-reload').click();
        await expect(banner).toHaveCount(0);
        // Without a Ротація the form offers «2 через 2» from today, as it does when it opens.
        const { anchorDate, cycleLength, workingOffsets } = now ?? {
          ...TWO_OF_FOUR,
          anchorDate: '2026-12-10',
        };
        await expect(page.getByTestId('rotation-anchor')).toHaveValue(dayFirst(anchorDate));
        await expect(page.getByTestId('rotation-length')).toHaveValue(String(cycleLength));
        for (let offset = 0; offset < cycleLength; offset++) {
          await expect(rotationDay(page, offset)).toBeChecked({
            checked: workingOffsets.includes(offset),
          });
        }
        await expect(remove).toHaveCount(now ? 1 : 0);
        await expect(page.getByTestId('rotation-reason')).toHaveValue('Master asked');

        await page.getByTestId('rotation-length').fill('7');
        await save.click();
        await expect(page.getByTestId('rotation-form')).toHaveCount(0);
        await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 7 дн.');
        await expect
          .poll(() => mock.bodies[place.savePattern])
          .toEqual([
            {
              pattern: {
                patternType: 'CYCLE',
                ...(shown ?? { ...TWO_OF_FOUR, anchorDate: '2026-12-10' }),
                cycleLength: 3,
              },
              seenPattern: shown,
            },
            {
              pattern: { patternType: 'CYCLE', anchorDate, cycleLength: 7, workingOffsets },
              seenPattern: now,
              reason: 'Master asked',
            },
          ]);
      });
    }

    test('has the focus on «Перезавантажити», and then on the first field', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes } = backend(place, { pattern: TWO_OF_FOUR });
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('rotation-edit').click();
      stored.pattern = THREE_OF_FIVE;
      await page.getByTestId('rotation-remove').press('Enter');
      await expect(page.getByTestId('rotation-reload')).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(page.getByTestId('rotation-length')).toHaveValue('5');
      await expect(page.getByTestId('rotation-anchor')).toBeFocused();
    });

    test('is not removed either, and stays in question when the reload fails', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes, holdNextRead } = backend(place, { pattern: TWO_OF_FOUR });
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('rotation-edit').click();
      stored.pattern = THREE_OF_FIVE;
      const remove = page.getByTestId('rotation-remove');
      const reload = page.getByTestId('rotation-reload');
      await remove.click();
      await expect(page.getByTestId('rotation-stale')).toBeVisible();
      expect(stored.pattern).toEqual(THREE_OF_FIVE);

      const failed = holdNextRead(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await reload.click();
      await failed.requested;
      await expect(reload).toBeDisabled();
      await failed.release();
      await expect(page.locator('.p-toast-message')).toHaveCount(1);
      await expect(reload).toBeEnabled();
      await expect(page.getByTestId('rotation-length')).toHaveValue('4');
      await expect(remove).toBeDisabled();

      // A reason that would hold the change back does so after the reload as well.
      const reason = page.getByTestId('rotation-reason');
      await paste(reason, 'a'.repeat(501));
      await reload.click();
      await expect(page.getByTestId('rotation-length')).toHaveValue('5');
      await expectMarked(reason, TOO_LONG);
      await expect(page.getByTestId('rotation-save')).toBeDisabled();
      await expect(remove).toBeDisabled();
      await reason.fill('');
      await remove.click();
      await expect(page.getByTestId('rotation-form')).toHaveCount(0);
      await expect(page.getByTestId('rotation-summary')).toContainText('Ротації немає');
      await expect
        .poll(() => mock.bodies[place.savePattern])
        .toEqual([
          { pattern: null, seenPattern: TWO_OF_FOUR },
          { pattern: null, seenPattern: THREE_OF_FIVE },
        ]);
    });
  });

  test.describe(`the calendar read anew under an open form, ${place.name}`, () => {
    /** The first Friday of the grid. */
    const friday = (page: Page) =>
      page.getByTestId('calendar-day').nth(FRIDAY).getByTestId('calendar-day-hours');

    test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(NOW)));

    test('leaves the form with the week it was filled with, which then is not saved', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes } = backend(place);
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      stored.week = week({ friday: '16:00' });
      await page.getByTestId('calendar-next').click();
      await expect(page.getByTestId('calendar-month')).toContainText('січень 2027');
      await expect(friday(page)).toHaveText('09:00 – 16:00');

      await expect(endOf(page, FRIDAY)).toHaveValue('18:00');
      // Nothing was typed.
      await expect(page.getByTestId('hours-save')).toBeDisabled();
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-stale')).toBeVisible();
      expect(stored.week).toEqual(week({ friday: '16:00' }));
      await expect
        .poll(() => mock.bodies[place.save])
        .toEqual([{ [place.field]: week({ thursday: '17:00' }), seenHours: week() }]);

      await page.getByTestId('hours-reload').click();
      await expect(endOf(page, FRIDAY)).toHaveValue('16:00');
      await expect(page.getByTestId('calendar-month')).toContainText('січень 2027');
    });

    test('gives a waiting reload the month that was turned to meanwhile', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes, holdNextRead } = backend(place);
      await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      stored.week = week({ friday: '16:00' });
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-stale')).toBeVisible();

      const given = holdNextRead();
      await page.getByTestId('hours-reload').click();
      await given.requested;
      const turned = holdNextRead();
      await page.getByTestId('calendar-next').click();
      await turned.requested;
      await given.release();
      await expect(page.getByTestId('hours-reload')).toBeDisabled();
      await turned.release();

      await expect(page.getByTestId('hours-stale')).toHaveCount(0);
      await expect(endOf(page, FRIDAY)).toHaveValue('16:00');
      await expect(page.getByTestId('calendar-month')).toContainText('січень 2027');
      await expect(friday(page)).toHaveText('09:00 – 16:00');
      await expect(page.getByTestId('hours-cancel')).toBeEnabled();
    });

    test('reloads one form and leaves the other as it was filled and typed', async ({
      page,
      mockBackend,
    }) => {
      const { stored, routes } = backend(place, { pattern: TWO_OF_FOUR });
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, place.path);
      await page.getByTestId('hours-edit').click();
      await page.getByTestId('rotation-edit').click();
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('rotation-length').fill('6');
      stored.week = week({ friday: '16:00' });
      stored.pattern = THREE_OF_FIVE;

      await page.getByTestId('hours-save').click();
      await page.getByTestId('hours-reload').click();
      await expect(endOf(page, FRIDAY)).toHaveValue('16:00');
      await expect(page.getByTestId('rotation-length')).toHaveValue('6');

      // What it was filled with is no longer there, so it is refused in its turn.
      await page.getByTestId('rotation-save').click();
      await expect(page.getByTestId('rotation-stale')).toBeVisible();
      await expect
        .poll(() => mock.bodies[place.savePattern])
        .toEqual([
          {
            pattern: { patternType: 'CYCLE', ...TWO_OF_FOUR, cycleLength: 6 },
            seenPattern: TWO_OF_FOUR,
          },
        ]);
      await endOf(page, THURSDAY).fill('17:00');
      await page.getByTestId('rotation-reload').click();
      await expect(page.getByTestId('rotation-length')).toHaveValue('5');
      await expect(endOf(page, THURSDAY)).toHaveValue('17:00');
      await expect(page.getByTestId('hours-save')).toBeEnabled();
    });
  });
}
