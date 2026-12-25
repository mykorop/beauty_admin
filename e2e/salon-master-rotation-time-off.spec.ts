import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdAfterFirst,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { listenTo } from './fixtures/announcements';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { dayFirst, fillDay, openCalendar } from './fixtures/date-field';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { expectTimeOffFieldsNamed, TIME_OFF_WINDOW_HINT } from './fixtures/schedule-fields';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SCHEDULE = 'GET /admin/salons/s1/masters/m2/schedule';
const PATTERN = 'PUT /admin/salons/s1/masters/m2/schedule-pattern';
const HOURS = 'PUT /admin/salons/s1/masters/m2/hours';
const TIME_OFF = 'POST /admin/salons/s1/masters/m2/time-off';
const TAB = '/salons/s1/masters/m2/schedule';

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

const MASTER = {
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

const open = (dayOfWeek: number) => ({ dayOfWeek, isOpen: true, slots: [{ start: '09:00', end: '18:00' }] });
const closed = (dayOfWeek: number) => ({ dayOfWeek, isOpen: false, slots: [] });
/** The Салон and the Майстер both work Mon–Fri 09–18. */
const WEEK = [closed(0), open(1), open(2), open(3), open(4), open(5), closed(6)];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6].map(open);

const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

type Pattern = { anchorDate: string; cycleLength: number; workingOffsets: number[] };
type Group = Record<string, unknown> & { groupId: string };

/**
 * What the backend holds, so a read after a write shows the write. The calendar opens on the
 * current month, so dates are counted from the window it asks for: `from` is always a Monday, and
 * `day(7)` — the Monday of the grid's second week — is the venue's today.
 */
const backend = (
  initial: {
    pattern?: (day: (offset: number) => string) => Pattern;
    /** The Майстер's own week, when it is not that of his Салон. */
    week?: typeof WEEK;
    /** The Відсутності held, by their dates counted from the window read; `true` for the usual two. */
    timeOff?: boolean | ((day: (offset: number) => string) => Group[]);
    /** The venue's today, for a test that spells its dates out. */
    today?: string;
  } = {},
) => {
  const state = { from: '', reads: 0, pattern: null as Pattern | null, timeOff: null as Group[] | null };
  const day = (offset: number) => addDays(state.from, offset);

  const schedule = (url: URL): MockResponse => {
    state.from = url.searchParams.get('from') ?? '';
    state.reads += 1;
    if (state.reads === 1) {
      state.pattern = initial.pattern?.(day) ?? null;
    }
    if (typeof initial.timeOff === 'function') {
      state.timeOff ??= initial.timeOff(day);
    }
    state.timeOff ??= initial.timeOff
      ? [
          {
            groupId: 'g1',
            type: 'DAY_OFF',
            fromDate: day(8),
            toDate: day(9),
            slots: [],
            reason: 'Conference',
            createdAt: '2026-09-01T08:00:00.000Z',
          },
          {
            groupId: 'g2',
            type: 'CUSTOM_HOURS',
            fromDate: day(10),
            toDate: day(10),
            slots: [{ start: '12:00', end: '15:00' }],
            createdAt: '2026-09-01T08:00:00.000Z',
          },
        ]
      : [];
    return apiOk({
      weeklyHours: initial.week ?? WEEK,
      schedulePattern: state.pattern,
      timeOff: state.timeOff,
      appointments: [],
      todayDate: initial.today ?? day(7),
      timezone: 'Europe/Chisinau',
    });
  };

  const routes = (extra: MockRoutes = {}, salonOverrides = {}): MockRoutes => ({
    'GET /admin/me': ME,
    'GET /admin/salons/s1': apiOk(salon(salonOverrides)),
    'GET /admin/salons/s1/masters/m2': apiOk(MASTER),
    'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
    [SCHEDULE]: schedule,
    ...extra,
  });

  return { state, day, schedule, routes };
};

const MORNING: Group = {
  groupId: 'morning',
  type: 'CUSTOM_HOURS',
  fromDate: '2027-01-05',
  toDate: '2027-01-05',
  slots: [{ start: '06:00', end: '09:00' }],
  createdAt: '2026-12-01T08:00:00.000Z',
};
const VACATION: Group = {
  groupId: 'vacation',
  type: 'DAY_OFF',
  fromDate: '2027-01-10',
  toDate: '2027-01-20',
  slots: [],
  createdAt: '2026-12-01T08:00:00.000Z',
};

const datesOf = ({ fromDate, toDate, skippedDates }: Record<string, unknown>): string[] => {
  const dates: string[] = [];
  for (let date = String(fromDate); date <= String(toDate); date = addDays(date, 1)) {
    dates.push(date);
  }
  return dates.filter((date) => !(skippedDates as string[] | undefined)?.includes(date));
};

/**
 * Files a Відсутність as admin-api does: first refuses while one that `replaceGroupIds` does not name
 * stands on its dates, then while Записи stand there, and in the end leaves each replaced one its
 * other days. `booked` — the dates that hold a Запис.
 */
const filing =
  (state: { timeOff: Group[] | null }, booked: string[] = []) =>
  (_url: URL, body: unknown): MockResponse => {
    type Filed = Record<string, unknown> & { replaceGroupIds?: string[] };
    const { timeOff: asked } = body as { timeOff: Filed };
    const { replaceGroupIds = [], allowExistingAppointments, ...timeOff } = asked;
    const dates = datesOf(timeOff);
    const held = state.timeOff ?? [];
    const standing = held.filter((group) => datesOf(group).some((date) => dates.includes(date)));
    if (standing.some(({ groupId }) => !replaceGroupIds.includes(groupId))) {
      return apiError(409, 'TIME_OFF_OVERLAPS', 'Held by another absence', {
        dates: dates.filter((date) => standing.some((group) => datesOf(group).includes(date))),
        timeOff: standing,
      });
    }
    const inTheWay = dates.filter((date) => booked.includes(date));
    if (inTheWay.length > 0 && !allowExistingAppointments) {
      return apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked appointments in range', {
        dates: inTheWay,
        appointmentCount: inTheWay.length,
        appointments: [],
      });
    }
    const filed = { groupId: 'g9', slots: [], createdAt: '', ...timeOff };
    const left = held.flatMap((group) => {
      const lost = datesOf(group).filter((date) => dates.includes(date));
      if (lost.length === 0) {
        return [group];
      }
      return lost.length === datesOf(group).length
        ? []
        : [{ ...group, skippedDates: [...((group['skippedDates'] as string[]) ?? []), ...lost] }];
    });
    state.timeOff = [...left, filed];
    return { status: 201, body: apiOk(filed).body };
  };

/** The grid starts on a Monday; cell 7 is the Monday of its second week — today. */
const cell = (page: Page, index: number) => page.getByTestId('calendar-day').nth(index);
const rotationDay = (page: Page, index: number) => page.getByTestId('rotation-day').nth(index);
const row = (page: Page, index: number) => page.getByTestId('time-off-row').nth(index);
/** The class of a button that shows its request is on its way. */
const LOADING = /p-button-loading/;

