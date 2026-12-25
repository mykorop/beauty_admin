import { apiError, apiOk } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: 'Chișinău',
  addressZipCode: 'MD-2012',
  addressCountry: 'MD',
  locationLatitude: '47.0245',
  locationLongitude: '28.8323',
  phone: '+37360000001',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 4.8,
  reviewCount: 12,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '#aa3366',
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: { kind: 'random', code: 'k7m2xq', path: '/s/k7m2xq' }, handle: null },
  // 22:30 UTC is already the next day in Chișinău (UTC+2 in January).
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

const HOURS = apiOk({
  days: [
    { dayOfWeek: 0, isOpen: false, slots: [] },
    { dayOfWeek: 1, isOpen: true, slots: [{ start: '09:00', end: '18:00' }] },
    {
      dayOfWeek: 2,
      isOpen: true,
      slots: [
        { start: '09:00', end: '13:00' },
        { start: '14:00', end: '19:00' },
      ],
    },
  ],
});

const field = (page: import('@playwright/test').Page, name: string) => page.getByTestId(`field-${name}`);

/** Another Салон of the Власник, as the card of the first names it. */
const ownerSalon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's2',
  name: 'Beauty Lab Botanica',
  isPrimary: false,
  blocked: false,
  ...overrides,
});

const administrator = (overrides: Record<string, unknown> = {}) => ({
  administratorId: 'adm-1',
  firstName: 'Olena',
  lastName: 'Popa',
  email: 'olena@example.com',
  phone: '+37360000009',
  rights: { calendar: 'edit', masters: 'view', services: 'view', profile: 'edit', finance: 'none' },
  clientPhones: true,
  assignedAt: '2026-11-05T10:00:00.000Z',
  ...overrides,
});

