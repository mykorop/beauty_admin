import type { Page } from '@playwright/test';
import { apiOk, type MockResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, test } from './fixtures/app.fixture';
import { choose } from './fixtures/select';

/**
 * What an empty list of Записи gives as the reason: the day or the period it shows, a Клієнт who
 * has none at all — or the filter chosen over it, when there may be Записи without it. A list that is
 * read page by page says neither before its last page.
 */

type Wording = Record<(typeof LANGUAGES)[number]['code'], string>;

const NONE_THAT_DAY: Wording = {
  uk: 'Цього дня Записів немає.',
  ru: 'В этот день Записей нет.',
  ro: 'În această zi nu sunt programări.',
};
const NONE_IN_PERIOD: Wording = {
  uk: 'За цей період Записів немає.',
  ru: 'За этот период Записей нет.',
  ro: 'Nicio programare în această perioadă.',
};
const NONE_AT_ALL: Wording = {
  uk: 'Записів немає.',
  ru: 'Записей нет.',
  ro: 'Nu există programări.',
};
const NONE_FILTERED: Wording = {
  uk: 'За цими фільтрами Записів немає.',
  ru: 'По этим фильтрам Записей нет.',
  ro: 'Nicio programare pentru aceste filtre.',
};
const NONE_SO_FAR: Wording = {
  uk: 'Поки що Записів не знайшлось — спробуйте показати давніші.',
  ru: 'Пока Записей не нашлось — попробуйте показать более ранние.',
  ro: 'Deocamdată nu s-a găsit nicio programare — încercați să afișați programări mai vechi.',
};

const DAY = '2026-09-23';
const PERIOD = 'from=2026-09-01&to=2026-09-30';

const BOOKED = {
  appointmentId: 'a1',
  startTime: `${DAY}T06:00:00Z`,
  endTime: `${DAY}T06:45:00Z`,
  status: 'BOOKED',
  clientName: 'Maria Rusu',
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  venueName: 'Beauty Lab',
  timezone: 'Europe/Chisinau',
};

const PROFILE = {
  timezone: 'Europe/Chisinau',
  shortLinks: { random: null, handle: null },
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
};
const NO_PROFILES = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });

const rosterMaster = (masterId: string, masterName: string) => ({
  masterId,
  masterName,
  isOwner: false,
  masterAvatar: '',
  email: `${masterId}@bookme.md`,
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 7,
  joinedAt: '2026-02-01T23:30:00.000Z',
  updatedAt: null,
});

/** Every list of the panel over the same Записи, each read cut by the filters it was asked with. */
const routes = (appointments: (typeof BOOKED)[]): MockRoutes => {
  const list = (url: URL): MockResponse =>
    apiOk({
      timezone: 'Europe/Chisinau',
      nextCursor: null,
      items: appointments.filter((item) =>
        (['status', 'masterId'] as const).every(
          (name) => (url.searchParams.get(name) ?? item[name]) === item[name],
        ),
      ),
    });
  return {
    'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
    'GET /admin/salons': NO_PROFILES,
    'GET /admin/masters': NO_PROFILES,
    'GET /admin/clients': NO_PROFILES,
    'GET /admin/salons/s1': apiOk({ ...PROFILE, salonId: 's1', name: 'Beauty Lab' }),
    'GET /admin/salons/s1/masters': apiOk({
      items: [rosterMaster('m2', 'Ion Popa'), rosterMaster('m3', 'Olga Munteanu')],
    }),
    'GET /admin/salons/s1/masters/m2': apiOk(rosterMaster('m2', 'Ion Popa')),
    'GET /admin/masters/m1': apiOk({ ...PROFILE, masterId: 'm1', name: 'Ana Rusu', salon: null }),
    'GET /admin/clients/c1': apiOk({ ...PROFILE, clientId: 'c1', name: 'Maria Rusu' }),
    'GET /admin/appointments/day': apiOk({
      run: {
        runId: 'run-1',
        status: 'succeeded',
        startedAt: `${DAY}T09:00:00.000Z`,
        finishedAt: `${DAY}T09:01:00.000Z`,
        scannedItems: 5000,
        estimatedItems: 5000,
        errorCode: null,
      },
      result: {
        runId: 'run-1',
        date: DAY,
        builtAt: `${DAY}T09:00:00.000Z`,
        timeZone: 'Europe/Chisinau',
        scannedItems: 5000,
        items: appointments,
      },
    }),
    'GET /admin/appointments': list,
    'GET /admin/salons/s1/appointments': list,
    'GET /admin/masters/m1/appointments': list,
    'GET /admin/clients/c1/appointments': list,
  };
};