test.describe('salon master Ротація', () => {
  test('sets a Ротація counted from today, and the calendar follows it', async ({ page, mockBackend }) => {
    const { day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({
        [PATTERN]: (_url, body) => {
          const { patternType: _patternType, ...pattern } = (body as { pattern: Pattern & { patternType: string } })
            .pattern;
          return apiOk({ schedulePattern: pattern });
        },
      }),
    );
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('rotation-summary')).toContainText('Ротації немає');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'OPEN');
    await page.getByTestId('rotation-edit').click();

    // Opens on «2 через 2» from the venue's today.
    await expect(page.getByTestId('rotation-anchor')).toHaveValue(dayFirst(day(7)));
    await expect(page.getByTestId('rotation-length')).toHaveValue('4');
    await expect(page.getByTestId('rotation-day')).toHaveCount(4);
    await expect(rotationDay(page, 1)).toBeChecked();
    await expect(rotationDay(page, 2)).not.toBeChecked();

    await page.getByTestId('rotation-length').fill('3');
    await expect(page.getByTestId('rotation-day')).toHaveCount(3);
    // A cycle that works every day is no Ротація: the domain refuses it, so the form does not send it.
    await rotationDay(page, 2).check();
    await expect(page.getByTestId('rotation-save')).toBeDisabled();
    await rotationDay(page, 2).uncheck();
    await page.getByTestId('rotation-reason').fill('Master asked by phone');
    await page.getByTestId('rotation-save').click();

    await expect(page.getByTestId('rotation-form')).toHaveCount(0);
    expect(mock.bodies[PATTERN]).toEqual([
      {
        pattern: { patternType: 'CYCLE', anchorDate: day(7), cycleLength: 3, workingOffsets: [0, 1] },
        seenPattern: null,
        reason: 'Master asked by phone',
      },
    ]);
    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 3 дн., робочі дні циклу: 1, 2');
    // Monday and Tuesday worked, Wednesday off by the cycle, Thursday worked again.
    await expect(cell(page, 8)).toHaveAttribute('data-status', 'OPEN');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'PATTERN_OFF');
    await expect(cell(page, 9).getByTestId('calendar-day-hours')).toHaveText('Вихідний за Ротацією');
    await expect(cell(page, 10)).toHaveAttribute('data-status', 'OPEN');
  });

  test('takes a cycle of 2 to 14 days, typed whole, and says so', async ({ page, mockBackend }) => {
    const { routes } = backend();
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('rotation-edit').click();
    const length = page.getByTestId('rotation-length');

    for (const typed of ['1', '15', '', '3,5', '3.000']) {
      await length.fill(typed);
      await expect(length, `typed «${typed}»`).toHaveAccessibleDescription(
        'Ціле число без крапки й коми, від 2 до 14.',
      );
      await expect(length).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByTestId('rotation-save')).toBeDisabled();
    }

    // The days marked before are still marked.
    await length.fill('14');
    await expect(page.getByTestId('rotation-day')).toHaveCount(14);
    await expect(rotationDay(page, 1)).toBeChecked();
    await expect(length).toHaveAccessibleName('Довжина циклу, днів');
    await expect(length).toHaveAccessibleDescription('');
    await expect(page.getByTestId('rotation-save')).toBeEnabled();
  });

  test('names the days of the cycle as one group, described by its rule', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = backend();
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('rotation-edit').click();

    for (const [language, name, hint] of [
      [
        'Русский',
        'Рабочие дни цикла',
        'День 1 — дата отсчёта. Нужен хотя бы один рабочий и хотя бы один выходной день. Ротация только убирает дни из недельных часов и никогда не открывает новых.',
      ],
      [
        'Română',
        'Zilele lucrătoare ale ciclului',
        'Ziua 1 este data de referință. Este nevoie de cel puțin o zi lucrătoare și cel puțin o zi liberă. Rotația doar scoate zile din orele săptămânale și nu deschide niciodată altele noi.',
      ],
      [
        'Українська',
        'Робочі дні циклу',
        'День 1 — дата відліку. Потрібен хоча б один робочий і хоча б один вихідний день. Ротація лише прибирає дні з тижневих годин і ніколи не відкриває нових.',
      ],
    ]) {
      await switchLanguage(page, language);
      const cycle = page.getByRole('group', { name, exact: true });
      await expect(cycle).toHaveAccessibleDescription(hint);
      await expect(cycle.getByRole('checkbox')).toHaveCount(4);
      await expect(cycle.getByRole('checkbox', { name: '1', exact: true })).toBeChecked();
    }
  });

  test('says what a cycle misses under the date or the days, and stores nothing of it', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('rotation-edit').click();
    const anchor = page.getByTestId('rotation-anchor');
    const save = page.getByTestId('rotation-save');
    const says = 'Вкажіть дату й позначте хоча б один робочий і один вихідний день.';
    await expectUnmarked(anchor);
    await expectUnmarked(rotationDay(page, 0));

    await fillDay(anchor, '');
    await expectMarked(anchor, says);
    await expect(anchor).toHaveAccessibleName('Дата відліку');
    await expectUnmarked(rotationDay(page, 0));
    await expect(save).toBeDisabled();
    // There is no such day: the text stays, to be put right.
    await fillDay(anchor, '2026-02-31');
    await expectMarked(anchor, 'Вкажіть наявну дату у вигляді 28.12.2026.');
    await expect(anchor).toHaveValue('31.02.2026');
    await expect(save).toBeDisabled();
    await fillDay(anchor, day(7));
    await expectUnmarked(anchor);

    // No day worked, then no day off.
    await rotationDay(page, 0).uncheck();
    await rotationDay(page, 1).uncheck();
    await expectMarked(rotationDay(page, 0), says);
    await expect(save).toBeDisabled();
    for (const index of [0, 1, 2, 3]) {
      await rotationDay(page, index).check();
    }
    for (const [language, text] of [
      ['Русский', 'Укажите дату и отметьте хотя бы один рабочий и один выходной день.'],
      ['Română', 'Indicați data și marcați cel puțin o zi lucrătoare și una liberă.'],
      ['Українська', says],
    ]) {
      await switchLanguage(page, language);
      await expectMarked(rotationDay(page, 3), text);
    }
    await expectUnmarked(anchor);
    await expect(save).toBeDisabled();

    await rotationDay(page, 3).uncheck();
    await expectUnmarked(rotationDay(page, 0));
    await expect(save).toBeEnabled();
  });

  // 26 December 2026 is a Saturday: the first two days of the cycle are the weekend.
  const weekend = { anchorDate: '2026-12-26', cycleLength: 7, workingOffsets: [0, 1] };
  const leavesNoDay =
    'З таким циклом у Майстра немає жодного робочого дня: усі робочі дні циклу випадають на неробочі дні тижня. Клієнт зможе записатися лише в Особливі години.';

  test('warns of a cycle that leaves no working day while it is typed, saves it, and goes on warning', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-25T09:00:00Z'));
    const { routes } = backend({ today: '2026-12-25' });
    const mock = await mockBackend(
      ADMIN,
      routes({
        [PATTERN]: (_url, body) =>
          apiOk({ schedulePattern: (body as { pattern: Pattern | null }).pattern }),
      }),
    );
    await signIn(page, ADMIN, TAB);
    const warning = page.getByTestId('rotation-no-day');
    const save = page.getByTestId('rotation-save');

    // «2 через 2» only loses some of its days to the weekend.
    await page.getByTestId('rotation-edit').click();
    await expect(rotationDay(page, 1)).toBeChecked();
    await expect(warning).toHaveCount(0);
    // The tab has loaded, not only the card around it: what is said from here on is the form's.
    const announcements = page.getByTestId('announcements');
    await expect(announcements).toHaveText('Дані завантажено.');
    const announced = await listenTo(announcements);

    await fillDay(page.getByTestId('rotation-anchor'), '2026-12-26');
    await page.getByTestId('rotation-length').fill('7');
    await expect(warning).toHaveText(leavesNoDay);
    await expect(save).toBeEnabled();
    await expect.poll(announced).toEqual([leavesNoDay]);
    // Another day of the same kind of cycle is no news; Monday is a day in common.
    await rotationDay(page, 0).uncheck();
    await expect(warning).toHaveText(leavesNoDay);
    await rotationDay(page, 0).check();
    await rotationDay(page, 2).check();
    await expect(warning).toHaveCount(0);
    await rotationDay(page, 2).uncheck();
    await expect(warning).toHaveText(leavesNoDay);
    await expect.poll(announced).toEqual([leavesNoDay, leavesNoDay]);

    // While a field breaks a rule, only that is said.
    await page.getByTestId('rotation-length').fill('');
    await expect(warning).toHaveCount(0);
    await page.getByTestId('rotation-length').fill('7');
    await expect(warning).toHaveText(leavesNoDay);

    await save.click();
    await expect(page.getByTestId('rotation-form')).toHaveCount(0);
    await expect
      .poll(() => mock.bodies[PATTERN])
      .toEqual([{ pattern: { patternType: 'CYCLE', ...weekend }, seenPattern: null }]);
    await expect(page.getByTestId('rotation-summary')).toContainText(
      'Цикл 7 дн., робочі дні циклу: 1, 2',
    );
    await expect(warning).toHaveText(leavesNoDay);
    for (const [language, text] of [
      [
        'Русский',
        'С таким циклом у Мастера нет ни одного рабочего дня: все рабочие дни цикла выпадают на нерабочие дни недели. Клиент сможет записаться только в Особые часы.',
      ],
      [
        'Română',
        'Cu un astfel de ciclu, Maestrul nu are nicio zi lucrătoare: toate zilele lucrătoare ale ciclului cad în zile în care nu se lucrează. Clientul se va putea programa doar în Orele speciale.',
      ],
      ['Українська', leavesNoDay],
    ]) {
      await switchLanguage(page, language);
      await expect(warning).toHaveText(text);
    }

    await page.getByTestId('rotation-edit').click();
    await page.getByTestId('rotation-remove').click();
    await expect(page.getByTestId('rotation-summary')).toContainText('Ротації немає');
    await expect(warning).toHaveCount(0);
  });

  test('warns of a stored cycle once the week no longer works its days, until it does again', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = backend({
      pattern: (day) => ({ anchorDate: day(7), cycleLength: 7, workingOffsets: [0, 1] }),
    });
    await mockBackend(
      ADMIN,
      routes({
        [HOURS]: (_url, body) => apiOk({ days: (body as { masterHours: unknown }).masterHours }),
      }),
    );
    await signIn(page, ADMIN, TAB);
    const warning = page.getByTestId('rotation-no-day');
    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 7 дн.');
    await expect(warning).toHaveCount(0);

    for (const { works, warnings } of [
      { works: false, warnings: 1 },
      { works: true, warnings: 0 },
    ]) {
      await page.getByTestId('hours-edit').click();
      // Monday and Tuesday.
      for (const index of [0, 1]) {
        await page.getByTestId('hours-open').nth(index).setChecked(works);
      }
      await page.getByTestId('hours-save').click();
      await expect(page.getByTestId('hours-form')).toHaveCount(0);
      await expect(warning).toHaveCount(warnings);
      if (!works) {
        await expect(page.getByTestId('announcements')).toHaveText(leavesNoDay);
      }
    }
  });

  test('warns when it is the Салон that is closed on the days of the cycle', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = backend({ pattern: () => weekend, week: EVERY_DAY });
    let salonWeek = WEEK;
    await mockBackend(
      ADMIN,
      routes({ 'GET /admin/salons/s1/hours': () => apiOk({ days: salonWeek }) }),
    );
    await signIn(page, ADMIN, TAB);
    const warning = page.getByTestId('rotation-no-day');
    await expect(warning).toHaveText(leavesNoDay);

    salonWeek = EVERY_DAY;
    await page.reload();
    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 7 дн.');
    await expect(warning).toHaveCount(0);
  });

  const quiet: {
    what: string;
    initial: Parameters<typeof backend>[0];
    extra?: MockRoutes;
    salonOverrides?: Record<string, unknown>;
  }[] = [
    {
      what: 'a cycle that loses only some days',
      initial: { pattern: () => ({ ...weekend, cycleLength: 4 }) },
    },
    {
      what: 'a week that has no working day of its own',
      initial: {
        pattern: () => weekend,
        week: EVERY_DAY.map(({ dayOfWeek }) => closed(dayOfWeek)),
      },
    },
    {
      what: 'a collaboration that has ended',
      initial: { pattern: () => weekend },
      extra: { 'GET /admin/salons/s1/masters/m2': apiOk({ ...MASTER, status: 'INACTIVE' }) },
    },
    {
      what: 'a Видалений salon',
      initial: { pattern: () => weekend },
      salonOverrides: { status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' },
    },
  ];
  for (const { what, initial, extra, salonOverrides } of quiet) {
    test(`does not warn of ${what}`, async ({ page, mockBackend }) => {
      const { routes } = backend(initial);
      await mockBackend(ADMIN, routes(extra, salonOverrides));
      await signIn(page, ADMIN, TAB);

      await expect(page.getByTestId('rotation-summary')).toContainText('робочі дні циклу: 1, 2');
      await expect(page.getByTestId('rotation-no-day')).toHaveCount(0);
    });
  }

  test('changes a stored Ротація and removes it with `pattern: null`', async ({ page, mockBackend }) => {
    const { day, routes } = backend({
      pattern: (day) => ({ anchorDate: day(7), cycleLength: 4, workingOffsets: [0, 1] }),
    });
    const mock = await mockBackend(ADMIN, routes({ [PATTERN]: apiOk({ schedulePattern: null }) }));
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 4 дн., робочі дні циклу: 1, 2');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'PATTERN_OFF');

    await page.getByTestId('rotation-edit').click();
    await expect(rotationDay(page, 0)).toBeChecked();
    await expect(rotationDay(page, 3)).not.toBeChecked();
    await page.getByTestId('rotation-reason').fill('Back to a plain week');
    await page.getByTestId('rotation-remove').click();

    await expect(page.getByTestId('rotation-form')).toHaveCount(0);
    expect(mock.bodies[PATTERN]).toEqual([
      {
        pattern: null,
        seenPattern: { anchorDate: day(7), cycleLength: 4, workingOffsets: [0, 1] },
        reason: 'Back to a plain week',
      },
    ]);
    await expect(page.getByTestId('rotation-summary')).toContainText('Ротації немає');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'OPEN');
  });

  const cycle = { anchorDate: '2026-12-07', cycleLength: 4, workingOffsets: [0, 1] };
  const plain = { pattern: null, summary: 'Ротації немає', wednesday: 'OPEN' };
  const rotating = {
    pattern: cycle,
    summary: 'Цикл 4 дн., робочі дні циклу: 1, 2',
    wednesday: 'PATTERN_OFF',
  };
  for (const { change, button, before, after } of [
    { change: 'set', button: 'rotation-save', before: plain, after: rotating },
    { change: 'removed', button: 'rotation-remove', before: rotating, after: plain },
  ]) {
    for (const first of ['save', 'month'] as const) {
      test(`keeps a Ротація ${change} while another month is read, the ${first} answered first`, async ({
        page,
        mockBackend,
      }) => {
        await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
        const { pattern } = before;
        const { schedule, routes } = backend(pattern ? { pattern: () => pattern } : {});
        const { held, respond } = holdAfterFirst(schedule);
        const saved = holdResponse(apiOk({ schedulePattern: after.pattern }));
        await mockBackend(ADMIN, routes({ [SCHEDULE]: respond, [PATTERN]: saved.respond }));
        await signIn(page, ADMIN, TAB);
        const month = page.getByTestId('calendar-month');

        await page.getByTestId('rotation-edit').click();
        await page.getByTestId('calendar-next').click();
        await expect.poll(() => held.length).toBe(1);
        await page.getByTestId(button).click();
        await saved.requested;

        if (first === 'save') {
          await saved.release();
          await expect(page.getByTestId('rotation-form')).toHaveCount(0);
          await expect(month).toContainText('грудень 2026');
          await held[0].release();
          await expect(month).toContainText('січень 2027');
        } else {
          await held[0].release();
          await expect(month).toContainText('січень 2027');
          await saved.release();
          await expect(page.getByTestId('rotation-form')).toHaveCount(0);
        }

        await expect(page.getByTestId('rotation-summary')).toContainText(after.summary);
        await expect(cell(page, 9)).toHaveAttribute('data-status', after.wednesday);
      });
    }
  }

  test('names the Записи a new Ротація leaves standing and stores it over them only once confirmed', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const { held, respond: refuse } = holdAfterFirst(() =>
      apiError(409, 'SCHEDULE_CHANGE_HAS_APPOINTMENTS', 'Booked appointments no longer fit', {
        dates: [day(9), day(10)],
        appointmentCount: 3,
        appointments: [],
      }),
    );
    const mock = await mockBackend(
      ADMIN,
      routes({
        [PATTERN]: (url, body) => {
          const { pattern, allowExistingAppointments } = body as {
            pattern: Pattern & { patternType: string };
            allowExistingAppointments?: boolean;
          };
          const { patternType: _patternType, ...stored } = pattern;
          return allowExistingAppointments ? apiOk({ schedulePattern: stored }) : refuse(url);
        },
      }),
    );
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('rotation-edit').click();
    await page.getByTestId('rotation-save').click();

    // Nothing is stored and nothing is cancelled: the form stays, and says what is in the way.
    await expect(page.getByTestId('rotation-conflict')).toContainText('поза робочим часом: 3');
    await expect(page.getByTestId('rotation-confirm')).toHaveText('Все одно зберегти');
    await expect(page.getByTestId('rotation-form')).toBeVisible();
    // Worded in the form, not also as a toast.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);

    // Enter in the reason is «Зберегти», not the confirmation: the question is asked again.
    const reason = page.getByTestId('rotation-reason');
    await reason.fill('Master asked');
    await reason.press('Enter');
    await expect.poll(() => held.length).toBe(1);
    // The first question goes with the press, so the one that is there next is the second.
    await expect(page.getByTestId('rotation-conflict')).toHaveCount(0);
    await held[0].release();
    await expect(page.getByTestId('rotation-conflict')).toBeVisible();

    // The reason is no part of the cycle the Записи were named for: the question stays while it is
    // typed, and is answered with it.
    await paste(reason, 'a'.repeat(501));
    await expectMarked(reason, 'Не більше 500 символів.');
    await expect(page.getByTestId('rotation-save')).toBeDisabled();
    await expect(page.getByTestId('rotation-confirm')).toBeDisabled();
    await reason.fill('Master asked by phone');
    await page.getByTestId('rotation-confirm').click();

    await expect(page.getByTestId('rotation-form')).toHaveCount(0);
    await expect(page.getByTestId('rotation-summary')).toContainText('Цикл 4 дн., робочі дні циклу: 1, 2');
    await expect(page.locator('.p-toast-message')).toContainText('Ротацію збережено.');
    const pattern = { patternType: 'CYCLE', anchorDate: day(7), cycleLength: 4, workingOffsets: [0, 1] };
    expect(mock.bodies[PATTERN]).toEqual([
      { pattern, seenPattern: null },
      { pattern, seenPattern: null, reason: 'Master asked' },
      {
        pattern,
        seenPattern: null,
        reason: 'Master asked by phone',
        allowExistingAppointments: true,
      },
    ]);
  });

  test('asks about the Записи anew once the Ротація they were named for has changed', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    await mockBackend(
      ADMIN,
      routes({
        [PATTERN]: apiError(409, 'SCHEDULE_CHANGE_HAS_APPOINTMENTS', 'Booked appointments', {
          dates: ['2026-10-12'],
          appointmentCount: 1,
          appointments: [],
        }),
      }),
    );
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('rotation-edit').click();

    const changes: [string, () => Promise<void>][] = [
      ['a day', () => rotationDay(page, 2).check()],
      ['the length', () => page.getByTestId('rotation-length').fill('5')],
      ['the date', () => fillDay(page.getByTestId('rotation-anchor'), day(8))],
    ];
    for (const [what, change] of changes) {
      await page.getByTestId('rotation-save').click();
      await expect(page.getByTestId('rotation-conflict'), `before ${what}`).toBeVisible();
      await change();
      await expect(page.getByTestId('rotation-conflict'), `after ${what}`).toHaveCount(0);
    }
  });
});

