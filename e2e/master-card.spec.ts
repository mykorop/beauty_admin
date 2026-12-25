import type { Page } from '@playwright/test';
import { apiError, apiOk } from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { NICOLAEVCA_HINTS } from './fixtures/cities';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { loseFiles } from './fixtures/lost-files';
import { choose, openSelect } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const PATCH = 'PATCH /admin/masters/m1';
const SEEN_UPDATED_AT = '2026-05-02T11:30:00.000Z';

const master = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  name: 'Ion Popa',
  description: 'Barber since 2019',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: '47.0245',
  locationLongitude: '28.8323',
  phone: '+37360000001',
  email: 'ion@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '#aa3366',
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: SEEN_UPDATED_AT,
  ...overrides,
});

const formerSalon = {
  salonId: 's1',
  name: 'Beauty Lab',
  status: 'active',
  current: false,
  joinedAt: '2026-02-01T09:00:00.000Z',
  leftAt: '2026-07-01T12:00:00.000Z',
};

/** The same Майстер once he is on the Ростер of the Салон. */
const onRoster = master({ salon: { ...formerSalon, current: true, leftAt: null } });

/** His card inside that Салон. */
const SALON_CARD_ROUTES = {
  'GET /admin/salons/s1': apiOk({
    salonId: 's1',
    name: 'Beauty Lab',
    status: 'active',
    timezone: 'Europe/Chisinau',
    shortLinks: { random: null, handle: null },
  }),
  'GET /admin/salons/s1/masters/m1': apiOk({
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
  }),
};

const EMPTY_FEED = { items: [], nextCursor: null };

/**
 * The tabs both of his cards have: the old address of each, filters included, what the card inside
 * the Салон then reads, and what it asks for.
 */
const TABS_OF_BOTH_CARDS = [
  {
    address: 'schedule',
    read: 'GET /admin/salons/s1/masters/m1/schedule',
    answer: {
      weeklyHours: [],
      schedulePattern: null,
      timeOff: [],
      appointments: [],
      todayDate: '2026-09-21',
      timezone: 'Europe/Chisinau',
    },
    asked: {},
  },
  {
    address: 'appointments?from=2026-09-01&to=2026-09-07&status=NO_SHOW',
    read: 'GET /admin/salons/s1/appointments',
    answer: { timezone: 'Europe/Chisinau', items: [] },
    asked: { masterId: 'm1', from: '2026-09-01', to: '2026-09-07', status: 'NO_SHOW' },
  },
  {
    address: 'reviews?from=2026-09-01&to=2026-09-07&rating=2',
    read: 'GET /admin/reviews',
    answer: EMPTY_FEED,
    // Midnights in Chișinău, the end exclusive.
    asked: {
      salonId: 's1',
      masterId: 'm1',
      from: '2026-08-31T21:00:00.000Z',
      to: '2026-09-07T21:00:00.000Z',
      rating: '2',
    },
  },
  {
    address: 'history',
    read: 'GET /admin/audit',
    answer: EMPTY_FEED,
    asked: { target: 'master:m1' },
  },
  {
    address: 'activity',
    read: 'GET /admin/activity',
    answer: EMPTY_FEED,
    asked: { actorId: 'm1' },
  },
];

const auditEntry = (overrides: Record<string, unknown> = {}) => ({
  auditId: 'a1',
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: 'master',
  targetId: 'm1',
  salonId: null,
  action: 'master.profile.update',
  createdAt: '2026-09-21T10:00:00.000Z',
  changes: [{ field: 'phone', before: '+37360000001', after: '+37360000002' }],
  reason: 'Master asked by phone',
  ...overrides,
});

const input = (page: Page, name: string) => page.getByTestId(`edit-${name}`);

/** What can be asked of a card read before he joined: an action, a save and a read. */
const ASKED_OF_AN_OLD_CARD = [
  {
    what: '«Заблокувати»',
    refusedRoute: 'POST /admin/masters/m1/block',
    ask: async (page: Page) => {
      await page.getByTestId('block-open').click();
      await page.getByTestId('reason-input').fill('Fraud reports');
      await page.getByTestId('reason-confirm').click();
    },
  },
  {
    what: 'a save of «Профіль»',
    refusedRoute: PATCH,
    ask: async (page: Page) => {
      await page.getByTestId('profile-edit').click();
      await input(page, 'name').fill('New');
      await page.getByTestId('edit-save').click();
    },
  },
  {
    what: 'opening «Каталог послуг»',
    refusedRoute: 'GET /admin/masters/m1/services',
    ask: (page: Page) => page.getByTestId('card-tab').filter({ hasText: 'Каталог послуг' }).click(),
  },
];

