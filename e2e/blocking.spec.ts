import type { Page } from '@playwright/test';
import { listenTo } from './fixtures/announcements';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { holdFade } from './fixtures/dialog-fade';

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
        await page
          .locator('.p-dialog-header')
          .getByRole('button', { name: close, exact: true })
          .click();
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
      { reason: 'Owner provided the documents', blockedAt: BLOCKED.blockedAt },
    ]);
  });

  test('keeps the dialog and the typed reason when the backend refuses', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      // The Блокування dialog states how many Записи the profile still has ahead of it (§12).
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/block': apiError(500, 'INTERNAL_SERVER_ERROR'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Fraud reports');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Fraud reports');
    await expect(page.getByText('Помилка на сервері. Спробуйте пізніше.')).toBeVisible();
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
      await page
        .locator('.p-dialog-header')
        .getByRole('button', { name: close, exact: true })
        .click();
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
    expect(mock.bodies['POST /admin/masters/m1/unblock']).toEqual([
      { reason: 'Sorted out', blockedAt: BLOCKED.blockedAt },
    ]);
  });
});

/** The Блокування a colleague has laid while the card was open. */
const THEIRS = {
  status: 'blocked',
  blockedAt: '2026-09-23T06:30:00.000Z',
  blockedReason: 'Laid by a colleague',
};
const DELETED = { status: 'deleted', deletedAt: '2026-09-23T06:30:00.000Z' };

const PROFILES = [
  {
    kind: 'Салон',
    path: '/salons/s1/profile',
    api: '/admin/salons/s1',
    card: salon,
    deletedCode: 'SALON_DELETED',
    deletedWords: 'Салон видалено — змінювати його не можна.',
  },
  {
    kind: 'Незалежний майстер',
    path: '/independent-masters/m1/profile',
    api: '/admin/masters/m1',
    card: master,
    deletedCode: 'MASTER_DELETED',
    deletedWords: 'Майстра видалено — змінювати його не можна.',
  },
];

