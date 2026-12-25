import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { MARIA, MARIA_ROUTES } from './fixtures/client';

/**
 * A place of the panel whose read failed — a card, a tab, a list of Записи, an opened Запис,
 * «Налаштування» — says so and offers to read again. One press brings what the backend then
 * answers, without a reload of the page. The lists of profiles, the journals and «Відгуки» have
 * «Оновити» for this.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const REFUSED = apiError(500, 'INTERNAL_SERVER_ERROR');
const GONE = apiError(404, 'NOT_FOUND');
const NO_PROFILES = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });

const profile = {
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

const SALON = apiOk({ ...profile, salonId: 's1', name: 'Beauty Lab', ownerName: 'Ana Rusu' });

const INDEPENDENT_MASTER = apiOk({
  ...profile,
  masterId: 'm1',
  name: 'Ion Popa',
  specialization: 'barber',
  salon: null,
});

const rosterMaster = {
  masterId: 'm2',
  isOwner: false,
  masterName: 'Olga Rusu',
  masterAvatar: '',
  email: 'olga@bookme.md',
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 7,
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
};

const DAY = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

const appointment = {
  appointmentId: 'a1',
  startTime: `${DAY}T06:00:00Z`,
  endTime: `${DAY}T06:45:00Z`,
  status: 'BOOKED',
  clientName: MARIA.name,
  masterId: 'm2',
  masterName: 'Olga Rusu',
  salonId: 's1',
  venueName: 'Beauty Lab',
  timezone: 'Europe/Chisinau',
  serviceNames: ['Haircut'],
  totalPrice: 500,
  currency: 'MDL',
  isManual: false,
};

const APPOINTMENTS = apiOk({
  timezone: 'Europe/Chisinau',
  items: [appointment],
  nextCursor: null,
});

const APPOINTMENT = apiOk({
  ...appointment,
  updatedAt: '2026-09-20T10:00:00.000Z',
  clientId: 'c1',
  clientPhone: MARIA.phone,
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Haircut', durationMinutes: 45, price: 500 }],
  totalDurationMinutes: 45,
  notes: null,
});

const service = {
  serviceId: 'svc1',
  name: 'Haircut',
  description: '',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
};

const SERVICES = apiOk({ items: [service], bookingCounts: {} });
const COPIES = apiOk({ items: [{ ...service, catalog: service }], bookingCounts: {} });

const DICTIONARIES = apiOk({
  serviceCategories: ['haircut'],
  specializations: ['barber'],
  serviceCurrencies: ['MDL'],
});

const WEEK = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start: '09:00', end: '18:00' }],
}));

const schedule = (url: URL): MockResponse =>
  apiOk({
    weeklyHours: WEEK,
    schedulePattern: null,
    timeOff: [],
    appointments: [],
    todayDate: url.searchParams.get('from'),
    timezone: 'Europe/Chisinau',
  });

const SALON_ROUTE = { 'GET /admin/salons/s1': SALON };
const INDEPENDENT_MASTER_ROUTE = { 'GET /admin/masters/m1': INDEPENDENT_MASTER };
const ROSTER_MASTER_ROUTES = {
  ...SALON_ROUTE,
  'GET /admin/salons/s1/masters/m2': apiOk(rosterMaster),
};
const CLIENT_ROUTE = { 'GET /admin/clients/c1': MARIA_ROUTES['GET /admin/clients/c1'] };
const ROSTER = apiOk({ items: [rosterMaster] });
const NOTHING_YET = apiOk({ items: [], nextCursor: null });

type Place = {
  name: string;
  address: string;
  /** What else is read there, and is answered at once. */
  others?: MockRoutes;
  /** The read that fills the place, and what the backend answers it with once it is well. */
  read: string;
  answer: MockResponse;
  /** What says that the read failed, and what stands there once it has been answered. */
  failed: string;
  loaded: string;
  /** The place is an opened Запис: the first row of the list is pressed to come to it. */
  underRow?: boolean;
};

const CARD = { failed: 'card-failed', loaded: 'card-title' };

const CARDS: Place[] = [
  {
    ...CARD,
    name: 'the card of a Салон',
    address: '/salons/s1/profile',
    read: 'GET /admin/salons/s1',
    answer: SALON,
  },
  {
    ...CARD,
    name: 'the card of a Незалежний майстер',
    address: '/independent-masters/m1/profile',
    read: 'GET /admin/masters/m1',
    answer: INDEPENDENT_MASTER,
  },
  {
    ...CARD,
    name: 'the card of a Майстер салону',
    address: '/salons/s1/masters/m2/profile',
    others: SALON_ROUTE,
    read: 'GET /admin/salons/s1/masters/m2',
    answer: apiOk(rosterMaster),
  },
  {
    ...CARD,
    name: 'the card of a Клієнт',
    address: '/clients/c1/profile',
    read: 'GET /admin/clients/c1',
    answer: MARIA_ROUTES['GET /admin/clients/c1'],
  },
];