test.describe('independent master card', () => {
  test('shows the whole profile, with every tab of the card', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/masters/m1': apiOk(master()) });

    await signIn(page, ADMIN, '/independent-masters/m1');

    await expect(page).toHaveURL(/\/independent-masters\/m1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    await expect(page.getByTestId('card-tab')).toHaveText([
      'Профіль',
      'Робочий графік',
      'Каталог послуг',
      'Записи',
      'Відгуки',
      'Фото й сертифікати',
      'Історія',
      'Активність',
    ]);

    await expect(page.getByTestId('field-name')).toHaveText('Ion Popa');
    await expect(page.getByTestId('field-specialization')).toHaveText('Барбер');
    await expect(page.getByTestId('field-address')).toContainText('Strada Pușkin 22');
    await expect(page.getByTestId('field-address')).toContainText('MD-2012 Chișinău');
    await expect(page.getByTestId('field-coordinates')).toHaveText('47.0245, 28.8323');
    await expect(page.getByTestId('field-email')).toHaveText('ion@bookme.md');
    await expect(page.getByTestId('field-buffer')).toContainText('10');
    await expect(page.getByTestId('field-rating')).toContainText('4,6');
    await expect(page.getByTestId('field-brandColor')).toContainText('#aa3366');
    // The card has no former salon to show, so it says nothing about one.
    await expect(page.getByTestId('card-former-salon')).toHaveCount(0);
    await expect(page.getByTestId('field-formerSalon')).toHaveCount(0);
  });

  test('a tab has its own address, and an unknown master is the card’s own screen', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      'GET /admin/masters/nope': apiError(404, 'NOT_FOUND'),
      'GET /admin/masters/m1/media': apiOk({ avatarUrl: null, images: [], certificates: [] }),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/media');
    await expect(page.getByTestId('media-gallery-empty')).toBeVisible();

    await page.goto('/independent-masters/nope');
    await expect(page.getByTestId('card-not-found')).toBeVisible();
    // A missing master is that screen, not a toast.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);
  });

  test('names the Салон the master used to work at, and links to it', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master({ salon: formerSalon })),
    });

    await signIn(page, ADMIN, '/independent-masters/m1');

    await expect(page.getByTestId('card-former-salon')).toContainText('Beauty Lab');
    await expect(page.getByTestId('field-formerSalon')).toContainText('Beauty Lab');
    await expect(page.getByTestId('field-formerSalon').getByRole('link')).toHaveAttribute('href', '/salons/s1');
  });

  test('marks a former Салон that is itself Видалений', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master({ salon: { ...formerSalon, status: 'deleted' } })),
    });

    await signIn(page, ADMIN, '/independent-masters/m1');

    await expect(page.getByTestId('field-formerSalon')).toContainText('Видалений');
  });

  for (const { address, read, answer, asked } of TABS_OF_BOTH_CARDS) {
    test(`the old address of a tab of a Майстер салону opens it on his card inside the Ростер: ${address}`, async ({
      page,
      mockBackend,
    }) => {
      const seen: Record<string, string>[] = [];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/masters/m1': apiOk(onRoster),
        ...SALON_CARD_ROUTES,
        // The hours of the Салон, which the tab «Робочий графік» reads beside his own.
        'GET /admin/salons/s1/hours': apiOk({ days: [] }),
        [read]: (url) => {
          seen.push(Object.fromEntries(url.searchParams));
          return apiOk(answer);
        },
      });

      await signIn(page, ADMIN, `/independent-masters/m1/${address}`);

      await expect(page).toHaveURL(`/salons/s1/masters/m1/${address}`);
      await expect(page.getByTestId('card-context')).toContainText('Beauty Lab');
      await expect.poll(() => seen.at(-1)).toMatchObject(asked);
    });
  }

  // «Копії послуг» there have the path `services` too, but the old address named his own Каталог.
  for (const address of ['services', 'media', 'services?from=2026-09-01']) {
    test(`the old address of a tab his card inside the Ростер does not have opens «Профіль»: ${address}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/masters/m1': apiOk(onRoster),
        ...SALON_CARD_ROUTES,
      });

      await signIn(page, ADMIN, `/independent-masters/m1/${address}`);

      await expect(page).toHaveURL('/salons/s1/masters/m1/profile');
      await expect(page.getByTestId('card-context')).toContainText('Beauty Lab');
    });
  }

  test('a Майстер салону opened by this address lands in his card inside the Ростер', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(onRoster),
      ...SALON_CARD_ROUTES,
    });

    await signIn(page, ADMIN, '/independent-masters/m1');

    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');
    await expect(page.getByTestId('card-context')).toContainText('Beauty Lab');
  });

  for (const { what, refusedRoute, ask } of ASKED_OF_AN_OLD_CARD) {
    test(`says that he has joined a Салон since, and how to get to his card there: ${what}`, async ({
      page,
      mockBackend,
    }) => {
      let joined = false;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/masters/m1': () => apiOk(joined ? onRoster : master()),
        // Answered, so that the toast is about what was asked and nothing else.
        'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }),
        'GET /admin/dictionaries': apiOk({
          serviceCategories: [],
          specializations: [],
          serviceCurrencies: ['MDL'],
        }),
        [refusedRoute]: apiError(409, 'MASTER_ON_ROSTER'),
        ...SALON_CARD_ROUTES,
      });
      await signIn(page, ADMIN, '/independent-masters/m1/profile');
      await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');

      joined = true;
      await ask(page);

      await expect(page.locator('.p-toast-detail')).toHaveText(
        'Тепер це Майстер салону, тому ця картка застаріла. ' +
          'Оновіть сторінку — відкриється його картка в Списку майстрів Салону.',
      );

      await page.reload();
      await expect(page).toHaveURL(/\/salons\/s1\/masters\/m1\/profile$/);
      await expect(page.getByTestId('card-context')).toContainText('Beauty Lab');
    });
  }

  test('does not go on loading when the file of the card inside the Ростер does not come', async ({
    page,
    mockBackend,
  }) => {
    let salon: object | null = null;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': () => apiOk(master({ salon })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1');
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');

    salon = { ...formerSalon, current: true, leftAt: null };
    await loseFiles(page, { after: 'app-shell' });
    await page.reload();

    await expect(page.getByTestId('card-failed')).toHaveText('Не вдалося завантажити дані.');
    await expect(page.getByTestId('card-loading')).toHaveCount(0);
    await expect(page.locator('.p-toast-message')).toContainText(['Сторінку не вдалося відкрити.']);
    await expect(page).toHaveURL(/\/independent-masters\/m1/);
  });

  test('shows why a Заблокований master is blocked, and still lets him be edited', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      // Not active, so the card asks how many Записи are still ahead of it (§12).
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/masters/m1': apiOk(
        master({ status: 'blocked', blockedAt: '2026-05-01T09:00:00.000Z', blockedReason: 'Спам у відгуках' }),
      ),
    });

    await signIn(page, ADMIN, '/independent-masters/m1');

    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    await expect(page.getByTestId('card-blocked-banner')).toContainText('Спам у відгуках');
    await expect(page.getByTestId('profile-edit')).toBeVisible();
  });

  test('offers no editing on a Видалений master', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/masters/m1': apiOk(master({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' })),
    });

    await signIn(page, ADMIN, '/independent-masters/m1');

    await expect(page.getByTestId('card-deleted-banner')).toContainText('Майстра видалено');
    await expect(page.getByTestId('field-name')).toHaveText('Ion Popa');
    await expect(page.getByTestId('profile-edit')).toHaveCount(0);
  });
});

test.describe('independent master profile editing', () => {
  test('sends a PATCH with only the changed fields and the updatedAt the admin saw', async ({ page, mockBackend }) => {
    const saved = master({ name: 'Ion Popa Jr', bufferMinutes: 15, updatedAt: '2026-09-21T10:00:00.000Z' });
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      [PATCH]: apiOk(saved),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await page.getByTestId('profile-edit').click();
    // Nothing changed yet — nothing to save.
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    await input(page, 'name').fill('Ion Popa Jr');
    await input(page, 'bufferMinutes').fill('15');
    // Touched and put back: not a change.
    await input(page, 'description').fill('Something else');
    await input(page, 'description').fill('Barber since 2019');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-name')).toHaveText('Ion Popa Jr');
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa Jr');
    await expect(page.getByTestId('field-buffer')).toContainText('15');
    expect(mock.bodies[PATCH]).toEqual([{ updatedAt: SEEN_UPDATED_AT, name: 'Ion Popa Jr', bufferMinutes: 15 }]);
  });

  test('says under the buffer and the horizon what they take, and saves nothing else', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/masters/m1': apiOk(master()) });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();

    for (const [field, stored, max] of [
      ['bufferMinutes', '10', 120],
      ['bookingForwardDays', '30', 365],
    ] as const) {
      await expect(input(page, field)).toHaveValue(stored);
      for (const typed of ['7,5', '1.000', String(max + 1), '']) {
        await input(page, field).fill(typed);
        await expect(input(page, field), `${field} «${typed}»`).toHaveAccessibleDescription(
          `Ціле число без крапки й коми, від 0 до ${max}.`,
        );
        await expect(input(page, field)).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByTestId('edit-save')).toBeDisabled();
      }

      await input(page, field).fill(String(max));
      await expect(input(page, field)).toHaveAccessibleDescription('');
      await expect(page.getByTestId('edit-save')).toBeEnabled();
      await input(page, field).fill(stored);
      await expect(page.getByTestId('edit-save')).toBeDisabled();
    }
  });

  test('stops a name longer than 60 characters or of spaces alone, and cuts neither', async ({
    page,
    mockBackend,
  }) => {
    const longest = 'a'.repeat(60);
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      [PATCH]: apiOk(master({ name: longest })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();
    const name = page.getByTestId('edit-name');

    for (const typed of [`${longest}b`, '   ']) {
      await paste(name, typed);
      await expect(name).toHaveValue(typed);
      await expectMarked(name, 'Обов’язкове поле, до 60 символів.');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
    }

    await paste(name, longest);
    await expectUnmarked(name);
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('field-name')).toHaveText(longest);
    expect(mock.bodies[PATCH]).toEqual([{ updatedAt: SEEN_UPDATED_AT, name: longest }]);
  });

  test('saves a buffer over a stored name too long for today, no phone and no specialization', async ({
    page,
    mockBackend,
  }) => {
    const old = { name: 'a'.repeat(70), phone: '', specialization: '' };
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master(old)),
      [PATCH]: apiOk(master({ ...old, bufferMinutes: 15 })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();

    await page.getByTestId('edit-bufferMinutes').fill('15');
    for (const field of ['edit-name', 'edit-phone']) {
      await expectUnmarked(page.getByTestId(field));
    }
    await expectUnmarked(page.getByTestId('edit-specialization').getByRole('combobox'));
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-buffer')).toContainText('15');
    expect(mock.bodies[PATCH]).toEqual([{ updatedAt: SEEN_UPDATED_AT, bufferMinutes: 15 }]);
  });

  test('takes only a full Moldovan or Ukrainian phone, and saves the rest over a stored one that is not', async ({
    page,
    mockBackend,
  }) => {
    const old = { phone: '+373' };
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master(old)),
      [PATCH]: apiOk(master({ ...old, bufferMinutes: 15 })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();
    const phone = input(page, 'phone');

    await input(page, 'bufferMinutes').fill('15');
    await expectUnmarked(phone);
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('field-buffer')).toContainText('15');

    await page.getByTestId('profile-edit').click();
    for (const [wrong, right] of [
      ['+37', '+373 22 123 456'],
      ['+40 712 345 678', '+380 50 123 45 67'],
    ]) {
      await phone.fill(wrong);
      await expectMarked(phone, 'Вкажіть повний молдовський або український номер, наприклад +373 60 123 456.');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await phone.fill(right);
      await expectUnmarked(phone);
      await expect(page.getByTestId('edit-save')).toBeEnabled();
    }
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('profile-form')).toHaveCount(0);
    await expect
      .poll(() => mock.bodies[PATCH])
      .toEqual([
        { updatedAt: SEEN_UPDATED_AT, bufferMinutes: 15 },
        { updatedAt: SEEN_UPDATED_AT, phone: '+380 50 123 45 67' },
      ]);
  });

  test('says under a marked field what it takes, and checks an address as a whole', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master({ addressStreet: '' })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();
    const field = (name: string) => page.getByTestId(`edit-${name}`);

    await field('addressZipCode').fill('2012');
    await field('phone').fill('abc');
    await field('brandColor').fill('red');
    await field('description').fill('a'.repeat(2001));

    for (const [name, text] of [
      ['addressStreet', 'Обов’язкове поле, до 200 символів.'],
      ['addressZipCode', 'Індекс у вигляді MD-2012.'],
      ['phone', 'Вкажіть повний молдовський або український номер, наприклад +373 60 123 456.'],
      ['brandColor', 'Колір у вигляді #aa3366 або порожньо.'],
      ['description', 'Не більше 2000 символів.'],
    ]) {
      await expectMarked(field(name), text);
    }
    await expectUnmarked(field('addressCityCode'), /^0100000: /);
    await expect(page.getByTestId('edit-save')).toBeDisabled();
  });

  test('names the city of the code in the field before the save, and its region on the card after it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      // A row older than the list of cities: its city was typed by hand.
      'GET /admin/masters/m1': apiOk(master({ addressCityCode: '', addressCity: 'Балти' })),
      [PATCH]: apiOk(
        master({
          addressCityCode: '4519001',
          addressCity: 'Nicolaevca',
          addressState: 'Florești',
          addressZipCode: 'MD-5031',
        }),
      ),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    const address = page.getByTestId('field-address').locator('div');
    await expect(address).toHaveText(['Strada Pușkin 22', 'MD-2012 Балти', 'Moldova']);
    await page.getByTestId('profile-edit').click();
    const code = input(page, 'addressCityCode');
    await expectUnmarked(
      code,
      'Зараз: Балти. Сім цифр; індекс має належати населеному пункту з цим кодом.',
    );

    await code.fill('0300000');
    await expectUnmarked(code, '0300000: Bălți. Індекс має належати цьому населеному пункту.');
    await code.fill('4519001');
    for (const [language, hint] of NICOLAEVCA_HINTS) {
      await switchLanguage(page, language);
      await expectUnmarked(code, hint);
    }

    await input(page, 'addressZipCode').fill('MD-5031');
    await page.getByTestId('edit-save').click();
    await expect(address).toHaveText([
      'Strada Pușkin 22',
      'MD-5031 Nicolaevca',
      'Florești, Moldova',
    ]);
    expect(mock.bodies[PATCH]).toEqual([
      { updatedAt: SEEN_UPDATED_AT, addressCityCode: '4519001', addressZipCode: 'MD-5031' },
    ]);
  });

  test('says at the field why the backend refused a value, and keeps what was typed', async ({
    page,
    mockBackend,
  }) => {
    const rule = (field: string, message: string) =>
      apiError(422, 'VALIDATION_ERROR', 'Validation failed', { body: { [field]: [message] } });
    const cases = [
      {
        field: 'name',
        typed: 'ion.md',
        answer: rule('name', 'Links are not allowed in a name'),
        said: 'Посилання в назві чи імені не дозволені.',
      },
      {
        field: 'name',
        typed: 'Ion 069123456',
        answer: rule('name', 'Phone numbers are not allowed in a name'),
        said: 'Номер телефону в назві чи імені не дозволений.',
      },
      {
        field: 'name',
        typed: 'BookMe',
        answer: rule('name', 'A name may not use the BookMe brand'),
        said: 'Не можна використовувати «BookMe» у назві чи імені.',
      },
      {
        field: 'description',
        typed: 'See ion.md',
        answer: rule('description', 'Only Instagram, Facebook or TikTok links are allowed'),
        said: 'Посилання дозволені лише на Instagram, Facebook або TikTok.',
      },
      {
        field: 'addressCityCode',
        typed: '9999999',
        answer: rule('addressCityCode', 'must identify a supported Moldova city'),
        said:
          'Такого коду немає в переліку населених пунктів. Зараз: Chișinău. Сім цифр; індекс має належати населеному пункту з цим кодом.',
      },
      {
        field: 'addressZipCode',
        typed: 'MD-3100',
        answer: apiError(400, 'BAD_REQUEST', 'Bad request', {
          body: { addressZipCode: ['Postal code does not belong to the selected city'] },
        }),
        said: 'Індекс не належить цьому населеному пункту.',
      },
    ];
    let saves = 0;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      [PATCH]: () => cases[saves++].answer,
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();
    const save = page.getByTestId('edit-save');

    for (const { field, typed, said } of cases) {
      const stored = await input(page, field).inputValue();
      // Some hint always stands under a city code, marked or not.
      const hint = field === 'addressCityCode' ? /./ : '';
      await input(page, field).fill(typed);
      await expectUnmarked(input(page, field), hint);
      await save.click();

      await expectMarked(input(page, field), said);
      await expect(input(page, field)).toBeFocused();
      await expect(input(page, field)).toHaveValue(typed);
      await expect(save).toBeDisabled();
      await input(page, field).fill(stored);
      await expectUnmarked(input(page, field), hint);
    }
    expect(mock.bodies[PATCH]).toEqual(
      cases.map(({ field, typed }) => ({ updatedAt: SEEN_UPDATED_AT, [field]: typed })),
    );
  });

  test('sends a changed specialization and the optional reason', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      [PATCH]: apiOk(master({ specialization: 'hair_specialist' })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await page.getByTestId('profile-edit').click();
    await choose(input(page, 'specialization'), 'Спеціаліст з волосся');
    await input(page, 'reason').fill('Master asked by phone');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-specialization')).toHaveText('Спеціаліст з волосся');
    expect(mock.bodies[PATCH]).toEqual([
      { updatedAt: SEEN_UPDATED_AT, specialization: 'hair_specialist', reason: 'Master asked by phone' },
    ]);
  });

  test('words a specialization stored by its English title, and offers it in the form as stored', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master({ specialization: 'Nail Specialist' })),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await expect(page.getByTestId('field-specialization')).toHaveText('Майстер нігтьового сервісу');

    await page.getByTestId('profile-edit').click();
    const field = input(page, 'specialization');
    const offered = (name: string) => field.getByRole('option', { name, exact: true });
    // The list's own value once, and the stored one beside it as it was stored — not a second
    // option of the same wording.
    await expect(async () => {
      await openSelect(field);
      await expect(offered('Майстер нігтьового сервісу')).toHaveCount(1, { timeout: 2_000 });
      await expect(offered('Nail Specialist')).toHaveCount(1, { timeout: 2_000 });
    }).toPass();
  });

  test('keeps the account email read-only and refuses an invalid value before sending', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/masters/m1': apiOk(master()) });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await page.getByTestId('profile-edit').click();

    await expect(input(page, 'email')).toBeDisabled();
    await expect(input(page, 'email')).toHaveValue('ion@bookme.md');

    await input(page, 'addressZipCode').fill('2012');
    await expect(page.getByTestId('edit-save')).toBeDisabled();
    expect(mock.bodies[PATCH]).toBeUndefined();

    await page.getByTestId('edit-cancel').click();
    await expect(page.getByTestId('field-name')).toHaveText('Ion Popa');
  });

  test('says the email is the master’s sign-in address, and the phone the profile’s contact number', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/masters/m1': apiOk(master()) });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();

    for (const { language, emailHint, phoneHint } of [
      {
        language: 'Українська',
        emailHint:
          'З цим email Майстер входить в акаунт. Змінити його не можна ні тут, ні в застосунку.',
        phoneHint: 'Контактний номер профілю; новий номер стає непідтвердженим.',
      },
      {
        language: 'Русский',
        emailHint:
          'С этим email Мастер входит в аккаунт. Изменить его нельзя ни здесь, ни в приложении.',
        phoneHint: 'Контактный номер профиля; новый номер становится неподтверждённым.',
      },
      {
        language: 'Română',
        emailHint:
          'Cu acest email Maestrul intră în cont. Nu poate fi schimbat nici aici, nici în aplicație.',
        phoneHint: 'Numărul de contact al profilului; un număr nou devine neconfirmat.',
      },
    ]) {
      await switchLanguage(page, language);

      await expect(input(page, 'email').locator('..')).toHaveText(emailHint);
      await expect(input(page, 'phone')).toBeEditable();
      await expect(input(page, 'phone').locator('..')).toHaveText(phoneHint);
    }
  });

  test('on an edit conflict offers to reload, and reloads the form with the master’s data', async ({
    page,
    mockBackend,
  }) => {
    let reads = 0;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      // The second read is the reload: the master renamed himself meanwhile.
      'GET /admin/masters/m1': () =>
        apiOk(reads++ === 0 ? master() : master({ name: 'Ion P.', updatedAt: '2026-09-21T09:00:00.000Z' })),
      [PATCH]: apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await page.getByTestId('profile-edit').click();
    await input(page, 'description').fill('Admin’s description');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('edit-conflict')).toContainText('Дані змінились');
    // The conflict is the form's own message, not also a toast.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);

    await page.getByTestId('edit-reload').click();

    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(input(page, 'name')).toHaveValue('Ion P.');
    await expect(input(page, 'description')).toHaveValue('Barber since 2019');

    // The next save carries the updatedAt of the reloaded master.
    await input(page, 'description').fill('Admin’s description');
    await page.getByTestId('edit-save').click();
    await expect
      .poll(() => mock.bodies[PATCH]?.[1])
      .toEqual({
        updatedAt: '2026-09-21T09:00:00.000Z',
        description: 'Admin’s description',
      });
  });

  test('words any other refusal as a toast and keeps the form open', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      [PATCH]: apiError(409, 'MASTER_ON_ROSTER'),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await page.getByTestId('profile-edit').click();
    await input(page, 'name').fill('New');
    await page.getByTestId('edit-save').click();

    await expect(page.locator('.p-toast-message')).toContainText('Тепер це Майстер салону');
    await expect(input(page, 'name')).toHaveValue('New');
  });
});

test.describe('independent master history tab', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('lists the actions over this master, dated on his own clock', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      'GET /admin/audit': (url) =>
        url.searchParams.get('target') === 'master:m1'
          ? apiOk({ items: [auditEntry()], nextCursor: null })
          : apiError(422, 'VALIDATION_ERROR'),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/history');

    const entry = page.getByTestId('history-entry');
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText('Зміна профілю Майстра');
    await expect(entry).toContainText(ADMIN.email);
    // 10:00Z is 13:00 in Chișinău in September.
    await expect(entry).toContainText('13:00');
    await expect(entry).toContainText('Master asked by phone');
    await expect(entry.getByTestId('history-change')).toContainText('Телефон');
    await expect(entry.getByTestId('history-change')).toContainText('+37360000002');
  });

  test('says in which Салон he was changed while he worked there', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master({ salon: formerSalon })),
      'GET /admin/audit': apiOk({
        items: [
          auditEntry({ auditId: 'a2' }),
          auditEntry({ action: 'salon.master.update', salonId: 's1', salonName: 'Beauty Lab' }),
        ],
        nextCursor: null,
      }),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/history');

    const entries = page.getByTestId('history-entry');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(1).getByTestId('history-target')).toHaveText(
      'Майстер · Салон «Beauty Lab»',
    );
    await expect(entries.nth(1).getByTestId('audit-salon')).toHaveAttribute('href', '/salons/s1');
    // His own change, as a Незалежний майстер.
    await expect(entries.nth(0).getByTestId('history-target')).toHaveCount(0);
  });

  test('says so when nothing has happened yet, and loads older entries on demand', async ({ page, mockBackend }) => {
    let pages = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      'GET /admin/audit': (url) => {
        if (url.searchParams.get('target') === 'master:empty') {
          return apiOk({ items: [], nextCursor: null });
        }
        return url.searchParams.get('cursor') === 'next-1'
          ? apiOk({ items: [auditEntry({ auditId: 'a2' })], nextCursor: null })
          : apiOk({ items: [auditEntry()], nextCursor: pages++ === 0 ? 'next-1' : null });
      },
      'GET /admin/masters/empty': apiOk(master({ masterId: 'empty' })),
    });

    await signIn(page, ADMIN, '/independent-masters/empty/history');
    await expect(page.getByTestId('history-empty')).toHaveText('Дій над цим Майстром ще не було.');

    await page.goto('/independent-masters/m1/history');
    await expect(page.getByTestId('history-entry')).toHaveCount(1);
    await page.getByTestId('history-more').click();
    await expect(page.getByTestId('history-entry')).toHaveCount(2);
    await expect(page.getByTestId('history-more')).toHaveCount(0);
  });
});