test.describe('salon master Відсутності', () => {
  test('lists them by period, with the type and the reason', async ({ page, mockBackend }) => {
    const { routes } = backend({ timeOff: true });
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('time-off-row')).toHaveCount(2);
    // Two dates, one row.
    await expect(row(page, 0).getByTestId('time-off-period')).toContainText('–');
    // Two days off in a row are a Відпустка, as the business app names them.
    await expect(row(page, 0).getByTestId('time-off-type')).toHaveText('Відпустка');
    await expect(row(page, 0).getByTestId('time-off-row-reason')).toHaveText('Conference');
    await expect(row(page, 1).getByTestId('time-off-type')).toContainText('Особливі години');
    await expect(row(page, 1).getByTestId('time-off-type')).toContainText('12:00 – 15:00');
    await expect(row(page, 1).getByTestId('time-off-row-reason')).toHaveText('—');

    await switchLanguage(page, 'Română');
    await expect(row(page, 0).getByTestId('time-off-type')).toHaveText('Concediu');
  });

  test('names a one-day Відпустка the business app filed a Відпустка, and a Вихідний beside it a Вихідний', async ({
    page,
    mockBackend,
  }) => {
    const absence = (groupId: string, date: string, rest = {}) => ({
      groupId,
      type: 'DAY_OFF',
      fromDate: date,
      toDate: date,
      slots: [],
      createdAt: '2026-09-01T08:00:00.000Z',
      ...rest,
    });
    const { routes } = backend({
      timeOff: (day) => [absence('g1', day(8), { isVacation: true }), absence('g2', day(9))],
    });
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('time-off-row')).toHaveCount(2);
    await expect(row(page, 0).getByTestId('time-off-type')).toHaveText('Відпустка');
    await expect(row(page, 1).getByTestId('time-off-type')).toHaveText('Вихідний');

    await switchLanguage(page, 'Română');
    await expect(row(page, 0).getByTestId('time-off-type')).toHaveText('Concediu');
    await expect(row(page, 1).getByTestId('time-off-type')).toHaveText('Zi liberă');
  });

  test('files a Відсутність over a range of dates, and the list and the calendar follow', async ({
    page,
    mockBackend,
  }) => {
    const { state, day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          const group = { groupId: 'g9', slots: [], createdAt: '2026-09-22T08:00:00.000Z', ...timeOff };
          state.timeOff = [group];
          return { status: 201, body: apiOk(group).body };
        },
      }),
    );
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('time-off-empty')).toBeVisible();
    await page.getByTestId('time-off-add').click();
    await expect(page.getByTestId('time-off-save')).toBeDisabled();
    // Only choices that differ in effect: a Заблокований проміжок would close whole days like the first.
    await expect(page.getByTestId('time-off-form').getByRole('radio')).toHaveCount(2);
    await expect(page.getByLabel('Вихідний або відпустка')).toBeChecked();
    await expect(page.getByLabel('Особливі години')).not.toBeChecked();

    await fillDay(page.getByTestId('time-off-from'), day(9));
    await fillDay(page.getByTestId('time-off-to'), day(8));
    await expect(page.getByTestId('time-off-issue')).toHaveText('Початок періоду має бути не пізніше за кінець.');
    await expect(page.getByTestId('time-off-save')).toBeDisabled();
    await fillDay(page.getByTestId('time-off-to'), day(10));
    await expect(page.getByTestId('time-off-issue')).toHaveCount(0);
    await page.getByTestId('time-off-reason').fill('Training');
    await page.getByTestId('time-off-audit-reason').fill('Owner asked by phone');
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    // The reason of the Відсутність travels with it; the top-level one is the Журнал's.
    expect(mock.bodies[TIME_OFF]).toEqual([
      {
        timeOff: { type: 'DAY_OFF', fromDate: day(9), toDate: day(10), reason: 'Training' },
        reason: 'Owner asked by phone',
      },
    ]);
    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
    await expect(row(page, 0).getByTestId('time-off-type')).toHaveText('Відпустка');
    await expect(row(page, 0).getByTestId('time-off-row-reason')).toHaveText('Training');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'DAY_OFF');
    await expect(cell(page, 10)).toHaveAttribute('data-status', 'DAY_OFF');
    await expect(cell(page, 11)).toHaveAttribute('data-status', 'OPEN');
  });

  test('says which date is missing once the other one is in, and nothing of an empty form', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('time-off-add').click();
    const from = page.getByTestId('time-off-from');
    const to = page.getByTestId('time-off-to');
    await expect(from).toBeVisible();
    await expect(page.getByTestId('time-off-issue')).toHaveCount(0);

    for (const [filled, empty] of [
      [from, to],
      [to, from],
    ]) {
      await fillDay(filled, day(8));
      await expectMarked(empty, 'Вкажіть обидві дати.');
      await expect(filled).not.toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByTestId('time-off-save')).toBeDisabled();
      await fillDay(filled, '');
      await expect(page.getByTestId('time-off-issue')).toHaveCount(0);
    }
  });

  test('says under a date left half-typed that it is none, and files the one put right', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({ [TIME_OFF]: { status: 201, body: apiOk({ groupId: 'g9', createdAt: '' }).body } }),
    );
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('time-off-add').click();
    const from = page.getByTestId('time-off-from');
    const to = page.getByTestId('time-off-to');
    const save = page.getByTestId('time-off-save');
    await fillDay(to, day(9));

    await from.fill('12.10.20');
    await expect(from).not.toHaveAccessibleDescription(/28\.12\.2026/);
    await from.press('Enter');

    for (const [language, text] of [
      ['Русский', 'Укажите существующую дату в виде 28.12.2026.'],
      ['Română', 'Indicați o dată existentă în forma 28.12.2026.'],
      ['Українська', 'Вкажіть наявну дату у вигляді 28.12.2026.'],
    ]) {
      await switchLanguage(page, language);
      await expectMarked(from, text);
    }
    await expect(from).toHaveAccessibleName('З дати');
    await expect(from).toHaveValue('12.10.20');
    await expect(to).not.toHaveAttribute('aria-invalid', 'true');
    await expect(save).toBeDisabled();

    // A day picked in the calendar takes the place of the text, and the error goes with it.
    await openCalendar(from);
    await page.keyboard.press('Enter');
    await expect(from).toHaveValue(/^\d\d\.\d\d\.\d{4}$/);
    await expect(from).not.toHaveAccessibleDescription(/28\.12\.2026/);
    await fillDay(from, day(8));
    await expectUnmarked(from);
    await save.click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[TIME_OFF]).toEqual([
      { timeOff: { type: 'DAY_OFF', fromDate: day(8), toDate: day(9) } },
    ]);
  });

  test('names the types and the times in the form of a Відсутність', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = backend();
    await mockBackend(ADMIN, routes());
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();

    await expectTimeOffFieldsNamed(page, 'inSalon');
  });

  test('says that особливі години take an hour at least, and files a window of one', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          return { status: 201, body: apiOk({ groupId: 'g9', createdAt: '', ...timeOff }).body };
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
    await fillDay(page.getByTestId('time-off-from'), day(8));
    await fillDay(page.getByTestId('time-off-to'), day(8));
    await page.getByTestId('time-off-start').fill('14:00');
    await page.getByTestId('time-off-end').fill('14:30');

    for (const [language, text] of [
      ['Русский', 'Окно должно длиться не менее 60 минут.'],
      ['Română', 'Intervalul trebuie să dureze cel puțin 60 de minute.'],
      ['Українська', 'Вікно має тривати щонайменше 60 хвилин.'],
    ]) {
      await switchLanguage(page, language);
      await expectMarked(
        page.getByTestId('time-off-end'),
        `${text} ${TIME_OFF_WINDOW_HINT[language]}`,
      );
    }
    await expectUnmarked(page.getByTestId('time-off-to'));
    await expect(page.getByTestId('time-off-save')).toBeDisabled();

    await page.getByTestId('time-off-end').fill('15:00');
    await page.getByTestId('time-off-save').click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[TIME_OFF]).toEqual([
      {
        timeOff: {
          type: 'CUSTOM_HOURS',
          fromDate: day(8),
          toDate: day(8),
          slots: [{ start: '14:00', end: '15:00' }],
        },
      },
    ]);
  });

  test('says that особливі години need a day the Майстер works, and files a day off on any', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          return {
            status: 201,
            body: apiOk({ groupId: 'g9', slots: [], createdAt: '', ...timeOff }).body,
          };
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const from = page.getByTestId('time-off-from');
    const to = page.getByTestId('time-off-to');
    const save = page.getByTestId('time-off-save');

    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
    const [friday, saturday, sunday] = [11, 12, 13].map(day);
    await fillDay(from, saturday);
    await fillDay(to, sunday);
    for (const [language, text] of [
      [
        'Русский',
        'Мастер не работает по недельным часам ни в один из выбранных дней. Особые часы можно задать только на рабочие дни недели.',
      ],
      [
        'Română',
        'Maestrul nu lucrează conform orelor săptămânale în niciuna dintre zilele alese. Orele speciale se pot adăuga doar pentru zilele lucrătoare din săptămână.',
      ],
      [
        'Українська',
        'Майстер не працює за тижнем у жоден із вибраних днів. Особливі години подаються лише на робочі дні тижня.',
      ],
    ]) {
      await switchLanguage(page, language);
      await expectMarked(from, text);
      await expectMarked(to, text);
    }
    await expect(save).toBeDisabled();

    await fillDay(from, friday);
    await expectUnmarked(from);
    await save.click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);

    await page.getByTestId('time-off-add').click();
    await fillDay(from, saturday);
    await fillDay(to, sunday);
    await save.click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[TIME_OFF]).toEqual([
      {
        timeOff: {
          type: 'CUSTOM_HOURS',
          fromDate: friday,
          toDate: sunday,
          slots: [{ start: '09:00', end: '13:00' }],
        },
      },
      { timeOff: { type: 'DAY_OFF', fromDate: saturday, toDate: sunday } },
    ]);
  });

  test('shows the month a Відсутність was filed in when it is not the one on screen', async ({
    page,
    mockBackend,
  }) => {
    const { state, day, routes } = backend();
    await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          const group = { groupId: 'g9', slots: [], createdAt: '', ...timeOff };
          state.timeOff = [group];
          return { status: 201, body: apiOk(group).body };
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    await expect(page.getByTestId('calendar-day').first()).toBeVisible();
    const shown = await page.getByTestId('calendar-month').textContent();
    const later = day(60);

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), later);
    await fillDay(page.getByTestId('time-off-to'), later);
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('calendar-month')).not.toHaveText(shown ?? '');
    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
    await expect(page.locator(`[data-date="${later}"]`)).toHaveAttribute('data-status', 'DAY_OFF');
  });

  test('names the Записи standing in the range and files over them only once confirmed', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const { held, respond: refuse } = holdAfterFirst(() =>
      apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked appointments in range', {
        dates: [day(9)],
        appointmentCount: 2,
        appointments: [],
      }),
    );
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          return timeOff['allowExistingAppointments']
            ? { status: 201, body: apiOk({ groupId: 'g9', slots: [], createdAt: '', ...timeOff }).body }
            : refuse(url);
        },
      }),
    );
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(8));
    await fillDay(page.getByTestId('time-off-to'), day(9));
    await page.getByTestId('time-off-save').click();

    // Nothing is cancelled and nothing is filed: the form stays, and says what is in the way.
    await expect(page.getByTestId('time-off-conflict')).toContainText('активні Записи: 2');
    await expect(page.getByTestId('time-off-form')).toBeVisible();

    // Enter in a reason is «Створити», not the confirmation: the question is asked again.
    const auditReason = page.getByTestId('time-off-audit-reason');
    await auditReason.fill('Owner asked');
    await auditReason.press('Enter');
    await expect.poll(() => held.length).toBe(1);
    // The first question goes with the press, so the one that is there next is the second.
    await expect(page.getByTestId('time-off-conflict')).toHaveCount(0);
    await held[0].release();
    await expect(page.getByTestId('time-off-conflict')).toBeVisible();

    // Neither reason changes the days the Записи were named for: the question stays while they are
    // typed, and is answered with both.
    await paste(auditReason, 'a'.repeat(501));
    await expectMarked(auditReason, 'Не більше 500 символів.');
    await expect(page.getByTestId('time-off-save')).toBeDisabled();
    await expect(page.getByTestId('time-off-confirm')).toBeDisabled();
    await page.getByTestId('time-off-reason').fill('Training');
    await auditReason.fill('Owner asked by phone');
    await page.getByTestId('time-off-confirm').click();

    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    const timeOff = { type: 'DAY_OFF', fromDate: day(8), toDate: day(9) };
    expect(mock.bodies[TIME_OFF]).toEqual([
      { timeOff },
      { timeOff, reason: 'Owner asked' },
      {
        timeOff: { ...timeOff, reason: 'Training', allowExistingAppointments: true },
        reason: 'Owner asked by phone',
      },
    ]);
  });

  test('names the Відсутність that stands on the dates, and replaces it only after «Замінити»', async ({
    page,
    mockBackend,
  }) => {
    const { state, routes } = backend({ today: '2026-12-24', timeOff: () => [MORNING] });
    const mock = await mockBackend(ADMIN, routes({ [TIME_OFF]: filing(state) }));
    await signIn(page, ADMIN, TAB);
    const question = page.getByTestId('time-off-overlap-conflict');
    const fileFifth = async () => {
      await page.getByTestId('time-off-add').click();
      await fillDay(page.getByTestId('time-off-from'), '2027-01-05');
      await fillDay(page.getByTestId('time-off-to'), '2027-01-05');
      await page.getByTestId('time-off-save').click();
    };

    await fileFifth();
    await expect(question).toBeVisible();
    // Asked in the form, not also told as a toast, and the Записи are not asked about yet.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);
    await expect(page.getByTestId('time-off-conflict')).toHaveCount(0);
    for (const [language, text, button] of [
      [
        'Русский',
        'На эти дни уже подано: Особые часы 06:00 – 09:00, 5 янв. 2027 г. На общих днях (5 янв. 2027 г.) останется только новое Отсутствие. Заменённое не вернётся, даже если его удалить.',
        'Заменить',
      ],
      [
        'Română',
        'Pentru aceste zile există deja: Ore speciale 06:00 – 09:00, 5 ian. 2027. În zilele comune (5 ian. 2027) rămâne doar noua Absență. Ce a fost înlocuit nu revine, nici dacă o ștergeți.',
        'Înlocuiește',
      ],
      [
        'Українська',
        'На ці дні вже подано: Особливі години 06:00 – 09:00, 5 січ. 2027 р. На спільних днях (5 січ. 2027 р.) лишиться тільки нова Відсутність. Замінене не повернеться, навіть якщо її видалити.',
        'Замінити',
      ],
    ]) {
      await switchLanguage(page, language);
      await expect(question.locator('p')).toHaveText(text);
      await expect(page.getByTestId('time-off-overlap-confirm')).toHaveText(button);
    }

    // Leaving the question leaves what stands there.
    await page.getByTestId('time-off-cancel').click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    await expect(page.getByTestId('time-off-type')).toContainText('Особливі години');

    await fileFifth();
    await page.getByTestId('time-off-overlap-confirm').click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    await expect(page.getByTestId('time-off-type')).toHaveText('Вихідний');
    const timeOff = { type: 'DAY_OFF', fromDate: '2027-01-05', toDate: '2027-01-05' };
    expect(mock.bodies[TIME_OFF]).toEqual([
      { timeOff },
      { timeOff },
      { timeOff: { ...timeOff, replaceGroupIds: ['morning'] } },
    ]);
  });

  test('asks about the Записи after the Відсутність it replaces, and keeps the first answer', async ({
    page,
    mockBackend,
  }) => {
    const { state, routes } = backend({ today: '2026-12-24', timeOff: () => [VACATION] });
    const mock = await mockBackend(ADMIN, routes({ [TIME_OFF]: filing(state, ['2027-01-15']) }));
    await signIn(page, ADMIN, TAB);
    const overlap = page.getByTestId('time-off-overlap-conflict');
    const appointments = page.getByTestId('time-off-conflict');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-01-15');
    await fillDay(page.getByTestId('time-off-to'), '2027-01-15');
    await page.getByTestId('time-off-save').click();
    await expect(overlap).toContainText('Відпустка, 10 січ. 2027 р. – 20 січ. 2027 р. На спільних');
    await expect(appointments).toHaveCount(0);

    await page.getByTestId('time-off-overlap-confirm').click();
    await expect(appointments).toContainText('активні Записи: 1 (15 січ. 2027 р.)');
    await expect(overlap).toHaveCount(0);
    expect(state.timeOff).toEqual([VACATION]);

    // «Створити» confirms no Записи: they are asked about again, and the first answer still holds.
    await page.getByTestId('time-off-save').click();
    await expect.poll(() => mock.bodies[TIME_OFF]?.length).toBe(3);
    await expect(appointments).toBeVisible();
    await expect(overlap).toHaveCount(0);

    await page.getByTestId('time-off-confirm').click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    // The older one keeps its other days.
    await expect(row(page, 0).getByTestId('time-off-skipped')).toHaveText('крім: 15 січ. 2027 р.');
    await expect(row(page, 1).getByTestId('time-off-type')).toHaveText('Вихідний');
    const timeOff = { type: 'DAY_OFF', fromDate: '2027-01-15', toDate: '2027-01-15' };
    const replaceGroupIds = ['vacation'];
    expect(mock.bodies[TIME_OFF]).toEqual([
      { timeOff },
      { timeOff: { ...timeOff, replaceGroupIds } },
      { timeOff: { ...timeOff, replaceGroupIds } },
      { timeOff: { ...timeOff, replaceGroupIds, allowExistingAppointments: true } },
    ]);
  });

  test('asks again about a Відсутність filed after the question, and with both answers given sends both', async ({
    page,
    mockBackend,
  }) => {
    const { state, routes } = backend({ today: '2026-12-24', timeOff: () => [VACATION] });
    const file = filing(state, ['2027-01-15']);
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (url, body) => {
          // Somebody else files one just before the repeat that confirms the Записи.
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          if (timeOff['allowExistingAppointments'] && state.timeOff?.length === 1) {
            state.timeOff = [MORNING, VACATION];
          }
          return file(url, body);
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const overlap = page.getByTestId('time-off-overlap-conflict');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-01-05');
    await fillDay(page.getByTestId('time-off-to'), '2027-01-15');
    await page.getByTestId('time-off-save').click();
    await expect(overlap).toContainText('вже подано: Відпустка, 10 січ.');
    await page.getByTestId('time-off-overlap-confirm').click();
    await page.getByTestId('time-off-confirm').click();

    await expect(overlap).toContainText(
      'вже подано: Особливі години 06:00 – 09:00, 5 січ. 2027 р.; Відпустка, 10 січ. 2027 р. – 20 січ. 2027 р. На спільних',
    );
    await page.getByTestId('time-off-overlap-confirm').click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[TIME_OFF]?.at(-1)).toEqual({
      timeOff: {
        type: 'DAY_OFF',
        fromDate: '2027-01-05',
        toDate: '2027-01-15',
        replaceGroupIds: ['morning', 'vacation'],
        allowExistingAppointments: true,
      },
    });
  });

  test('takes no answer about what it replaces over to other dates or to a form opened anew', async ({
    page,
    mockBackend,
  }) => {
    const { state, routes } = backend({ today: '2026-12-24', timeOff: () => [VACATION] });
    const mock = await mockBackend(ADMIN, routes({ [TIME_OFF]: filing(state, ['2027-01-15']) }));
    await signIn(page, ADMIN, TAB);
    const overlap = page.getByTestId('time-off-overlap-conflict');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-01-15');
    await fillDay(page.getByTestId('time-off-to'), '2027-01-15');
    await page.getByTestId('time-off-save').click();
    await page.getByTestId('time-off-overlap-confirm').click();
    await expect(page.getByTestId('time-off-conflict')).toBeVisible();

    // The Відпустка was agreed to for one day: a longer Відсутність asks about it anew.
    await fillDay(page.getByTestId('time-off-to'), '2027-01-16');
    await expect(page.getByTestId('time-off-conflict')).toHaveCount(0);
    await page.getByTestId('time-off-save').click();
    await expect(overlap).toContainText('(15 січ. 2027 р., 16 січ. 2027 р.)');
    const timeOff = { type: 'DAY_OFF', fromDate: '2027-01-15', toDate: '2027-01-16' };
    expect(mock.bodies[TIME_OFF]?.at(-1)).toEqual({ timeOff });
    await fillDay(page.getByTestId('time-off-from'), '2027-01-16');
    await expect(overlap).toHaveCount(0);

    // The same dates in a form that was left after the answer and opened again.
    await fillDay(page.getByTestId('time-off-from'), '2027-01-15');
    await page.getByTestId('time-off-save').click();
    await page.getByTestId('time-off-overlap-confirm').click();
    await expect(page.getByTestId('time-off-conflict')).toBeVisible();
    await page.getByTestId('time-off-cancel').click();
    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-01-15');
    await fillDay(page.getByTestId('time-off-to'), '2027-01-16');
    await page.getByTestId('time-off-save').click();
    await expect(overlap).toBeVisible();
    expect(mock.bodies[TIME_OFF]?.at(-1)).toEqual({ timeOff });
  });

  test('says over the Записи that особливі години take new ones within the window, a Вихідний and a Відпустка none', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          return timeOff['allowExistingAppointments']
            ? { status: 201, body: apiOk({ groupId: 'g9', createdAt: '', ...timeOff }).body }
            : apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked appointments in range', {
                dates: ['2026-10-12'],
                appointmentCount: 1,
                appointments: [],
              });
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const question = page.getByTestId('time-off-conflict');
    const save = page.getByTestId('time-off-save');
    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(8));

    for (const { language, hours, dayOff } of [
      {
        language: 'Русский',
        hours:
          'Вне этого окна уже есть активные Записи: 1 (12 окт. 2026 г.). Особые часы ничего не отменяют — эти Записи останутся. Новые Записи Клиенты смогут создать на эти дни только в пределах окна.',
        dayOff:
          'В этом периоде уже есть активные Записи: 1 (12 окт. 2026 г.). Отсутствие ничего не отменяет — Записи останутся, новых на эти дни не будет.',
      },
      {
        language: 'Română',
        hours:
          'În afara acestui interval există deja Programări active: 1 (12 oct. 2026). Orele speciale nu anulează nimic — aceste Programări rămân. Clienții vor putea face Programări noi în aceste zile doar în limitele intervalului.',
        dayOff:
          'În această perioadă există deja Programări active: 1 (12 oct. 2026). Absența nu anulează nimic — Programările rămân, iar altele noi în aceste zile nu vor fi.',
      },
      {
        language: 'Українська',
        hours:
          'Поза цим вікном уже є активні Записи: 1 (12 жовт. 2026 р.). Особливі години нічого не скасовують — ці Записи лишаться. Нові Записи Клієнти зможуть створити на ці дні лише в межах вікна.',
        dayOff:
          'У цьому періоді вже є активні Записи: 1 (12 жовт. 2026 р.). Відсутність нічого не скасовує — Записи лишаться, нових на ці дні не буде.',
      },
    ]) {
      await switchLanguage(page, language);
      // A Вихідний, then a Відпустка: both close their days.
      await page.getByTestId('time-off-type-DAY_OFF').check();
      for (const last of [day(8), day(9)]) {
        await fillDay(page.getByTestId('time-off-to'), last);
        await expect(question).toHaveCount(0);
        await save.click();
        await expect(question).toContainText(dayOff);
      }
      await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
      await expect(question).toHaveCount(0);
      await save.click();
      await expect(question).toContainText(hours);
    }

    await page.getByTestId('time-off-confirm').click();
    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    expect(mock.bodies[TIME_OFF]?.at(-1)).toEqual({
      timeOff: {
        type: 'CUSTOM_HOURS',
        fromDate: day(8),
        toDate: day(9),
        slots: [{ start: '09:00', end: '13:00' }],
        allowExistingAppointments: true,
      },
    });
  });

  test('asks over the Записи about the type that was sent: another cannot be chosen before the answer', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const refusal = holdResponse(
      apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked appointments in range', {
        dates: ['2026-10-12'],
        appointmentCount: 1,
        appointments: [],
      }),
    );
    await mockBackend(ADMIN, routes({ [TIME_OFF]: refusal.respond }));
    await signIn(page, ADMIN, TAB);
    const save = page.getByTestId('time-off-save');
    const customHours = page.getByTestId('time-off-type-CUSTOM_HOURS');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(8));
    await fillDay(page.getByTestId('time-off-to'), day(8));
    await customHours.check();
    await save.click();
    await refusal.requested;
    await expect(save).toBeDisabled();
    await page.getByTestId('time-off-type-DAY_OFF').click();
    await expect(customHours).toBeChecked();

    await refusal.release();
    await expect(page.getByTestId('time-off-conflict')).toContainText(
      'Поза цим вікном уже є активні Записи: 1 (12 жовт. 2026 р.).',
    );
    await expect(customHours).toBeChecked();
  });

  test('asks about the Записи anew once the dates, the type or the hours they were named for have changed', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: apiError(409, 'TIME_OFF_HAS_APPOINTMENTS', 'Booked appointments in range', {
          dates: ['2026-10-12'],
          appointmentCount: 1,
          appointments: [],
        }),
      }),
    );
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(8));
    await fillDay(page.getByTestId('time-off-to'), day(9));

    const changes: [string, () => Promise<void>][] = [
      ['the first date', () => fillDay(page.getByTestId('time-off-from'), day(9))],
      ['the last date', () => fillDay(page.getByTestId('time-off-to'), day(10))],
      ['the type', () => page.getByTestId('time-off-type-CUSTOM_HOURS').check()],
      ['the start', () => page.getByTestId('time-off-start').fill('10:00')],
      ['the end', () => page.getByTestId('time-off-end').fill('14:00')],
    ];
    for (const [what, change] of changes) {
      await page.getByTestId('time-off-save').click();
      await expect(page.getByTestId('time-off-conflict'), `before ${what}`).toBeVisible();
      await change();
      await expect(page.getByTestId('time-off-conflict'), `after ${what}`).toHaveCount(0);
    }
  });

  test('words особливі години outside the Години роботи Салону, and keeps the form as typed', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend();
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: apiError(400, 'MASTER_HOURS_OUTSIDE_SALON_HOURS', 'Monday 08:00-12:00 is outside', {
          dayOfWeek: 1,
          outsideSlot: { start: '08:00', end: '12:00' },
          salonSlots: [{ start: '09:00', end: '18:00' }],
        }),
      }),
    );
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('time-off-add').click();
    await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
    await fillDay(page.getByTestId('time-off-from'), day(14));
    await fillDay(page.getByTestId('time-off-to'), day(14));
    await page.getByTestId('time-off-start').fill('12:00');
    await page.getByTestId('time-off-end').fill('08:00');
    await expect(page.getByTestId('time-off-issue')).toHaveText('Початок вікна має бути раніше за кінець.');
    await page.getByTestId('time-off-start').fill('08:00');
    await page.getByTestId('time-off-end').fill('12:00');
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-refusal')).toHaveText(
      'Понеділок: 08:00 – 12:00 виходить за Години роботи Салону (09:00 – 18:00).',
    );
    expect(mock.bodies[TIME_OFF]).toEqual([
      {
        timeOff: {
          type: 'CUSTOM_HOURS',
          fromDate: day(14),
          toDate: day(14),
          slots: [{ start: '08:00', end: '12:00' }],
        },
      },
    ]);
    await expect(page.getByTestId('time-off-start')).toHaveValue('08:00');

    // A reason mends nothing in the hours: what is wrong with them stays in sight.
    await page.getByTestId('time-off-reason').fill('Training');
    await page.getByTestId('time-off-audit-reason').fill('Owner asked by phone');
    await expect(page.getByTestId('time-off-refusal')).toBeVisible();
  });

  test('names in the form the last day a Відсутність may end on, and files one that ends on it', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = backend({ today: '2026-12-24' });
    const mock = await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: { toDate: string } };
          return timeOff.toDate > '2027-12-24'
            ? apiError(400, 'BOOKING_DATE_TOO_FAR', 'Date is too far ahead', {
                maxDate: '2027-12-24',
                maxForwardDays: 365,
              })
            : {
                status: 201,
                body: apiOk({ groupId: 'g9', slots: [], createdAt: '', ...timeOff }).body,
              };
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const refusal = page.getByTestId('time-off-refusal');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-12-20');
    await fillDay(page.getByTestId('time-off-to'), '2027-12-30');
    await page.getByTestId('time-off-save').click();

    await expect(refusal).toHaveText('Період має закінчитися до 24 груд. 2027 р. включно.');
    // Worded in the form, not also as a toast.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);
    await switchLanguage(page, 'Русский');
    await expect(refusal).toHaveText('Период должен закончиться до 24 дек. 2027 г. включительно.');
    await switchLanguage(page, 'Română');
    await expect(refusal).toHaveText(
      'Perioada trebuie să se încheie până la 24 dec. 2027 inclusiv.',
    );

    // The reasons have no part in it; the date does.
    await page.getByTestId('time-off-reason').fill('Training');
    await page.getByTestId('time-off-audit-reason').fill('Owner asked by phone');
    await expect(refusal).toBeVisible();
    await fillDay(page.getByTestId('time-off-to'), '2027-12-24');
    await expect(refusal).toHaveCount(0);
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-form')).toHaveCount(0);
    const timeOff = { type: 'DAY_OFF', fromDate: '2027-12-20' };
    expect(mock.bodies[TIME_OFF]).toEqual([
      { timeOff: { ...timeOff, toDate: '2027-12-30' } },
      {
        timeOff: { ...timeOff, toDate: '2027-12-24', reason: 'Training' },
        reason: 'Owner asked by phone',
      },
    ]);
  });

  test('says in the form that a date is too far even when the answer names no last day', async ({
    page,
    mockBackend,
  }) => {
    const { routes } = backend({ today: '2026-12-24' });
    await mockBackend(ADMIN, routes({ [TIME_OFF]: apiError(400, 'BOOKING_DATE_TOO_FAR') }));
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), '2027-12-20');
    await fillDay(page.getByTestId('time-off-to'), '2027-12-30');
    await page.getByTestId('time-off-save').click();

    await expect(page.getByTestId('time-off-refusal')).toHaveText(
      'Дата надто далека: можна щонайбільше на рік уперед.',
    );
    await expect(page.locator('.p-toast-message')).toHaveCount(0);

    // Dates the form refuses by itself: its sentence takes the place of the answer's.
    await expect(page.getByTestId('time-off-issue')).toHaveCount(0);
    await fillDay(page.getByTestId('time-off-to'), '2027-12-19');
    await expect(page.getByTestId('time-off-issue')).toHaveText(
      'Початок періоду має бути не пізніше за кінець.',
    );
    await expect(page.getByTestId('time-off-refusal')).toHaveCount(0);
  });

  test('removes the whole group after a confirmation', async ({ page, mockBackend }) => {
    const { state, routes } = backend({ timeOff: true });
    const REMOVE = 'DELETE /admin/salons/s1/masters/m2/time-off/g1';
    const mock = await mockBackend(
      ADMIN,
      routes({
        [REMOVE]: () => {
          state.timeOff = (state.timeOff ?? []).filter((group) => group.groupId !== 'g1');
          return apiOk({ removed: true, groupId: 'g1' });
        },
      }),
    );
    await signIn(page, ADMIN, TAB);

    await expect(cell(page, 8)).toHaveAttribute('data-status', 'DAY_OFF');
    await row(page, 0).getByTestId('time-off-remove').click();
    await expect(row(page, 0)).toContainText(
      'Зникнуть усі дати цього періоду. Ці дні знову стануть доступними для Записів.',
    );
    // Asking is not removing.
    expect(mock.bodies[REMOVE]).toBeUndefined();
    await row(page, 0).getByTestId('time-off-remove-cancel').click();
    await row(page, 0).getByTestId('time-off-remove').click();
    await row(page, 0).getByTestId('time-off-remove-reason').fill('Filed by mistake');
    await row(page, 0).getByTestId('time-off-remove-confirm').click();

    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
    expect(mock.bodies[REMOVE]).toEqual([{ reason: 'Filed by mistake' }]);
    await expect(row(page, 0).getByTestId('time-off-type')).toContainText('Особливі години');
    // Both dates of the group are worked again.
    await expect(cell(page, 8)).toHaveAttribute('data-status', 'OPEN');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'OPEN');
  });

  test('removes one Відсутність at a time: until the answer no other can be asked about or added', async ({
    page,
    mockBackend,
  }) => {
    const { state, routes } = backend({ timeOff: true });
    const removal = holdResponse(apiOk({ removed: true, groupId: 'g1' }));
    await mockBackend(
      ADMIN,
      routes({
        'DELETE /admin/salons/s1/masters/m2/time-off/g1': () => {
          state.timeOff = (state.timeOff ?? []).filter((group) => group.groupId !== 'g1');
          return removal.respond();
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const add = page.getByTestId('time-off-add');

    await row(page, 0).getByTestId('time-off-remove').click();
    await row(page, 0).getByTestId('time-off-remove-confirm').click();
    await removal.requested;

    await expect(row(page, 0).getByTestId('time-off-remove-confirm')).toHaveClass(LOADING);
    await expect(row(page, 0).getByTestId('time-off-remove-cancel')).toBeDisabled();
    await expect(row(page, 1).getByTestId('time-off-remove')).toBeDisabled();
    await expect(add).toBeDisabled();

    await removal.release();
    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
    await expect(add).toBeEnabled();
    await row(page, 0).getByTestId('time-off-remove').click();
    await expect(row(page, 0).getByTestId('time-off-remove-reason')).toBeEditable();
  });

  test('shows a removal on its own row, not in the open form of another Відсутність', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend({ timeOff: true });
    const removal = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await mockBackend(
      ADMIN,
      routes({ 'DELETE /admin/salons/s1/masters/m2/time-off/g1': removal.respond }),
    );
    await signIn(page, ADMIN, TAB);
    const save = page.getByTestId('time-off-save');
    const reason = page.getByTestId('time-off-reason');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(14));
    await fillDay(page.getByTestId('time-off-to'), day(14));
    await row(page, 0).getByTestId('time-off-remove').click();
    await row(page, 0).getByTestId('time-off-remove-confirm').click();
    await removal.requested;

    await expect(row(page, 0).getByTestId('time-off-remove-confirm')).toHaveClass(LOADING);
    await expect(save).toBeDisabled();
    await expect(save).not.toHaveClass(LOADING);
    await expect(page.getByTestId('time-off-cancel')).toBeEnabled();
    await reason.fill('Concediu');

    await removal.release();
    await expect(row(page, 0).getByTestId('time-off-remove')).toBeEnabled();
    await expect(save).toBeEnabled();
    await expect(reason).toHaveValue('Concediu');
  });

  test('starts no removal while a Відсутність is being filed, and keeps the question already asked', async ({
    page,
    mockBackend,
  }) => {
    const { state, day, routes } = backend({ timeOff: true });
    const filed = holdResponse(apiOk({}));
    await mockBackend(
      ADMIN,
      routes({
        [TIME_OFF]: (_url, body) => {
          const { timeOff } = body as { timeOff: Record<string, unknown> };
          state.timeOff = [...(state.timeOff ?? []), { groupId: 'g9', slots: [], ...timeOff }];
          return filed.respond();
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const save = page.getByTestId('time-off-save');
    const confirm = row(page, 0).getByTestId('time-off-remove-confirm');
    const reason = row(page, 0).getByTestId('time-off-remove-reason');

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(14));
    await fillDay(page.getByTestId('time-off-to'), day(14));
    await row(page, 0).getByTestId('time-off-remove').click();
    await reason.fill('Filed by mistake');
    await save.click();
    await filed.requested;

    await expect(save).toHaveClass(LOADING);
    await expect(confirm).toBeDisabled();
    await expect(confirm).not.toHaveClass(LOADING);
    await expect(row(page, 1).getByTestId('time-off-remove')).toBeDisabled();

    await filed.release();
    // The list has been read again.
    await expect(page.getByTestId('time-off-row')).toHaveCount(3);
    await expect(confirm).toBeEnabled();
    await expect(reason).toHaveValue('Filed by mistake');
    await expect(row(page, 1).getByTestId('time-off-remove')).toBeEnabled();
  });

  test('removed while another month is read, still ends on the month asked for', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    const { state, schedule, routes } = backend({ timeOff: true });
    const { held, respond } = holdAfterFirst(schedule);
    await mockBackend(
      ADMIN,
      routes({
        [SCHEDULE]: respond,
        'DELETE /admin/salons/s1/masters/m2/time-off/g1': () => {
          state.timeOff = (state.timeOff ?? []).filter((group) => group.groupId !== 'g1');
          return apiOk({ removed: true, groupId: 'g1' });
        },
      }),
    );
    await signIn(page, ADMIN, TAB);
    const month = page.getByTestId('calendar-month');

    await page.getByTestId('calendar-next').click();
    await expect.poll(() => held.length).toBe(1);
    await row(page, 0).getByTestId('time-off-remove').click();
    await row(page, 0).getByTestId('time-off-remove-confirm').click();

    // January again: its first read may have begun before the removal.
    await expect.poll(() => held.length).toBe(2);
    await expect(page.getByTestId('calendar-loading')).toHaveText('Завантаження: січень 2027 р.');
    await held[1].release();
    await expect(month).toContainText('січень 2027');
    await held[0].release();
    await expect(month).toContainText('січень 2027');
    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
  });

  test('cuts neither the reason of a Відсутність nor that of its removal, and sends no longer one', async ({
    page,
    mockBackend,
  }) => {
    const { day, routes } = backend({ timeOff: true });
    const REMOVE = 'DELETE /admin/salons/s1/masters/m2/time-off/g1';
    const mock = await mockBackend(
      ADMIN,
      routes({ [REMOVE]: apiError(500, 'INTERNAL_SERVER_ERROR') }),
    );
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('time-off-add').click();
    await fillDay(page.getByTestId('time-off-from'), day(8));
    await fillDay(page.getByTestId('time-off-to'), day(8));
    const reason = page.getByTestId('time-off-reason');
    await paste(reason, 'a'.repeat(201));
    await expect(reason).toHaveValue('a'.repeat(201));
    await expectMarked(reason, 'Не більше 200 символів.');
    await expect(reason).toHaveAccessibleName(
      'Причина Відсутності — її бачать Майстер і Салон (необов’язково)',
    );
    await expect(page.getByTestId('time-off-save')).toBeDisabled();
    await paste(reason, 'a'.repeat(200));
    await expectUnmarked(reason);
    await expect(page.getByTestId('time-off-save')).toBeEnabled();

    await row(page, 0).getByTestId('time-off-remove').click();
    const removeReason = row(page, 0).getByTestId('time-off-remove-reason');
    const confirm = row(page, 0).getByTestId('time-off-remove-confirm');
    await paste(removeReason, 'a'.repeat(501));
    await expect(removeReason).toHaveValue('a'.repeat(501));
    await expectMarked(removeReason, 'Не більше 500 символів.');
    await expect(confirm).toBeDisabled();
    await paste(removeReason, 'a'.repeat(500));
    await confirm.click();
    await expect.poll(() => mock.bodies[REMOVE]).toEqual([{ reason: 'a'.repeat(500) }]);
  });

  test('still lists, draws and removes a Заблокований проміжок filed before the form stopped offering it', async ({
    page,
    mockBackend,
  }) => {
    const { state, routes } = backend({
      timeOff: (day) => [
        {
          groupId: 'g1',
          type: 'BLOCKED',
          fromDate: day(8),
          toDate: day(9),
          slots: [],
          reason: 'Training',
          createdAt: '2026-09-01T08:00:00.000Z',
        },
      ],
    });
    const REMOVE = 'DELETE /admin/salons/s1/masters/m2/time-off/g1';
    const mock = await mockBackend(
      ADMIN,
      routes({
        [REMOVE]: () => {
          state.timeOff = [];
          return apiOk({ removed: true, groupId: 'g1' });
        },
      }),
    );
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('time-off-row')).toHaveCount(1);
    await expect(row(page, 0).getByTestId('time-off-type')).toHaveText('Заблокований проміжок');
    await expect(row(page, 0).getByTestId('time-off-row-reason')).toHaveText('Training');
    await expect(cell(page, 8)).toHaveAttribute('data-status', 'BLOCKED');
    await expect(cell(page, 8)).toContainText('Відсутність: заблоковано');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'BLOCKED');

    await row(page, 0).getByTestId('time-off-remove').click();
    await row(page, 0).getByTestId('time-off-remove-confirm').click();

    await expect(page.getByTestId('time-off-empty')).toBeVisible();
    expect(mock.bodies[REMOVE]).toHaveLength(1);
    await expect(cell(page, 8)).toHaveAttribute('data-status', 'OPEN');
    await expect(cell(page, 9)).toHaveAttribute('data-status', 'OPEN');
  });

  test('offers no writing inside a Видалений salon', async ({ page, mockBackend }) => {
    const { routes } = backend({ timeOff: true });
    await mockBackend(ADMIN, routes({}, { status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }));
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('time-off-row')).toHaveCount(2);
    await expect(page.getByTestId('rotation-edit')).toHaveCount(0);
    await expect(page.getByTestId('time-off-add')).toHaveCount(0);
    await expect(page.getByTestId('time-off-remove')).toHaveCount(0);
  });
});