const HOURS: Place = {
  name: '«Години роботи»',
  address: '/salons/s1/hours',
  others: SALON_ROUTE,
  read: 'GET /admin/salons/s1/hours',
  answer: apiOk({ days: WEEK }),
  failed: 'hours-failed',
  loaded: 'hours-day',
};

const TABS: Place[] = [
  HOURS,
  {
    name: '«Список майстрів»',
    address: '/salons/s1/roster',
    others: SALON_ROUTE,
    read: 'GET /admin/salons/s1/masters',
    answer: ROSTER,
    failed: 'roster-failed',
    loaded: 'roster-row',
  },
  {
    name: '«Інвайти»',
    address: '/salons/s1/invites',
    others: SALON_ROUTE,
    read: 'GET /admin/salons/s1/invites',
    answer: NOTHING_YET,
    failed: 'invites-failed',
    loaded: 'invites-empty',
  },
  {
    name: '«Каталог послуг» of a Салон',
    address: '/salons/s1/services',
    others: { ...SALON_ROUTE, 'GET /admin/dictionaries': DICTIONARIES },
    read: 'GET /admin/salons/s1/services',
    answer: SERVICES,
    failed: 'services-failed',
    loaded: 'service-row',
  },
  {
    name: '«Каталог послуг» of a Незалежний майстер, whose довідники failed',
    address: '/independent-masters/m1/services',
    others: { ...INDEPENDENT_MASTER_ROUTE, 'GET /admin/masters/m1/services': SERVICES },
    read: 'GET /admin/dictionaries',
    answer: DICTIONARIES,
    failed: 'services-failed',
    loaded: 'service-row',
  },
  {
    name: 'Копії of a Майстер салону',
    address: '/salons/s1/masters/m2/services',
    others: { ...ROSTER_MASTER_ROUTES, 'GET /admin/salons/s1/services': SERVICES },
    read: 'GET /admin/salons/s1/masters/m2/services',
    answer: COPIES,
    failed: 'copies-failed',
    loaded: 'copy-row',
  },
  {
    name: '«Робочий графік» of a Майстер салону',
    address: '/salons/s1/masters/m2/schedule',
    others: { ...ROSTER_MASTER_ROUTES, 'GET /admin/salons/s1/masters/m2/schedule': schedule },
    read: 'GET /admin/salons/s1/hours',
    answer: apiOk({ days: WEEK }),
    failed: 'schedule-failed',
    loaded: 'schedule-day',
  },
  {
    name: '«Фото й сертифікати»',
    address: '/salons/s1/media',
    others: SALON_ROUTE,
    read: 'GET /admin/salons/s1/media',
    answer: apiOk({ avatarUrl: null, images: [], certificates: [] }),
    failed: 'media-failed',
    loaded: 'media-gallery-empty',
  },
  {
    name: '«Історія»',
    address: '/salons/s1/history',
    others: SALON_ROUTE,
    read: 'GET /admin/audit',
    answer: NOTHING_YET,
    failed: 'history-failed',
    loaded: 'history-empty',
  },
];

const SETTINGS: Place = {
  name: '«Налаштування»',
  address: '/settings',
  read: 'GET /admin/settings',
  answer: apiOk({ ukrainianPhonesEnabled: false, updatedAt: null }),
  failed: 'settings-failed',
  loaded: 'ukrainian-phones',
};

const LIST = { answer: APPOINTMENTS, failed: 'appointments-failed', loaded: 'appointment-row' };

/** Every list of Записи: the platform's, the one of a card, and the one of a Клієнт. */
const APPOINTMENT_LISTS: Place[] = [
  {
    ...LIST,
    name: '«Записи» of the platform',
    address: '/appointments?salonId=s1&status=BOOKED',
    others: {
      'GET /admin/salons': NO_PROFILES,
      'GET /admin/masters': NO_PROFILES,
      'GET /admin/clients': NO_PROFILES,
      'GET /admin/salons/s1/masters': ROSTER,
    },
    read: 'GET /admin/appointments',
  },
  {
    ...LIST,
    name: '«Записи» of a Салон',
    address: '/salons/s1/appointments?status=BOOKED',
    others: { ...SALON_ROUTE, 'GET /admin/salons/s1/masters': ROSTER },
    read: 'GET /admin/salons/s1/appointments',
  },
  {
    ...LIST,
    name: '«Записи» of a Клієнт',
    address: '/clients/c1/appointments?status=BOOKED',
    others: CLIENT_ROUTE,
    read: 'GET /admin/clients/c1/appointments',
  },
];

