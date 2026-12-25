import { listenTo } from './fixtures/announcements';
import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const BLOCKED = { blockedAt: '2026-09-22T08:00:00.000Z', blockedReason: 'Fraud reports' };
const BLOCKED_NOW = { status: 'blocked', ...BLOCKED };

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
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

const master = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  name: 'Ion Popa',
  description: 'Barber',
  addressStreet: 'Strada Mihai',
  addressHouseNumber: '4',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: 'Chișinău',
  addressZipCode: 'MD-2012',
  addressCountry: 'MD',
  locationLatitude: null,
  locationLongitude: null,
  phone: '+37360000002',
  email: 'ion@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

/** Another Салон of the same Власник, as the card of «Beauty Lab» names it. */
const added = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's2',
  name: 'Nail Studio',
  isPrimary: false,
  blocked: false,
  ...overrides,
});
/** The Основний салон of that Власник, named on the card of an added one. */
const primary = (overrides: Record<string, unknown> = {}) =>
  added({ salonId: 'owner-1', name: 'Atelier Ana', isPrimary: true, ...overrides });

/** What the dialog says of each kind: what is lost or comes back, and who reads the reason. */
const DIALOGS = [
  {
    kind: 'Салон',
    action: 'block',
    path: '/salons/s1/profile',
    api: '/admin/salons/s1',
    card: salon(),
    says: {
      uk: [
        'Клієнти не знайдуть Салон «Beauty Lab» ні в пошуку, ні за посиланням',
        'не змінювати профіль (крім Видимості й Прихованих цін), послуги, Години роботи й Робочий графік',
        'Власник і Адміністратори, яким відкрито профіль Салону, отримають сповіщення з причиною',
      ],
      ru: [
        'Клиенты не найдут Салон «Beauty Lab» ни в поиске, ни по ссылке',
        'не менять профиль (кроме Видимости и Скрытых цен), услуги, Часы работы и Рабочий график',
        'Владелец и Администраторы, которым открыт профиль Салона, получат уведомление с причиной',
      ],
      ro: [
        'Clienții nu vor găsi Salonul „Beauty Lab” nici în căutare, nici prin link',
        'nici modifica profilul (cu excepția Vizibilității și a Prețurilor ascunse), serviciile și Programul de lucru',
        'Proprietarul și Administratorii care au acces la profilul Salonului vor primi o notificare cu motivul',
      ],
    },
  },
  {
    kind: 'Салон',
    action: 'unblock',
    path: '/salons/s1/profile',
    api: '/admin/salons/s1',
    card: salon({ status: 'blocked', ...BLOCKED }),
    says: {
      uk: [
        'Салон «Beauty Lab» знову зможе приймати Записи. Чи буде він у пошуку',
        'Власник і Адміністратори, яким відкрито профіль Салону, отримають сповіщення з причиною',
      ],
      ru: [
        'Салон «Beauty Lab» снова сможет принимать Записи. Будет ли он в поиске',
        'Владелец и Администраторы, которым открыт профиль Салона, получат уведомление с причиной',
      ],
      ro: [
        'Salonul „Beauty Lab” va putea primi din nou Programări. Dacă va apărea în căutare',
        'Proprietarul și Administratorii care au acces la profilul Salonului vor primi o notificare cu motivul',
      ],
    },
  },
  {
    kind: 'Основний салон with others beside it',
    action: 'block',
    path: '/salons/s1/profile',
    api: '/admin/salons/s1',
    card: salon({ isPrimary: true, otherSalons: [added(), added({ salonId: 's3' })] }),
    says: {
      uk: [
        'Майстрів і Клієнтів не сповіщають. Це Основний салон Власника: ті самі обмеження діятимуть для нього й в інших його Салонах (2). Самі ці Салони не блокуються: Клієнти, Майстри й Адміністратори користуються ними, як і раніше.',
      ],
      ru: [
        'Мастеров и Клиентов не уведомляют. Это Основной салон Владельца: те же ограничения будут действовать для него и в других его Салонах (2). Сами эти Салоны не блокируются: Клиенты, Мастера и Администраторы пользуются ими, как и раньше.',
      ],
      ro: [
        'Maeștrii și Clienții nu sunt anunțați. Acesta este Salonul principal al Proprietarului: aceleași restricții i se vor aplica și în celelalte Saloane ale sale (2). Saloanele acestea nu se blochează: Clienții, Maeștrii și Administratorii le folosesc ca până acum.',
      ],
    },
  },
  {
    kind: 'Салон whose Основний is Заблокований',
    action: 'unblock',
    path: '/salons/s1/profile',
    api: '/admin/salons/s1',
    card: salon({ ...BLOCKED_NOW, isPrimary: false, otherSalons: [primary({ blocked: true })] }),
    says: {
      uk: [
        'саме так, як ви її напишете. Власник і далі не зможе створювати й переносити Записи та змінювати профіль (крім Видимості й Прихованих цін), послуги, Години роботи й Робочий графік у цьому Салоні: його Основний салон «Atelier Ana» Заблокований.',
      ],
      ru: [
        'ровно так, как вы её напишете. Владелец по-прежнему не сможет создавать и переносить Записи и менять профиль (кроме Видимости и Скрытых цен), услуги, Часы работы и Рабочий график в этом Салоне: его Основной салон «Atelier Ana» Заблокирован.',
      ],
      ro: [
        'exact așa cum îl scrieți. Proprietarul tot nu va putea crea sau muta Programări și nici modifica profilul (cu excepția Vizibilității și a Prețurilor ascunse), serviciile și Programul de lucru în acest Salon: Salonul său principal „Atelier Ana” este blocat.',
      ],
    },
  },
  {
    kind: 'Незалежний майстер',
    action: 'block',
    path: '/independent-masters/m1/profile',
    api: '/admin/masters/m1',
    card: master(),
    says: {
      uk: [
        'Клієнти не знайдуть Майстра «Ion Popa» ні в пошуку, ні за посиланням',
        'не змінювати профіль (крім Видимості, Прихованих цін і мови), послуги та Робочий графік',
        'Він отримає сповіщення з причиною',
      ],
      ru: [
        'Клиенты не найдут Мастера «Ion Popa» ни в поиске, ни по ссылке',
        'не менять профиль (кроме Видимости, Скрытых цен и языка), услуги и Рабочий график',
        'Он получит уведомление с причиной',
      ],
      ro: [
        'Clienții nu îl vor găsi pe Maestrul „Ion Popa” nici în căutare, nici prin link',
        'nici modifica profilul (cu excepția Vizibilității, a Prețurilor ascunse și a limbii), serviciile și Programul de lucru',
        'Va primi o notificare cu motivul',
      ],
    },
  },
  {
    kind: 'Незалежний майстер',
    action: 'unblock',
    path: '/independent-masters/m1/profile',
    api: '/admin/masters/m1',
    card: master({ status: 'blocked', ...BLOCKED }),
    says: {
      uk: [
        'Майстер «Ion Popa» знову зможе приймати Записи. Чи буде він у пошуку',
        'Він отримає сповіщення з причиною',
      ],
      ru: [
        'Мастер «Ion Popa» снова сможет принимать Записи. Будет ли он в поиске',
        'Он получит уведомление с причиной',
      ],
      ro: [
        'Maestrul „Ion Popa” va putea primi din nou Programări. Dacă va apărea în căutare',
        'Va primi o notificare cu motivul',
      ],
    },
  },
];