test.describe('a Блокування that somebody else was first with', () => {
  const toasts = (page: Page) => page.locator('.p-toast-message');

  const confirm = async (page: Page, reason: string): Promise<void> => {
    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill(reason);
    await page.getByTestId('reason-confirm').click();
  };

  /** The first read of the profile is what the card opens on, every later one is as it is now. */
  const readThen = (first: unknown, now: () => MockResponse | Promise<MockResponse>) => {
    let reads = 0;
    return () => (reads++ === 0 ? apiOk(first) : now());
  };

  for (const { kind, path, api, card, deletedCode, deletedWords } of PROFILES) {
    const routes = (extra: MockRoutes): MockRoutes => ({
      'GET /admin/me': ME,
      [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 3 }),
      ...extra,
    });

    test(`${kind}: lifted in another tab, the card turns active and says so`, async ({
      page,
      mockBackend,
    }) => {
      // No route for a Блокування: a lifting sent as one would fail the test as unmatched.
      const mock = await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: readThen(card(BLOCKED_NOW), () => apiOk(card())),
          [`POST ${api}/unblock`]: apiError(409, 'PROFILE_NOT_BLOCKED'),
        }),
      );
      await signIn(page, ADMIN, path);
      await expect(page.getByTestId('card-upcoming-banner')).toBeVisible();

      await confirm(page, 'Documents received');

      await expect(toasts(page)).toHaveText(['Блокування вже знято.']);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
      await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
      await expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0);
      await expect(page.getByTestId('block-open')).toHaveText('Заблокувати');
      await expect(page.getByTestId('block-open')).toBeFocused();
      expect(mock.bodies[`POST ${api}/unblock`]).toEqual([
        { reason: 'Documents received', blockedAt: BLOCKED.blockedAt },
      ]);

      // The reason went with the dialog, and the next one asks the other way.
      await page.getByTestId('block-open').click();
      await expect(page.getByTestId('reason-input')).toHaveValue('');
      await expect(page.getByTestId('reason-confirm')).toHaveText('Заблокувати');
    });

    test(`${kind}: blocked anew meanwhile, the card shows the new reason, and the next press lifts that one`, async ({
      page,
      mockBackend,
    }) => {
      let now = card(BLOCKED_NOW);
      const mock = await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: () => apiOk(now),
          // As admin-api: only the Блокування that is named is lifted.
          [`POST ${api}/unblock`]: (_url, body) =>
            (body as { blockedAt?: string }).blockedAt === now.blockedAt
              ? apiOk(card())
              : apiError(409, 'BLOCK_CHANGED'),
        }),
      );
      await signIn(page, ADMIN, path);
      const banner = page.getByTestId('card-blocked-banner');
      await expect(banner).toContainText('Fraud reports');
      now = card(THEIRS);

      await confirm(page, 'Documents received');

      await expect(toasts(page)).toHaveText([
        'Помилка Профіль тим часом розблокували й заблокували знову. Нова причина — на картці.',
      ]);
      await expect(banner).toContainText('Laid by a colleague');
      await expect(banner).toContainText('23 вер. 2026 р., 09:30');
      await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await expect(page.getByTestId('reason-input')).toHaveValue('Documents received');
      await expect(page.getByTestId('reason-confirm')).toHaveText('Зняти Блокування');

      await page.getByTestId('reason-confirm').click();

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(toasts(page).getByText('Блокування знято.', { exact: true })).toBeVisible();
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
      await expect(banner).toHaveCount(0);
      expect(mock.bodies[`POST ${api}/unblock`]).toEqual([
        { reason: 'Documents received', blockedAt: BLOCKED.blockedAt },
        { reason: 'Documents received', blockedAt: THEIRS.blockedAt },
      ]);
    });

    test(`${kind}: blocked in another tab, the card shows the reason and the time that stand`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: readThen(card(), () => apiOk(card(THEIRS))),
          [`POST ${api}/block`]: apiError(409, 'PROFILE_ALREADY_BLOCKED'),
        }),
      );
      await signIn(page, ADMIN, path);

      await confirm(page, 'Fraud reports');

      await expect(toasts(page)).toHaveText([
        'Профіль уже заблоковано. Чинна причина — на картці.',
      ]);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
      const banner = page.getByTestId('card-blocked-banner');
      await expect(banner).toContainText('Laid by a colleague');
      await expect(banner).toContainText('23 вер. 2026 р., 09:30');
      await expect(page.getByTestId('block-open')).toHaveText('Зняти Блокування');
      // Read by the dialog, and once more for the banner of a profile that is Заблокований now.
      await expect(page.getByTestId('card-upcoming-count')).toContainText('3');
      await expect
        .poll(() => mock.bodies[`GET ${api}/appointments/upcoming-count`])
        .toHaveLength(2);
      expect(mock.bodies[`POST ${api}/block`]).toEqual([{ reason: 'Fraud reports' }]);
    });

    for (const { action, before } of [
      { action: 'block', before: {} },
      { action: 'unblock', before: BLOCKED_NOW },
    ]) {
      test(`${kind}: deleted before the ${action}, the card is read-only and says so`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(
          ADMIN,
          routes({
            [`GET ${api}`]: readThen(card(before), () => apiOk(card({ ...before, ...DELETED }))),
            [`POST ${api}/${action}`]: apiError(409, deletedCode),
          }),
        );
        await signIn(page, ADMIN, path);

        await confirm(page, 'Fraud reports');

        await expect(toasts(page)).toHaveText([`Помилка ${deletedWords}`]);
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
        await expect(page.getByTestId('card-status')).toHaveText('Видалений');
        await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
        await expect(page.getByTestId('block-open')).toHaveCount(0);
        await expect(page.getByTestId('profile-edit')).toHaveCount(0);
      });
    }

    for (const { read, now } of [
      { read: 'fails', now: apiError(500, 'INTERNAL_SERVER_ERROR') },
      { read: 'shows it still active', now: apiOk(card()) },
    ]) {
      test(`${kind}: keeps the dialog and the reason when the new read ${read}`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(
          ADMIN,
          routes({
            [`GET ${api}`]: readThen(card(), () => now),
            [`POST ${api}/block`]: apiError(409, 'PROFILE_ALREADY_BLOCKED'),
          }),
        );
        await signIn(page, ADMIN, path);

        await confirm(page, 'Fraud reports');

        await expect(toasts(page)).toHaveText([
          'Помилка Профіль уже заблоковано. Оновіть сторінку.',
        ]);
        await expect(page.getByTestId('reason-confirm')).toBeEnabled();
        await expect(page.getByTestId('reason-confirm')).toHaveText('Заблокувати');
        await expect(page.getByTestId('reason-input')).toHaveValue('Fraud reports');
        await expect(page.getByTestId('card-status')).toHaveText('Активний');
      });
    }
  }

  test('says that the Блокування is lifted when it was only lifted, whatever the refusal is', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': readThen(salon(BLOCKED_NOW), () => apiOk(salon())),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/unblock': apiError(409, 'BLOCK_CHANGED'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await confirm(page, 'Documents received');

    await expect(toasts(page)).toHaveText(['Блокування вже знято.']);
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
  });

  const CHANGED = 'Помилка Блокування профілю тим часом змінилося. Оновіть сторінку.';
  for (const { what, code, now, told, reason } of [
    {
      what: 'speaks of no new reason when the new read fails',
      code: 'BLOCK_CHANGED',
      now: apiError(500, 'INTERNAL_SERVER_ERROR'),
      told: CHANGED,
      reason: 'Fraud reports',
    },
    {
      what: 'speaks of no new reason when the new read still shows the old one',
      code: 'BLOCK_CHANGED',
      now: apiOk(salon(BLOCKED_NOW)),
      told: CHANGED,
      reason: 'Fraud reports',
    },
    {
      what: 'speaks of the new reason when the profile was blocked anew after the refusal',
      code: 'PROFILE_NOT_BLOCKED',
      now: apiOk(salon(THEIRS)),
      told: 'Помилка Профіль тим часом розблокували й заблокували знову. Нова причина — на картці.',
      reason: 'Laid by a colleague',
    },
  ]) {
    test(`keeps the dialog of the lifting, and ${what}`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': readThen(salon(BLOCKED_NOW), () => now),
        'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
        'POST /admin/salons/s1/unblock': apiError(409, code),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');

      await confirm(page, 'Documents received');

      await expect(toasts(page)).toHaveText([told]);
      await expect(page.getByTestId('card-blocked-banner')).toContainText(reason);
      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(page.getByTestId('reason-confirm')).toHaveText('Зняти Блокування');
      await expect(page.getByTestId('reason-input')).toHaveValue('Documents received');
    });
  }

  test('is busy until the profile has been read, and the dialog goes with the words it was confirmed with', async ({
    page,
    mockBackend,
  }) => {
    const again = holdResponse(apiOk(salon(THEIRS)));
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': readThen(salon(), again.respond),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      'POST /admin/salons/s1/block': apiError(409, 'PROFILE_ALREADY_BLOCKED'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await confirm(page, 'Fraud reports');
    await again.requested;

    const dialog = page.getByTestId('reason-dialog');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(page.getByTestId('reason-cancel')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(await toasts(page).count(), 'told once it is known').toBe(0);
    const words = await dialog.innerText();

    const fade = await holdFade(page);
    await again.release();
    await fade.begun();
    await expect(page.getByTestId('block-open')).toHaveText('Зняти Блокування');
    await expect(dialog).toHaveText(words, { useInnerText: true });
    await expect(page.getByTestId('reason-confirm')).toHaveText('Заблокувати');
    await fade.end();

    await expect(dialog).toHaveCount(0);
    expect(mock.bodies['POST /admin/salons/s1/block']).toHaveLength(1);
  });

  const TOLD = {
    uk: {
      changed: 'Профіль тим часом розблокували й заблокували знову. Нова причина — на картці.',
      lifted: 'Блокування вже знято.',
      blocked: 'Профіль уже заблоковано. Чинна причина — на картці.',
      stands: 'Записи не скасовано: Блокування вже знято.',
    },
    ru: {
      changed:
        'Профиль тем временем разблокировали и заблокировали снова. Новая причина — на карточке.',
      lifted: 'Блокировка уже снята.',
      blocked: 'Профиль уже заблокирован. Действующая причина — на карточке.',
      stands: 'Записи не отменены: Блокировка уже снята.',
    },
    ro: {
      changed: 'Între timp profilul a fost deblocat și blocat din nou. Motivul nou este în fișă.',
      lifted: 'Profilul a fost deja deblocat.',
      blocked: 'Profilul este deja blocat. Motivul în vigoare este în fișă.',
      stands: 'Programările nu au fost anulate: profilul a fost deja deblocat.',
    },
  };
  for (const { code, name } of LANGUAGES) {
    test(`is told in ${name}, the масове скасування too`, async ({ page, mockBackend }) => {
      const api = '/admin/salons/s1';
      let now = salon(BLOCKED_NOW);
      /** Refused, because the profile has just become `next`. */
      const refused = (refusal: string, next: Record<string, unknown>) => () => {
        now = salon(next);
        return apiError(409, refusal);
      };
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: () => apiOk(now),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 3 }),
        [`POST ${api}/unblock`]: () =>
          now.blockedAt === THEIRS.blockedAt
            ? refused('PROFILE_NOT_BLOCKED', {})()
            : refused('BLOCK_CHANGED', THEIRS)(),
        [`POST ${api}/block`]: refused('PROFILE_ALREADY_BLOCKED', THEIRS),
        [`POST ${api}/appointments/cancel-upcoming`]: refused('PROFILE_NOT_BLOCKED', {}),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');
      const { changed, lifted, blocked, stands } = TOLD[code];

      // Another Блокування stands: the dialog waits for the next press.
      await confirm(page, 'Documents received');
      await expect(toasts(page).getByText(changed, { exact: true })).toBeVisible();
      await page.getByTestId('reason-cancel').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

      for (const { open, told } of [
        { open: 'block-open', told: lifted },
        { open: 'block-open', told: blocked },
        { open: 'upcoming-cancel-open', told: stands },
      ]) {
        await page.getByTestId(open).click();
        await page.getByTestId('reason-input').fill('Fraud reports');
        await page.getByTestId('reason-confirm').click();
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
        await expect(toasts(page).getByText(told, { exact: true })).toBeVisible();
      }
    });
  }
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