/** The Запис opened in each of them. */
const OPENED_APPOINTMENTS = APPOINTMENT_LISTS.map((list): Place => ({
  name: `an opened Запис of ${list.name}`,
  address: list.address,
  others: { ...list.others, [list.read]: list.answer },
  read: 'GET /admin/appointments/a1',
  answer: APPOINTMENT,
  failed: 'appointment-details-failed',
  loaded: 'appointment-details-client',
  underRow: true,
}));

/** The routes of `place`, its read answered by `answers` in turn, the last one for good. */
const routesOf = (
  { others, read }: Place,
  answers: (MockResponse | (() => Promise<MockResponse>))[],
): { routes: MockRoutes; asked: string[] } => {
  const asked: string[] = [];
  const respond = (url: URL) => {
    const answer = answers[Math.min(asked.length, answers.length - 1)];
    asked.push(url.href);
    return typeof answer === 'function' ? answer() : answer;
  };
  return { asked, routes: { 'GET /admin/me': ME, ...others, [read]: respond } };
};

const comeTo = async (page: Page, { address, underRow }: Place): Promise<void> => {
  await signIn(page, ADMIN, address);
  if (underRow) {
    await page.getByTestId('appointment-row').click();
  }
};

const retryOf = (page: Page, { failed }: Place): Locator => page.getByTestId(`${failed}-retry`);

test.describe('a read that failed', () => {
  for (const place of [...CARDS, SETTINGS, ...APPOINTMENT_LISTS, ...OPENED_APPOINTMENTS, ...TABS]) {
    test(`${place.name}: one press reads it again`, async ({ page, mockBackend }) => {
      const { routes, asked } = routesOf(place, [REFUSED, place.answer]);
      await mockBackend(ADMIN, routes);
      await comeTo(page, place);

      await expect(page.getByTestId(place.failed)).toHaveText('Не вдалося завантажити дані.');
      await expect(page.getByTestId(place.loaded)).toHaveCount(0);
      const address = page.url();
      await retryOf(page, place).click();

      await expect(page.getByTestId(place.loaded).first()).toBeVisible();
      await expect(page.getByTestId(place.failed)).toHaveCount(0);
      await expect(retryOf(page, place)).toHaveCount(0);
      // The same question asked twice, the filters in the address as they were.
      expect(asked).toEqual([asked[0], asked[0]]);
      expect(page.url()).toBe(address);
    });
  }

  for (const place of OPENED_APPOINTMENTS) {
    test(`${place.name} that is gone: says so and offers nothing to press`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, routesOf(place, [GONE]).routes);
      await comeTo(page, place);

      const details = page.getByTestId('appointment-details');
      await expect(details).toHaveText('Не знайдено.');
      await expect(details.getByRole('button')).toHaveCount(0);
    });
  }

  test('a press shows the loading text, and a read refused again offers the button again', async ({
    page,
    mockBackend,
  }) => {
    const second = holdResponse(REFUSED);
    const { routes, asked } = routesOf(SETTINGS, [REFUSED, second.respond, SETTINGS.answer]);
    await mockBackend(ADMIN, routes);
    await comeTo(page, SETTINGS);
    const retry = retryOf(page, SETTINGS);

    await retry.click();
    await second.requested;
    await expect(page.getByTestId('settings-loading')).toHaveText('Завантаження…');
    await expect(retry).toHaveCount(0);

    await second.release();
    await expect(page.getByTestId(SETTINGS.failed)).toBeVisible();
    await retry.click();
    await expect(page.getByTestId(SETTINGS.loaded)).toBeVisible();
    expect(asked).toHaveLength(3);
  });

  // A whole page, a tab of a card and a row of a table: wherever the button goes from.
  for (const place of [SETTINGS, HOURS, OPENED_APPOINTMENTS[1]]) {
    test(`${place.name}: after a press from the keyboard Tab goes on inside the page`, async ({
      page,
      mockBackend,
    }) => {
      const answered = holdResponse(place.answer);
      await mockBackend(ADMIN, routesOf(place, [REFUSED, answered.respond]).routes);
      await comeTo(page, place);

      await retryOf(page, place).press('Enter');
      await answered.requested;
      await expect(page.locator('main')).toBeFocused();
      await answered.release();
      await expect(page.getByTestId(place.loaded).first()).toBeVisible();
      await expect(page.locator('main')).toBeFocused();

      await page.keyboard.press('Tab');
      await expect(page.locator('main :focus')).toHaveCount(1);
    });
  }
});