const REACHES_THE_OTHERS =
  'Це Основний салон Власника: ті самі обмеження діятимуть для нього й в інших його Салонах (2).';
const STAYS_REFUSED = 'його Основний салон «Atelier Ana» Заблокований.';

/** «Beauty Lab» among the Салони of its Власник, and what its dialog says of the others: `null` for nothing. */
const NETWORKS = [
  {
    // A Прихований one looks the same here: admin-api names the others without their Видимість.
    name: 'the Блокування of the Основний, with the others active',
    card: { isPrimary: true, otherSalons: [added(), added({ salonId: 's3' })] },
    says: REACHES_THE_OTHERS,
  },
  {
    name: 'the Блокування of the Основний, with one of the others Заблокований already',
    card: { isPrimary: true, otherSalons: [added({ blocked: true }), added({ salonId: 's3' })] },
    says: REACHES_THE_OTHERS,
  },
  {
    name: 'the Блокування of the only Салон',
    card: { isPrimary: true, otherSalons: [] },
    says: null,
  },
  {
    name: 'the Блокування of an added Салон',
    card: { isPrimary: false, otherSalons: [primary(), added()] },
    says: null,
  },
  {
    name: 'the lifting on an added Салон, with the Основний Заблокований',
    card: { ...BLOCKED_NOW, isPrimary: false, otherSalons: [primary({ blocked: true }), added()] },
    says: STAYS_REFUSED,
  },
  {
    name: 'the lifting on an added Салон, with the Основний active',
    card: { ...BLOCKED_NOW, isPrimary: false, otherSalons: [primary(), added({ blocked: true })] },
    says: null,
  },
  {
    name: 'the lifting on the Основний',
    card: { ...BLOCKED_NOW, isPrimary: true, otherSalons: [added(), added({ blocked: true })] },
    says: null,
  },
];