test.describe('Журнал дій of a Робочий графік', () => {
  test('words a Ротація and a Відсутність as their tab does', async ({ page, mockBackend }) => {
    const entry = (auditId: string, action: string, changes: unknown[]) => ({
      auditId,
      adminId: 'e2e-user-sub',
      adminEmail: ADMIN.email,
      targetType: 'master',
      targetId: 'm2',
      salonId: 's1',
      action,
      createdAt: '2026-09-21T10:00:00.000Z',
      changes,
      reason: null,
      affected: [],
    });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({
        items: [
          entry('a1', 'salon.master.schedule-pattern.update', [
            {
              field: 'schedulePattern',
              before: null,
              after: { anchorDate: '2026-10-01', cycleLength: 4, workingOffsets: [0, 1] },
            },
          ]),
          entry('a2', 'salon.master.time-off.remove', [
            {
              field: 'timeOff.0b0e7c4e-1111-4222-8333-444455556666',
              before: { type: 'DAY_OFF', fromDate: '2026-10-12', toDate: '2026-10-14', slots: [], reason: 'Conference' },
              after: null,
            },
          ]),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    await expect(page.getByTestId('audit-row').nth(0)).toContainText('Зміна Ротації Майстра');
    await expect(page.getByTestId('audit-row').nth(1)).toContainText('Видалення Відсутності Майстра');

    await page.getByTestId('audit-row').nth(0).click();
    const rotation = page.getByTestId('audit-details').getByTestId('history-change');
    await expect(rotation).toContainText('Ротація');
    await expect(rotation).toContainText('Цикл 4 дн., робочі дні циклу: 1, 2');

    await page.getByTestId('audit-row').nth(0).click();
    await page.getByTestId('audit-row').nth(1).click();
    const timeOff = page.getByTestId('audit-details').getByTestId('history-change');
    await expect(timeOff).toContainText('Відсутність');
    await expect(timeOff).not.toContainText('0b0e7c4e');
    await expect(timeOff).toContainText('Відпустка');
    await expect(timeOff).toContainText('Conference');
  });

  test('words a one-day Відпустка the business app filed as a Відпустка, not a Вихідний', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'master',
            targetId: 'm2',
            salonId: 's1',
            action: 'salon.master.time-off.remove',
            createdAt: '2026-09-21T10:00:00.000Z',
            changes: [
              {
                field: 'timeOff.0b0e7c4e-1111-4222-8333-444455556666',
                before: { type: 'DAY_OFF', fromDate: '2026-10-12', toDate: '2026-10-12', slots: [], isVacation: true },
                after: null,
              },
            ],
            reason: null,
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    await page.getByTestId('audit-row').nth(0).click();
    const timeOff = page.getByTestId('audit-details').getByTestId('history-change');
    await expect(timeOff).toContainText('Відпустка');
    await expect(timeOff).not.toContainText('Вихідний');
  });
});