test.describe('salon card', () => {
  // Far from the salon's zone on purpose: the card must not format in the browser's.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('opens on the Profile tab with every field of the profile', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });

    await signIn(page, ADMIN, '/salons/s1');

    await expect(page).toHaveURL(/\/salons\/s1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    await expect(page.getByTestId('card-deleted-banner')).toHaveCount(0);

    await expect(field(page, 'name')).toHaveText('Beauty Lab');
    await expect(field(page, 'owner')).toHaveText('Ana Rusu');
    await expect(field(page, 'description')).toHaveText('Hair and nails');
    await expect(field(page, 'address')).toContainText('Strada Pușkin 22');
    await expect(field(page, 'address')).toContainText('Chișinău');
    await expect(field(page, 'coordinates')).toHaveText('47.0245, 28.8323');
    await expect(field(page, 'phone')).toHaveText('+37360000001');
    await expect(field(page, 'email')).toHaveText('ana@beautylab.md');
    await expect(field(page, 'timezone')).toHaveText('Europe/Chisinau');
    await expect(field(page, 'buffer')).toContainText('10');
    await expect(field(page, 'bookingHorizon')).toContainText('30');
    await expect(field(page, 'brandColor')).toContainText('#aa3366');
    await expect(field(page, 'shortLink')).toContainText('/s/k7m2xq');
  });

  test('shows dates in the salon’s time zone, not the browser’s', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });

    await signIn(page, ADMIN, '/salons/s1/profile');

    // 2026-01-10 22:30Z → 11 January 00:30 in Chișinău; Los Angeles would still say 10 January.
    await expect(field(page, 'createdAt')).toContainText('11 січ');
    await expect(field(page, 'createdAt')).toContainText('00:30');
  });

  test('an added Салон leads to the Основний one, marked so and as Заблокований, and to the rest', async ({
    page,
    mockBackend,
  }) => {
    const added = ownerSalon({ salonId: 's1', name: 'Beauty Lab' });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({
          isPrimary: false,
          otherSalons: [
            ownerSalon({ salonId: 'owner-1', name: 'Atelier Ana', isPrimary: true, blocked: true }),
            ownerSalon({ name: '' }),
          ],
          administrators: [],
        }),
      ),
      'GET /admin/salons/owner-1': apiOk(
        salon({
          salonId: 'owner-1',
          name: 'Atelier Ana',
          status: 'blocked',
          blockedAt: '2026-07-01T08:00:00.000Z',
          blockedReason: 'Fraud reports',
          isPrimary: true,
          otherSalons: [added, ownerSalon({ name: '' })],
          administrators: [],
        }),
      ),
      'GET /admin/salons/owner-1/appointments/upcoming-count': apiOk({ count: 0 }),
    });

    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.locator('dt', { hasText: /^Інші Салони Власника$/ })).toBeVisible();
    const others = page.getByTestId('other-salon');
    await expect(others).toHaveText([
      /^\s*Atelier Ana\s*Основний салон\s*Заблокований\s*$/,
      /^\s*—\s*$/,
    ]);
    await expect(field(page, 'name')).toHaveText('Beauty Lab');
    // A Салон without a name is still opened from here.
    await expect(others.nth(1).getByRole('link')).toHaveAttribute('href', '/salons/s2');

    await others.nth(0).getByRole('link').click();

    await expect(page.getByTestId('card-title')).toHaveText('Atelier Ana');
    await expect(page).toHaveURL(/\/salons\/owner-1\/profile$/);
    await expect(field(page, 'name')).toHaveText(/^\s*Atelier Ana\s*Основний салон\s*$/);
    await expect(others).toHaveText(['Beauty Lab', '—']);
  });

  test('the only Салон of its Власник is not marked and names no others', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({ isPrimary: true, otherSalons: [], administrators: [] }),
      ),
    });

    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(field(page, 'administrators')).toHaveText('—');
    await expect(field(page, 'name')).toHaveText('Beauty Lab');
    await expect(field(page, 'otherSalons')).toHaveCount(0);
  });

  test('names the Адміністратори with their rights here, and leads to what each of them did', async ({
    page,
    mockBackend,
  }) => {
    const none = {
      calendar: 'none',
      masters: 'none',
      services: 'none',
      profile: 'none',
      finance: 'none',
    };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({
          isPrimary: true,
          otherSalons: [],
          administrators: [
            administrator(),
            administrator({
              administratorId: 'adm-2',
              firstName: 'Ion',
              lastName: '',
              rights: none,
              clientPhones: false,
            }),
          ],
        }),
      ),
      'GET /admin/activity': apiOk({ items: [], nextCursor: null }),
    });

    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.locator('dt', { hasText: /^Адміністратори$/ })).toBeVisible();
    // The whole of each: neither the email nor the phone that the answer holds.
    const administrators = page.getByTestId('administrator');
    await expect(administrators).toHaveText([
      /^\s*Olena Popa\s*Редагує: Календар і записи, Профіль салону · Бачить: Майстри, Послуги · Бачить телефони клієнтів\s*$/,
      /^\s*Ion\s*Без доступу до модулів\s*$/,
    ]);

    await administrators.nth(0).getByRole('link').click();

    await expect(page).toHaveURL(/\/activity-log\?account=adm-1$/);
    await expect(page.getByTestId('activity-filter-account')).toHaveValue('adm-1');
  });

  test('the Салони and the Адміністратори follow the answer to a Блокування, to its lifting and to an edit', async ({
    page,
    mockBackend,
  }) => {
    const answer = (other: string, person: string, overrides: Record<string, unknown> = {}) =>
      apiOk(
        salon({
          isPrimary: true,
          otherSalons: [ownerSalon({ name: other })],
          administrators: [administrator({ firstName: person, lastName: '' })],
          ...overrides,
        }),
      );
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': answer('First', 'Olena'),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/block': answer('Second', 'Ion', {
        status: 'blocked',
        blockedAt: '2026-07-01T08:00:00.000Z',
        blockedReason: 'Fraud reports',
      }),
      'POST /admin/salons/s1/unblock': answer('Third', 'Dan'),
      'PATCH /admin/salons/s1/profile': answer('Fourth', 'Vera', { name: 'Beauty Lab 2' }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    const shows = async (other: string, person: string) => {
      await expect(page.getByTestId('other-salon')).toHaveText([other]);
      await expect(page.getByTestId('administrator').getByRole('link')).toHaveText([person]);
    };
    await shows('First', 'Olena');

    for (const [other, person] of [
      ['Second', 'Ion'],
      ['Third', 'Dan'],
    ]) {
      await page.getByTestId('block-open').click();
      await page.getByTestId('reason-input').fill('Fraud reports');
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await shows(other, person);
    }

    await page.getByTestId('profile-edit').click();
    await page.getByTestId('edit-name').fill('Beauty Lab 2');
    await page.getByTestId('edit-save').click();
    await shows('Fourth', 'Vera');
  });

  test('says nothing of the Салони and the Адміністратори an older admin-api does not name', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });

    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(field(page, 'owner')).toHaveText('Ana Rusu');
    await expect(field(page, 'name')).toHaveText('Beauty Lab');
    await expect(field(page, 'otherSalons')).toHaveCount(0);
    await expect(field(page, 'administrators')).toHaveCount(0);
    await expect(field(page, 'updatedAt')).toBeVisible();
  });

  test('lists every tab, each under its own address', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/media': apiOk({ avatarUrl: null, images: [], certificates: [] }),
    });
    await signIn(page, ADMIN, '/salons/s1');

    await expect(page.getByTestId('card-tab')).toHaveText([
      'Профіль',
      'Години роботи',
      'Список майстрів',
      'Каталог послуг',
      'Записи',
      'Відгуки',
      'Фото й сертифікати',
      'Інвайти',
      'Історія',
      'Активність',
    ]);

    await page.getByTestId('card-tab').filter({ hasText: 'Фото й сертифікати' }).click();

    await expect(page).toHaveURL(/\/salons\/s1\/media$/);
    await expect(page.getByTestId('media-gallery-empty')).toBeVisible();
    // The card around the tab stays.
    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
  });

  test('shows the hours by day of week, Monday first, unset days apart from closed ones', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/hours': HOURS,
    });

    await signIn(page, ADMIN, '/salons/s1/hours');

    const days = page.getByTestId('hours-day');
    await expect(days).toHaveCount(7);
    await expect(days.nth(0)).toContainText('понеділок');
    await expect(days.nth(0)).toContainText('09:00 – 18:00');
    await expect(days.nth(1)).toContainText('09:00 – 13:00');
    await expect(days.nth(1)).toContainText('14:00 – 19:00');
    await expect(days.nth(2)).toContainText('Не задано');
    await expect(days.nth(6)).toContainText('неділя');
    await expect(days.nth(6)).toContainText('Зачинено');
  });

  test('opens a Deleted salon for reading, plainly marked', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s4': apiOk(
        salon({ salonId: 's4', name: 'Closed Doors', status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
      ),
      // Not active, so the card asks how many Записи are still ahead of it (§12).
      'GET /admin/salons/s4/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/salons/s4/hours': HOURS,
    });

    await signIn(page, ADMIN, '/salons/s4');

    await expect(page.getByTestId('card-status')).toHaveText('Видалений');
    await expect(page.getByTestId('card-deleted-banner')).toContainText('1 серп');
    await expect(field(page, 'name')).toHaveText('Closed Doors');

    // The mark follows the administrator across tabs.
    await page.getByTestId('card-tab').filter({ hasText: 'Години роботи' }).click();
    await expect(page.getByTestId('hours-day')).toHaveCount(7);
    await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
  });

  test('shows why a Blocked salon was blocked', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/salons/s1': apiOk(
        salon({ status: 'blocked', blockedAt: '2026-07-01T08:00:00.000Z', blockedReason: 'Fraud reports' }),
      ),
    });

    await signIn(page, ADMIN, '/salons/s1');

    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    await expect(page.getByTestId('card-blocked-banner')).toContainText('Fraud reports');
  });

  test('answers an unknown salon with a translated "not found"', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/nope': apiError(404, 'NOT_FOUND', 'Salon not found'),
    });

    await signIn(page, ADMIN, '/salons/nope');

    await expect(page.getByTestId('card-not-found')).toHaveText('Салон не знайдено.');
    await expect(page.getByTestId('card-tab')).toHaveCount(0);

    await page.getByTestId('language-switcher').click();
    await page.getByRole('option', { name: 'Română' }).click();

    await expect(page.getByTestId('card-not-found')).toHaveText('Salonul nu a fost găsit.');
  });
});