test.describe('слова діалогу Блокування', () => {
  for (const { kind, action, path, api, card, says } of DIALOGS) {
    test(`says what the ${action} of a ${kind} does and who reads the reason`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: apiOk(card),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      });
      await signIn(page, ADMIN, path);

      for (const { code, name, close } of LANGUAGES) {
        await switchLanguage(page, name);
        await page.getByTestId('block-open').click();
        for (const words of says[code]) {
          await expect(page.getByTestId('reason-message')).toContainText(words);
        }
        await page.getByRole('dialog').getByRole('button', { name: close, exact: true }).click();
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      }
    });
  }

  for (const { name, card, says } of NETWORKS) {
    test(`says ${says ? 'what the Власник loses in' : 'nothing of'} another Салон of his: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon(card)),
        'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');
      await page.getByTestId('block-open').click();

      const message = page.getByTestId('reason-message');
      await expect(message).toContainText('Салон «Beauty Lab»');
      if (says) {
        await expect(message).toContainText(says);
      } else {
        await expect(message).not.toContainText('Основний');
      }
    });
  }

  test('describes the reason field by the dialog’s text, and says the number of Записи that comes after it', async ({
    page,
    mockBackend,
  }) => {
    const count = holdResponse(apiOk({ count: 5 }));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ isPrimary: true, otherSalons: [added()] })),
      'GET /admin/salons/s1/appointments/upcoming-count': count.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('block-open').click();
    await count.requested;

    const reason = page.getByTestId('reason-input');
    await expect(reason).toBeFocused();
    await expect(reason).toHaveAccessibleDescription(
      /^Клієнти не знайдуть Салон «Beauty Lab» .* Майстрів і Клієнтів не сповіщають\. Це Основний салон Власника: .* як і раніше\. Рахуємо майбутні Записи…$/,
    );

    const heard = await listenTo(page.getByRole('dialog').getByRole('status'));
    await count.release();
    const upcoming =
      'Майбутніх Записів: 5. Блокування їх не скасовує — зробити це можна окремою дією після нього.';
    await expect.poll(heard).toEqual([upcoming]);
    await expect(reason).toHaveAccessibleDescription(new RegExp(upcoming));
  });

  test('leaves the reason and both buttons in reach of its longest text on a phone', async ({
    page,
    mockBackend,
  }) => {
    await page.addInitScript(() => localStorage.setItem('bookme.admin.language', 'ro'));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ isPrimary: true, otherSalons: [added()] })),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 1284 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    // On the lower screen the dialog's text and the reason scroll; the buttons stay under them.
    for (const height of [844, 600]) {
      await page.setViewportSize({ width: 390, height });
      await page.getByTestId('block-open').click();
      await expect(page.getByTestId('block-note')).toContainText('Salonul principal');
      await expect(page.getByTestId('block-upcoming')).toContainText('Programări viitoare: 1284');
      const reason = page.getByTestId('reason-input');
      await reason.scrollIntoViewIfNeeded();
      for (const part of [reason, page.getByTestId('reason-confirm')]) {
        // A scroll may stop a part of a pixel short of the field's edge.
        await expect(part, `at ${height}px`).toBeInViewport({ ratio: 0.98 });
      }
      await expect
        .poll(() => page.getByRole('dialog').evaluate((it) => it.scrollWidth - it.clientWidth))
        .toBe(0);
      await page.getByTestId('reason-cancel').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    }
  });
});

test.describe('блокування Салону', () => {
  // Far from the salon's zone on purpose: the banner must date the block in the salon's, not here.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('asks for a reason, sends it, and the card comes back Заблокований', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      // The Блокування dialog states how many Записи the profile still has ahead of it (§12).
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/block': apiOk(salon({ status: 'blocked', ...BLOCKED })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Beauty Lab');
    // Blanks are not a reason.
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await page.getByTestId('reason-input').fill('   ');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();

    await page.getByTestId('reason-input').fill('  Fraud reports ');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    const banner = page.getByTestId('card-blocked-banner');
    await expect(banner).toContainText('Fraud reports');
    // 08:00 UTC is 11:00 in Chișinău, and the browser is nine hours behind it.
    await expect(banner).toContainText('11:00');
    // The action now offers the other direction.
    await expect(page.getByTestId('block-open')).toHaveText('Зняти Блокування');
    expect(mock.bodies['POST /admin/salons/s1/block']).toEqual([{ reason: 'Fraud reports' }]);
  });

  test('lifts a Блокування with its own reason', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/unblock': apiOk(salon()),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('card-blocked-banner')).toBeVisible();
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Beauty Lab');
    await page.getByTestId('reason-input').fill('Owner provided the documents');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    await expect(page.getByTestId('block-open')).toHaveText('Заблокувати');
    expect(mock.bodies['POST /admin/salons/s1/unblock']).toEqual([
      { reason: 'Owner provided the documents' },
    ]);
  });

  test('keeps the dialog and the typed reason when the backend refuses', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      // The Блокування dialog states how many Записи the profile still has ahead of it (§12).
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/block': apiError(409, 'PROFILE_ALREADY_BLOCKED'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Fraud reports');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Fraud reports');
    await expect(page.getByText('Профіль уже заблоковано. Оновіть сторінку.')).toBeVisible();
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
  });

  test('cancelling sends nothing and forgets what was typed', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Changed my mind');
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-input')).toHaveValue('');
    expect(mock.bodies['POST /admin/salons/s1/block']).toBeUndefined();
  });

  test('names the «×» of the dialog in the language of the panel', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await expect(page.getByTestId('block-open')).toBeVisible();

    for (const { name, close } of LANGUAGES) {
      await switchLanguage(page, name);
      await page.getByTestId('block-open').click();
      await page.getByRole('dialog').getByRole('button', { name: close, exact: true }).click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    }
  });

  test('is not offered on a Видалений Салон — every write action refuses there', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' })),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
    await expect(page.getByTestId('block-open')).toHaveCount(0);
  });
});

test.describe('блокування Незалежного майстра', () => {
  test('blocks and unblocks him from his own card', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/masters/m1/block': apiOk(master({ status: 'blocked', ...BLOCKED })),
      'POST /admin/masters/m1/unblock': apiOk(master()),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');

    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Ion Popa');
    await page.getByTestId('reason-input').fill('Fraud reports');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    await expect(page.getByTestId('card-blocked-banner')).toContainText('Fraud reports');

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Sorted out');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    expect(mock.bodies['POST /admin/masters/m1/block']).toEqual([{ reason: 'Fraud reports' }]);
    expect(mock.bodies['POST /admin/masters/m1/unblock']).toEqual([{ reason: 'Sorted out' }]);
  });
});

test.describe('Журнал дій', () => {
  test('reads a Блокування row with both fields and the reason', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'blocked', ...BLOCKED })),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'salon',
            targetId: 's1',
            salonId: 's1',
            action: 'salon.block',
            createdAt: '2026-09-22T08:00:00.000Z',
            changes: [
              { field: 'blockedAt', before: null, after: BLOCKED.blockedAt },
              { field: 'blockedReason', before: null, after: BLOCKED.blockedReason },
            ],
            reason: 'Fraud reports',
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    const changes = page.getByTestId('history-change');
    await expect(changes).toHaveCount(2);
    await expect(changes.first()).toContainText('Заблоковано');
    await expect(changes.nth(1)).toContainText('Причина Блокування');
    await expect(page.getByTestId('history-reason')).toContainText('Fraud reports');
  });

  test('dates a Блокування on the salon’s clock and keeps the lines of its reason, on the banner too', async ({
    page,
    mockBackend,
  }) => {
    const reason = 'Fraud reports\nSecond warning';
    const blocked = { ...BLOCKED, blockedReason: reason };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({ status: 'blocked', timezone: 'Europe/London', ...blocked }),
      ),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'salon',
            targetId: 's1',
            salonId: 's1',
            action: 'salon.block',
            createdAt: BLOCKED.blockedAt,
            changes: [
              { field: 'blockedAt', before: null, after: blocked.blockedAt },
              { field: 'blockedReason', before: null, after: reason },
            ],
            reason,
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    // 08:00 UTC is 09:00 in London; the entry's own time beside it says the same.
    await expect(page.getByTestId('history-entry').locator('header')).toContainText(
      '22 вер. 2026 р., 09:00',
    );
    await expect(page.getByTestId('history-change').first()).toContainText(
      '22 вер. 2026 р., 09:00',
    );
    for (const text of [
      page.getByTestId('history-reason'),
      page.getByTestId('card-blocked-banner'),
    ]) {
      await expect.poll(() => text.innerText()).toContain('Причина: Fraud reports\nSecond warning');
    }
  });
});