const empty = (page: Page) => page.getByTestId('appointments-empty');

const expectInEveryLanguage = async (page: Page, wording: Wording): Promise<void> => {
  for (const { code, name } of LANGUAGES) {
    await choose(page.getByTestId('language-switcher'), name);
    await expect(empty(page)).toHaveText(wording[code]);
  }
};

for (const { whose, path, none } of [
  { whose: 'a gathered day', path: `/appointments?date=${DAY}`, none: NONE_THAT_DAY },
  {
    whose: 'a Салон over a period',
    path: `/appointments?salonId=s1&${PERIOD}`,
    none: NONE_IN_PERIOD,
  },
  { whose: 'a Салон’s card', path: `/salons/s1/appointments?${PERIOD}`, none: NONE_IN_PERIOD },
  {
    whose: 'a Незалежний майстер’s card',
    path: `/independent-masters/m1/appointments?${PERIOD}`,
    none: NONE_IN_PERIOD,
  },
  { whose: 'a Клієнт', path: '/clients/c1/appointments', none: NONE_AT_ALL },
]) {
  test.describe(`the Записи of ${whose}`, () => {
    test('say there are none, with no filter chosen', async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, routes([]));
      await signIn(page, ADMIN, path);

      await expectInEveryLanguage(page, none);
    });

    test('say it is the filter that leaves none, with a status nobody has', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, routes([BOOKED]));
      await signIn(page, ADMIN, path);
      await expect(page.getByTestId('appointment-row')).toHaveCount(1);

      await choose(page.getByTestId('appointments-filter-status'), 'Завершено');

      await expectInEveryLanguage(page, NONE_FILTERED);
    });
  });
}

test('the Записи of a Клієнт say that none was found so far, while there are older ones to read', async ({
  page,
  mockBackend,
}) => {
  /** The cursor of the next page, by that of the page asked for: the last one answers none. */
  const next: Record<string, string | null> = { '': 'page-2', 'page-2': 'page-3', 'page-3': null };
  const asked: (string | null)[] = [];
  await mockBackend(ADMIN, {
    ...routes([]),
    'GET /admin/clients/c1/appointments': (url) => {
      const cursor = url.searchParams.get('cursor');
      asked.push(cursor);
      return apiOk({ items: [], nextCursor: next[cursor ?? ''] });
    },
  });
  await signIn(page, ADMIN, '/clients/c1/appointments?status=COMPLETED');
  const more = page.getByTestId('appointments-more');

  await expectInEveryLanguage(page, NONE_SO_FAR);
  await more.click();
  await expect.poll(() => asked).toEqual([null, 'page-2']);
  await expect(empty(page)).toHaveText(NONE_SO_FAR.ro);

  // A press before the second page is answered is not taken.
  await expect(async () => {
    if ((await more.count()) > 0) {
      await more.click({ timeout: 2_000 });
    }
    await expect(more).toHaveCount(0, { timeout: 2_000 });
  }).toPass();
  await expect(empty(page)).toHaveText(NONE_FILTERED.ro);
  expect(asked).toEqual([null, 'page-2', 'page-3']);
});

test('the Записи of a Салон’s card say it is the filter for a Майстер who has none', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, routes([BOOKED]));
  await signIn(page, ADMIN, `/salons/s1/appointments?${PERIOD}`);
  await expect(page.getByTestId('appointment-row')).toHaveCount(1);

  await choose(page.getByTestId('appointments-filter-master'), 'Olga Munteanu');

  await expect(empty(page)).toHaveText(NONE_FILTERED.uk);
});

test('the Записи of a Майстер салону’s card name no filter it does not offer', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, routes([]));
  await signIn(page, ADMIN, `/salons/s1/masters/m2/appointments?${PERIOD}&masterId=m3`);

  await expect(empty(page)).toHaveText(NONE_IN_PERIOD.uk);
});
