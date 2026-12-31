import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { holdFade } from './fixtures/dialog-fade';
import { mockPictures } from './fixtures/pictures';
import { choose } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const MASTER_PATH = '/admin/salons/s1/masters/m2';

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

const master = (overrides: Record<string, unknown> = {}) => ({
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
  // 23:30 UTC is already 2 February in Chișinău.
  joinedAt: '2026-02-01T23:30:00.000Z',
  updatedAt: null,
  ...overrides,
});

const OWNER = master({
  masterId: 's1',
  isOwner: true,
  masterName: 'Ana Rusu',
  specialization: 'hair_specialist',
  commissionPercent: 0,
  reviewCount: 0,
  rating: 0,
});

/** The banner on a Майстер's card in a Видалений Салон: with a removal to offer, and without. */
const DELETED_SALON_BANNERS = {
  uk: {
    removable:
      'Салон видалено — дані Майстра салону доступні лише для перегляду; його можна тільки вилучити зі Списку майстрів.',
    readOnly: 'Салон видалено — дані Майстра салону доступні лише для перегляду.',
  },
  ru: {
    removable:
      'Салон удалён — данные Мастера салона доступны только для просмотра; его можно только исключить из Списка мастеров.',
    readOnly: 'Салон удалён — данные Мастера салона доступны только для просмотра.',
  },
  ro: {
    removable:
      'Salonul este șters — datele Maestrului salonului sunt disponibile doar pentru vizualizare; el poate fi doar exclus din Lista maeștrilor.',
    readOnly:
      'Salonul este șters — datele Maestrului salonului sunt disponibile doar pentru vizualizare.',
  },
} as const;

/** «Інвайти» without a row: the text under the table's head, and the note below the table. */
const NO_RECENT_INVITES = {
  uk: {
    empty: 'Інвайтів за останні дні немає.',
    note: 'Лише перегляд: Інвайти надсилає й відкликає Власник салону. Рядок зникає через 7 днів після надсилання, іноді на день-два пізніше.',
  },
  ru: {
    empty: 'Приглашений за последние дни нет.',
    note: 'Только просмотр: Приглашения отправляет и отзывает Владелец салона. Строка исчезает через 7 дней после отправки, иногда на день-два позже.',
  },
  ro: {
    empty: 'Nicio Invitație în ultimele zile.',
    note: 'Doar vizualizare: Invitațiile le trimite și le retrage Proprietarul salonului. Un rând dispare la 7 zile de la trimitere, uneori cu o zi-două mai târziu.',
  },
} as const;

/** In the list behind «Послуги»: a послуга nobody can book from this Майстер. */
const NOT_OFFERED = {
  uk: 'недоступна для запису',
  ru: 'недоступна для записи',
  ro: 'indisponibil pentru programare',
} as const;

/** Under the horizon on a Майстер салону's card: whose it is. */
const HORIZON_HINT = {
  uk: 'Визначає Салон: у Майстра салону власного горизонту немає.',
  ru: 'Определяет Салон: у Мастера салона нет собственного горизонта.',
  ro: 'Îl stabilește Salonul: Maestrul salonului nu are un orizont propriu.',
} as const;

/** A Комісія of 35.555 as each language writes it, the space before «%» being U+00A0. */
const FRACTIONAL_COMMISSION = {
  uk: /^35,555%$/,
  ru: /^35,555\u00a0%$/,
  ro: /^35,555\u00a0%$/,
} as const;

/** The line under the name on the card of a Майстер who has left, and the link to his own card. */
const FORMER_MASTER = {
  uk: { line: 'Колишній майстер салону Beauty Lab · Картка Майстра', link: 'Картка Майстра' },
  ru: { line: 'Бывший мастер салона Beauty Lab · Карточка Мастера', link: 'Карточка Мастера' },
  ro: { line: 'Fost maestru al salonului Beauty Lab · Fișa Maestrului', link: 'Fișa Maestrului' },
} as const;

/** How the removal of one who is off the Ростер already is told, and the state of his link. */
const ALREADY_LEFT = {
  uk: { status: 'Співпрацю завершено', told: 'Співпрацю з Майстром уже завершено.' },
  ru: { status: 'Сотрудничество завершено', told: 'Сотрудничество с Мастером уже завершено.' },
  ro: { status: 'Colaborare încheiată', told: 'Colaborarea cu Maestrul s-a încheiat deja.' },
} as const;

/** The form of a Майстер who has left, for his Спеціалізація alone: why there is no Комісія in it. */
const FORM_OF_A_FORMER_MASTER = {
  uk: {
    labels: ['Спеціалізація', 'Причина зміни (необов’язково)'],
    commission: 'Співпрацю завершено — Комісію змінити не можна.',
    chosen: 'Косметолог',
  },
  ru: {
    labels: ['Специализация', 'Причина изменения (необязательно)'],
    commission: 'Сотрудничество завершено — изменить Комиссию нельзя.',
    chosen: 'Косметолог',
  },
  ro: {
    labels: ['Specializare', 'Motivul modificării (opțional)'],
    commission: 'Colaborarea s-a încheiat — Comisionul nu mai poate fi modificat.',
    chosen: 'Cosmetolog',
  },
} as const;

/**
 * A Комісія of 35.5 that waits for an answer while 20 applies, by who asks for it, and what the form
 * of the Майстер says beside it. In ru and ro the space before «%» is U+00A0. 22:30 UTC of the 20th
 * is already the 21st in Chișinău.
 */
const COMMISSION_WAITS = {
  uk: {
    current: '20%',
    proposed: '35,5%',
    line: {
      admin: 'Адміністрація запропонувала 35,5% (21 вер. 2026 р.), чекає на згоду Майстра',
      salon: 'Салон запропонував 35,5% (21 вер. 2026 р.), чекає на згоду Майстра',
      master: 'Майстер просить 35,5% (21 вер. 2026 р.), відповідає Салон',
    },
    replaces: 'Нова пропозиція замінить цю.',
    salonMayWithdraw: 'Відкликати її може Салон у бізнес-застосунку.',
    replacesRequest: 'Нова пропозиція замінить його прохання.',
    hint: 'Нову Комісію має погодити Майстер; доти діє поточна.',
    toast: 'Комісію 35,5% запропоновано Майстру. Доки він не погодиться, діє 20%.',
    withdraw: 'Відкликати',
    withdrawn: 'Пропозицію відкликано. Діє 20%.',
    notWithdrawn:
      'Не вдалося відкликати: на пропозицію вже відповіли, її відкликали чи замінили або змінились дані Майстра.',
  },
  ru: {
    current: '20\u00a0%',
    proposed: '35,5\u00a0%',
    line: {
      admin: 'Администрация предложила 35,5\u00a0% (21 сент. 2026 г.), ждёт согласия Мастера',
      salon: 'Салон предложил 35,5\u00a0% (21 сент. 2026 г.), ждёт согласия Мастера',
      master: 'Мастер просит 35,5\u00a0% (21 сент. 2026 г.), отвечает Салон',
    },
    replaces: 'Новое предложение заменит это.',
    salonMayWithdraw: 'Отозвать его может Салон в бизнес-приложении.',
    replacesRequest: 'Новое предложение заменит его просьбу.',
    hint: 'Новую Комиссию должен одобрить Мастер; до этого действует текущая.',
    toast: 'Комиссия 35,5\u00a0% предложена Мастеру. Пока он не согласится, действует 20\u00a0%.',
    withdraw: 'Отозвать',
    withdrawn: 'Предложение отозвано. Действует 20\u00a0%.',
    notWithdrawn:
      'Не удалось отозвать: на предложение уже ответили, его отозвали или заменили либо изменились данные Мастера.',
  },
  ro: {
    current: '20\u00a0%',
    proposed: '35,5\u00a0%',
    line: {
      admin: 'Administrația a propus 35,5\u00a0% (21 sept. 2026), se așteaptă acordul Maestrului',
      salon: 'Salonul a propus 35,5\u00a0% (21 sept. 2026), se așteaptă acordul Maestrului',
      master: 'Maestrul cere 35,5\u00a0% (21 sept. 2026), răspunde Salonul',
    },
    replaces: 'O propunere nouă o va înlocui pe aceasta.',
    salonMayWithdraw: 'Salonul o poate retrage în aplicația business.',
    replacesRequest: 'O propunere nouă îi va înlocui cererea.',
    hint: 'Noul Comision trebuie acceptat de Maestru; până atunci se aplică cel actual.',
    toast:
      'Comisionul de 35,5\u00a0% a fost propus Maestrului. Până la acordul lui se aplică 20\u00a0%.',
    withdraw: 'Retrage',
    withdrawn: 'Propunerea a fost retrasă. Se aplică 20\u00a0%.',
    notWithdrawn:
      'Retragerea nu a reușit: la propunere s-a răspuns deja, a fost retrasă sau înlocuită ori s-au schimbat datele Maestrului.',
  },
} as const;

/** A removal refused over active Записи: their number and days, and the link to them. */
const ACTIVE_APPOINTMENTS = {
  uk: {
    refused: (count: string, days: string) =>
      `У Майстра є активні Записи в цьому Салоні: ${count} (${days}). Спершу їх треба скасувати.`,
    march: '10 бер. 2027 р.',
    link: 'Відкрити ці Записи',
    booked: 'Заброньовано',
  },
  ru: {
    refused: (count: string, days: string) =>
      `У Мастера есть активные Записи в этом Салоне: ${count} (${days}). Сначала их нужно отменить.`,
    march: '10 мар. 2027 г.',
    link: 'Открыть эти Записи',
    booked: 'Забронировано',
  },
  ro: {
    refused: (count: string, days: string) =>
      `Maestrul are Programări active în acest Salon: ${count} (${days}). Mai întâi trebuie anulate.`,
    march: '10 mar. 2027',
    link: 'Deschide aceste Programări',
    booked: 'Rezervată',
  },
} as const;

/** The whole text, told apart by its U+00A0: an ordinary space stands for any, as in a date. */
const worded = (...texts: string[]): RegExp =>
  new RegExp(`^\\s*${texts.join(' ').replace(/[.()]/g, '\\$&').replace(/ /g, '\\s+')}\\s*$`);

const proposal = (by: 'admin' | 'salon' | 'master', percent = 35.5) => ({
  proposalId: 'p1',
  percent,
  proposedBy: by === 'master' ? 'master' : 'salon',
  ...(by === 'admin' ? { viaAdmin: true } : {}),
  proposedAt: '2026-09-20T22:30:00.000Z',
});

/** Everything the tabs of a Майстер's card in this Салон read, for one state of his link. */
const cardOf = (link: ReturnType<typeof master>) => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon()),
  [`GET /admin/salons/s1/masters/${link.masterId}`]: apiOk(link),
  'GET /admin/salons/s1/hours': apiOk({ days: [] }),
  [`GET /admin/salons/s1/masters/${link.masterId}/schedule`]: apiOk({
    weeklyHours: [{ dayOfWeek: 1, isOpen: true, slots: [{ start: '09:00', end: '18:00' }] }],
    schedulePattern: null,
    timeOff: [],
    appointments: [],
    todayDate: '2026-09-21',
    timezone: 'Europe/Chisinau',
  }),
  'GET /admin/salons/s1/services': apiOk({ items: [], bookingCounts: {} }),
  [`GET /admin/salons/s1/masters/${link.masterId}/services`]: apiOk({
    items: [],
    bookingCounts: {},
  }),
});

/** The notes on what a Клієнт sees, under the calendar, and on what counts for a Запис, under the Копії. */
async function expectClientNotes(page: Page, count: 0 | 1): Promise<void> {
  const tab = (path: string) => page.locator(`[data-testid="card-tab"][href*="/${path}"]`);
  await tab('schedule').click();
  await expect(page.getByTestId('schedule-calendar')).toBeVisible();
  await expect(page.getByTestId('calendar-note')).toHaveCount(count);
  await tab('services').click();
  await expect(page.getByTestId('copies-empty')).toBeVisible();
  await expect(page.getByTestId('copies-note')).toHaveCount(count);
}

const LIVE_AVATAR = 'https://res.cloudinary.com/demo/image/upload/v1/master_images/m2/avatar/a.jpg';
const GONE_AVATAR = 'https://res.cloudinary.com/demo/image/upload/v1/master_images/m2/avatar/b.jpg';

const invite = (overrides: Record<string, unknown> = {}) => ({
  inviteId: 'i1',
  email: 'new.master@bookme.md',
  specialization: 'nail_specialist',
  commissionPercent: 35,
  status: 'SENT',
  respondedAt: null,
  deliveryFailed: false,
  createdAt: '2026-09-01T10:00:00.000Z',
  expiresAt: '2026-09-08T10:00:00.000Z',
  ...overrides,
});

test.describe('salon roster', () => {
  test('lists the Ростер with link status, commission, rating and the Власник-майстер mark', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({
        items: [
          OWNER,
          master(),
          master({ masterId: 'm3', masterName: 'Old Hand', status: 'INACTIVE' }),
        ],
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    const rows = page.getByTestId('roster-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).getByTestId('roster-owner')).toBeVisible();
    await expect(rows.nth(1).getByTestId('roster-owner')).toHaveCount(0);
    await expect(rows.nth(1)).toContainText('Ion Popa');
    await expect(rows.nth(1)).toContainText('Барбер');
    await expect(rows.nth(1)).toContainText('40%');
    await expect(rows.nth(1)).toContainText('4,6');
    await expect(rows.nth(1)).toContainText('2 лют. 2026');
    await expect(rows.nth(1).getByTestId('roster-status')).toHaveText('Активний');
    await expect(rows.nth(2).getByTestId('roster-status')).toHaveText('Співпрацю завершено');
    // Nobody rated the owner yet — a dash, not «0,0».
    await expect(rows.nth(0).getByTestId('roster-rating')).toHaveText('—');
  });

  test('one named with spaces only shows «—» on the Ростер and on his card, by a link that can be pressed', async ({
    page,
    mockBackend,
  }) => {
    const nameless = master({ masterName: '   ' });
    await mockBackend(ADMIN, {
      ...cardOf(nameless),
      'GET /admin/salons/s1': apiOk(salon({ name: '   ' })),
      'GET /admin/salons/s1/masters': apiOk({ items: [nameless] }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    await page.getByRole('link', { name: '—', exact: true }).click();

    await expect(page.getByTestId('card-title')).toHaveText('—');
    await expect(page.getByTestId('card-context').getByRole('link')).toHaveText('—');
    await expect(page.getByTestId('field-name')).toHaveText('—');
    await page.getByTestId('master-remove').click();
    await expect(page.getByTestId('reason-dialog')).toContainText(
      '— перестане бути Майстром салону «—»',
    );
  });

  test('counts the Копії of each master and names them on hover, each opening his Копії tab', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({
        items: [
          { ...OWNER, services: [] },
          {
            ...master(),
            services: [
              { serviceId: 'svc2', name: 'Beard trim' },
              { serviceId: 'svc1', name: 'Haircut' },
            ],
          },
        ],
      }),
      [`GET ${MASTER_PATH}`]: apiOk(master()),
      'GET /admin/salons/s1/services': apiOk({ items: [], bookingCounts: {} }),
      [`GET ${MASTER_PATH}/services`]: apiOk({ items: [], bookingCounts: {} }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    const rows = page.getByTestId('roster-row');
    await expect(rows.nth(0).getByTestId('roster-services')).toHaveText('0');
    await expect(rows.nth(1).getByTestId('roster-services')).toHaveText('2');

    await rows.nth(1).getByTestId('roster-services-trigger').hover();
    const list = page.getByTestId('roster-services-list');
    await expect(list.getByRole('link')).toHaveText(['Beard trim', 'Haircut']);

    await list.getByRole('link', { name: 'Haircut' }).click();
    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2\/services$/);
    await expect(page.getByTestId('copies-empty')).toBeVisible();
  });

  test('marks a послуга nobody can book from the Майстер, inside its link, and counts it as before', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({
        items: [
          {
            ...master(),
            services: [
              { serviceId: 'svc2', name: 'Beard trim', isOffered: true },
              { serviceId: 'svc3', name: 'Colouring', isOffered: false },
              // As an older admin-api answers: nothing is known, so nothing is said.
              { serviceId: 'svc1', name: 'Haircut' },
            ],
          },
        ],
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    const count = page.getByTestId('roster-services-trigger');
    const list = page.getByTestId('roster-services-list');
    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expect(count).toHaveText('3');
      await count.hover();
      const marked = `Colouring · ${NOT_OFFERED[code]}`;
      await expect(list.getByRole('link')).toHaveText(['Beard trim', marked, 'Haircut']);
      // A screen reader hears the mark with the name, and the link leads where it did.
      await expect(list.getByRole('link', { name: marked, exact: true })).toHaveAttribute(
        'href',
        '/salons/s1/masters/m2/services',
      );
      await page.mouse.move(0, 0);
      await expect(list).toHaveCount(0);
    }
  });

  test('an avatar whose file is gone gives way to the sign of a Майстер without one', async ({
    page,
    mockBackend,
  }) => {
    await mockPictures(page, [GONE_AVATAR]);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({
        items: [
          master({ masterId: 'm3', masterAvatar: LIVE_AVATAR }),
          master({ masterId: 'm4', masterAvatar: '' }),
          master({ masterAvatar: GONE_AVATAR }),
        ],
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    const avatars = page.getByTestId('roster-avatar');
    await expect(avatars).toHaveCount(3);
    await expect(avatars.nth(0).locator('img')).toHaveJSProperty('naturalWidth', 320);
    await expect(avatars.nth(0).getByTestId('avatar-placeholder')).toHaveCount(0);
    for (const avatar of [avatars.nth(1), avatars.nth(2)]) {
      await expect(avatar.getByTestId('avatar-placeholder')).toBeVisible();
      await expect(avatar.locator('img')).toHaveCount(0);
    }
  });

  test('«Профіль» of a Майстер shows the sign of a person once the file of his avatar is gone', async ({
    page,
    mockBackend,
  }) => {
    await mockPictures(page, [GONE_AVATAR]);
    let masterAvatar = LIVE_AVATAR;
    await mockBackend(ADMIN, {
      ...cardOf(master()),
      [`GET ${MASTER_PATH}`]: () => apiOk(master({ masterAvatar })),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    const name = page.getByTestId('field-name');
    await expect(name.locator('img')).toHaveJSProperty('naturalWidth', 320);
    await expect(name.getByTestId('avatar-placeholder')).toHaveCount(0);

    masterAvatar = GONE_AVATAR;
    await page.reload();

    await expect(name.getByTestId('avatar-placeholder')).toBeVisible();
    await expect(name.locator('img')).toHaveCount(0);

    // Without an avatar there is his name alone.
    masterAvatar = '';
    await page.reload();

    await expect(name).toHaveText('Ion Popa');
    await expect(name.getByTestId('avatar-placeholder')).toHaveCount(0);
  });

  test('offers no way to add a master past an Інвайт', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({ items: [] }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    await expect(page.getByTestId('roster-empty')).toBeVisible();
    await expect(page.getByTestId('roster-invite-only')).toBeVisible();
    await expect(page.getByRole('button', { name: /Додати|Запросити/ })).toHaveCount(0);
  });

  test('opens the Майстер салону from the Ростер, tabs under their own addresses', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({ items: [OWNER, master()] }),
      [`GET ${MASTER_PATH}`]: apiOk(master()),
      'GET /admin/reviews': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/roster');

    await page.getByTestId('roster-name').filter({ hasText: 'Ion Popa' }).click();

    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');
    await expect(page.getByTestId('card-context')).toContainText('Beauty Lab');
    await expect(page.getByTestId('card-tab')).toHaveText([
      'Профіль',
      'Робочий графік',
      'Копії послуг',
      'Записи',
      'Відгуки',
      'Історія',
      'Активність',
    ]);
    await expect(page.getByTestId('field-specialization')).toHaveText('Барбер');
    await expect(page.getByTestId('field-commission')).toHaveText('40%');
    // The answer names no proposal: as one of an older admin-api.
    await expect(page.getByTestId('commission-proposal')).toHaveCount(0);
    await expect(page.getByTestId('field-bookingHorizon')).toHaveText('14 дн.');

    await page.getByTestId('card-tab').filter({ hasText: 'Відгуки' }).click();
    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2\/reviews$/);
    await expect(page.getByTestId('reviews-empty')).toBeVisible();

    // Back to the Ростер, not to the list of salons.
    await page.getByTestId('card-back').click();
    await expect(page).toHaveURL(/\/salons\/s1\/roster$/);
  });

  for (const { code, name } of LANGUAGES) {
    test(`says that the Салон decides his horizon, in ${name}`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, cardOf(master({ bookingForwardDays: 30 })));
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

      await expect(page.getByTestId('field-bookingHorizon')).toContainText('30');
      await expect(page.getByTestId('horizon-decided-by-salon')).toHaveText(HORIZON_HINT[code]);
    });
  }

  for (const { code, name } of LANGUAGES) {
    test(`writes a fractional Комісія on the Ростер, on his card and in «Інвайти» as ${name} does`, async ({
      page,
      mockBackend,
    }) => {
      const link = master({ commissionPercent: 35.555 });
      await mockBackend(ADMIN, {
        ...cardOf(link),
        'GET /admin/salons/s1/masters': apiOk({ items: [link] }),
        'GET /admin/salons/s1/invites': apiOk({
          items: [invite({ commissionPercent: 35.555 })],
          nextCursor: null,
        }),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/invites');
      await expect(page.getByTestId('invite-commission')).toHaveText(FRACTIONAL_COMMISSION[code]);

      await page.locator('[data-testid="card-tab"][href$="/roster"]').click();
      await expect(page.getByTestId('roster-commission')).toHaveText(FRACTIONAL_COMMISSION[code]);

      await page.getByTestId('roster-name').click();
      await expect(page.getByTestId('field-commission')).toHaveText(FRACTIONAL_COMMISSION[code]);
    });
  }

  for (const status of ['INACTIVE', 'PENDING']) {
    test(`does not say who decides his horizon while his link is ${status}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, cardOf(master({ status, bookingForwardDays: 30 })));
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

      await expect(page.getByTestId('field-bookingHorizon')).toHaveText('30 дн.');
      await expect(page.getByTestId('horizon-decided-by-salon')).toHaveCount(0);
    });
  }

  test('says so when the master is not on this salon’s Ростер', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters': apiOk({ items: [OWNER, master()] }),
      [`GET ${MASTER_PATH}`]: apiError(404, 'NOT_FOUND'),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2');

    await expect(page.getByTestId('card-not-found')).toBeVisible();
    // And leads on to the Ростер of the Салон in the address.
    const back = page.getByTestId('card-back');
    await expect(back).toHaveAttribute('href', '/salons/s1/roster');
    await back.click();
    await expect(page.getByTestId('roster-name')).toHaveCount(2);
  });
});

test.describe('salon master editing', () => {
  const toastOf = (page: Page) => page.locator('.p-toast-message');
  /** The card has the same button, and it is still there for a moment after «Редагувати». */
  const withdrawInForm = (page: Page) =>
    page.getByTestId('master-form').getByTestId('commission-withdraw');
  const LEFT_AT = '2026-09-22T09:00:00.000Z';
  const LEFT = master({ status: 'INACTIVE', updatedAt: LEFT_AT });
  /** 35.5 proposed from the panel while 20 applies; then taken back, or accepted by the Майстер. */
  const PROPOSED = master({
    commissionPercent: 20,
    commissionProposal: proposal('admin'),
    updatedAt: '2026-09-21T10:00:00.000Z',
  });
  const WITHDRAWN = master({
    commissionPercent: 20,
    commissionProposal: null,
    updatedAt: '2026-09-21T10:05:00.000Z',
  });
  const ACCEPTED = master({
    commissionPercent: 35.5,
    commissionProposal: null,
    updatedAt: '2026-09-21T10:05:00.000Z',
  });
  /** Takes a new Спеціалізація from a form that knows that he has left, and refuses an older one. */
  const savedSinceHeLeft: MockRoutes[string] = (_url, body) =>
    (body as { updatedAt: string | null }).updatedAt === LEFT_AT
      ? apiOk({ ...LEFT, specialization: 'cosmetologist' })
      : apiError(409, 'EDIT_CONFLICT');

  test('sends a PATCH with only the changed fields and the `updatedAt` it saw — `null` included', async ({
    page,
    mockBackend,
  }) => {
    const saved = master({
      commissionProposal: proposal('admin', 50),
      updatedAt: '2026-09-21T10:00:00.000Z',
    });
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [`GET ${MASTER_PATH}`]: apiOk(master()),
      [`PATCH ${MASTER_PATH}`]: apiOk(saved),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    await page.getByTestId('edit-commissionPercent').fill('50');
    // Touched and put back: not a change.
    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await choose(page.getByTestId('edit-specialization'), 'Барбер');
    await page.getByTestId('edit-reason').fill('Owner asked by phone');
    await page.getByTestId('edit-save').click();

    // Only proposed: the Комісія in force stands until he agrees.
    await expect(page.getByTestId('commission-proposal')).toContainText('50%');
    await expect(page.getByTestId('field-commission')).toHaveText('40%');
    expect(mock.bodies[`PATCH ${MASTER_PATH}`]).toEqual([
      { updatedAt: null, commissionPercent: 50, reason: 'Owner asked by phone' },
    ]);
  });

  for (const { code, name } of LANGUAGES) {
    test(`a new Комісія is told as proposed, waits on the card and in the form, and is not sent twice, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { current, line, replaces, hint, toast } = COMMISSION_WAITS[code];
      let link = master({ commissionPercent: 20 });
      const mock = await mockBackend(ADMIN, {
        ...cardOf(link),
        [`GET ${MASTER_PATH}`]: () => apiOk(link),
        [`PATCH ${MASTER_PATH}`]: (_url, body) => {
          const { commissionPercent } = body as { commissionPercent: number };
          link = master({
            commissionPercent: 20,
            commissionProposal: proposal('admin', commissionPercent),
            updatedAt: '2026-09-21T10:00:00.000Z',
          });
          return apiOk(link);
        },
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      const commission = page.getByTestId('edit-commissionPercent');
      const waits = page.getByTestId('commission-proposal');
      const withdraw = page.getByTestId('commission-withdraw');

      await page.getByTestId('master-edit').click();
      await expect(page.getByTestId('commission-hint')).toHaveText(worded(hint));
      await commission.fill('35,5');
      await page.getByTestId('edit-save').click();

      await expect(toastOf(page)).toHaveText(worded(toast));
      await expect(withdraw).toHaveAccessibleDescription(worded(line.admin));
      await expect(page.getByTestId('field-commission')).toHaveText(worded(current));

      await page.reload();
      await expect(withdraw).toHaveAccessibleDescription(worded(line.admin));

      await page.getByTestId('master-edit').click();
      await expect(commission).toHaveAccessibleDescription(worded(line.admin, replaces, hint));
      await commission.fill('45');
      await expect(page.getByTestId('edit-save')).toBeEnabled();
      await commission.fill('35,5');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await commission.press('Enter');
      await page.getByTestId('edit-cancel').click();
      await expect(waits).toBeVisible();
      await expect
        .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
        .toEqual([{ updatedAt: null, commissionPercent: 35.5 }]);
    });

    test(`a Комісія the Салон has proposed and one the Майстер asks for are each called theirs, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { line, replaces, salonMayWithdraw, replacesRequest, hint } = COMMISSION_WAITS[code];
      let link = master({ commissionPercent: 20, commissionProposal: proposal('salon') });
      await mockBackend(ADMIN, {
        ...cardOf(link),
        [`GET ${MASTER_PATH}`]: () => apiOk(link),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      const waits = page.getByTestId('commission-proposal');
      const commission = page.getByTestId('edit-commissionPercent');

      await expect(waits).toHaveText(worded(line.salon));
      await page.getByTestId('master-edit').click();
      await expect(commission).toHaveAccessibleDescription(
        worded(line.salon, replaces, salonMayWithdraw, hint),
      );
      await expect(page.getByTestId('commission-withdraw')).toHaveCount(0);

      link = master({ commissionPercent: 20, commissionProposal: proposal('master') });
      await page.reload();

      await expect(waits).toHaveText(worded(line.master));
      await page.getByTestId('master-edit').click();
      await expect(commission).toHaveAccessibleDescription(
        worded(line.master, replacesRequest, hint),
      );
      await expect(page.getByTestId('commission-withdraw')).toHaveCount(0);
    });

    test(`a Комісія proposed by mistake is taken back on the card, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { current, line, withdraw, withdrawn } = COMMISSION_WAITS[code];
      let link = PROPOSED;
      const mock = await mockBackend(ADMIN, {
        ...cardOf(link),
        [`GET ${MASTER_PATH}`]: () => apiOk(link),
        [`PATCH ${MASTER_PATH}`]: () => {
          link = WITHDRAWN;
          return apiOk(link);
        },
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      const button = page.getByTestId('commission-withdraw');
      const commission = page.getByTestId('field-commission');

      await expect(button).toHaveAccessibleName(withdraw);
      await expect(button).toHaveAccessibleDescription(worded(line.admin));
      await button.press('Enter');

      await expect(toastOf(page)).toHaveText(worded(withdrawn));
      await expect(page.getByTestId('commission-proposal')).toHaveCount(0);
      await expect(commission).toHaveText(worded(current));
      // The button has gone, and the keyboard goes on from the Комісія that applies.
      await expect(commission).toBeFocused();
      await expect
        .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
        .toEqual([{ updatedAt: PROPOSED.updatedAt, commissionProposal: null }]);
    });

    test(`a proposal he has accepted meanwhile is not taken back, and the card shows the new Комісія, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { proposed, notWithdrawn } = COMMISSION_WAITS[code];
      let link = PROPOSED;
      await mockBackend(ADMIN, {
        ...cardOf(link),
        [`GET ${MASTER_PATH}`]: () => apiOk(link),
        [`PATCH ${MASTER_PATH}`]: () => {
          link = ACCEPTED;
          return apiError(409, 'EDIT_CONFLICT');
        },
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

      await page.getByTestId('commission-withdraw').click();

      await expect(toastOf(page)).toHaveCount(1);
      await expect(toastOf(page)).toContainText(notWithdrawn);
      await expect(page.getByTestId('field-commission')).toHaveText(worded(proposed));
      await expect(page.getByTestId('commission-proposal')).toHaveCount(0);
      await expect(page.getByTestId('field-commission')).toBeFocused();
    });
  }

  test('a proposal taken back in the form leaves what is typed there, and is sent once', async ({
    page,
    mockBackend,
  }) => {
    const { line, replaces, hint } = COMMISSION_WAITS.uk;
    const answer = holdResponse(apiOk(WITHDRAWN));
    const mock = await mockBackend(ADMIN, {
      ...cardOf(PROPOSED),
      [`PATCH ${MASTER_PATH}`]: (_url, body) =>
        'commissionProposal' in (body as object)
          ? answer.respond()
          : apiOk({ ...WITHDRAWN, commissionProposal: proposal('admin', 45) }),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
    const commission = page.getByTestId('edit-commissionPercent');
    const withdraw = withdrawInForm(page);
    const save = page.getByTestId('edit-save');

    await page.getByTestId('master-edit').click();
    await expect(commission).toHaveAccessibleDescription(worded(line.admin, replaces, hint));
    await commission.fill('45');
    await expect(save).toBeEnabled();
    await withdraw.press('Enter');
    await answer.requested;
    // A save sent beside it would go under the same `updatedAt`, and one of the two be refused.
    await expect(save).toBeDisabled();
    await withdraw.press('Enter');
    await answer.release();

    await expect(toastOf(page)).toHaveText(worded(COMMISSION_WAITS.uk.withdrawn));
    await expect(withdraw).toHaveCount(0);
    await expect(page.getByTestId('commission-hint')).toHaveText(worded(hint));
    // The button has gone, and the keyboard goes on from the start of the form.
    await expect(page.getByTestId('master-form')).toBeFocused();
    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(commission).toHaveValue('45');

    await save.click();
    await expect(page.getByTestId('commission-proposal')).toContainText('45%');
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([
        { updatedAt: PROPOSED.updatedAt, commissionProposal: null },
        { updatedAt: WITHDRAWN.updatedAt, commissionPercent: 45 },
      ]);
  });

  test('a form in which the withdrawal is refused offers the Комісія he has accepted by a reload', async ({
    page,
    mockBackend,
  }) => {
    let link = PROPOSED;
    await mockBackend(ADMIN, {
      ...cardOf(link),
      [`GET ${MASTER_PATH}`]: () => apiOk(link),
      [`PATCH ${MASTER_PATH}`]: () => {
        link = ACCEPTED;
        return apiError(409, 'EDIT_CONFLICT');
      },
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await withdrawInForm(page).click();

    await expect(toastOf(page)).toContainText(COMMISSION_WAITS.uk.notWithdrawn);
    await expect(page.getByTestId('commission-withdraw')).toHaveCount(0);
    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();
    await expect(page.getByTestId('edit-commissionPercent')).toHaveValue('35,5');
  });

  test('a form in which the withdrawal is refused because he has left keeps the keyboard', async ({
    page,
    mockBackend,
  }) => {
    let link = PROPOSED;
    await mockBackend(ADMIN, {
      ...cardOf(link),
      [`GET ${MASTER_PATH}`]: () => apiOk(link),
      [`PATCH ${MASTER_PATH}`]: () => {
        link = LEFT;
        return apiError(409, 'EDIT_CONFLICT');
      },
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await withdrawInForm(page).press('Enter');

    await expect(page.getByTestId('commission-fixed')).toBeVisible();
    await expect(page.getByTestId('commission-withdraw')).toHaveCount(0);
    await expect(page.getByTestId('master-form')).toBeFocused();
  });

  test('a proposal that waits on a link changed otherwise meanwhile is taken back at the second press', async ({
    page,
    mockBackend,
  }) => {
    const changed = { ...PROPOSED, specialization: 'cosmetologist', updatedAt: ACCEPTED.updatedAt };
    let link = PROPOSED;
    const mock = await mockBackend(ADMIN, {
      ...cardOf(link),
      [`GET ${MASTER_PATH}`]: () => apiOk(link),
      [`PATCH ${MASTER_PATH}`]: (_url, body) => {
        if ((body as { updatedAt: string }).updatedAt === changed.updatedAt) {
          return apiOk({ ...changed, commissionProposal: null });
        }
        link = changed;
        return apiError(409, 'EDIT_CONFLICT');
      },
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('commission-withdraw').click();
    await expect(page.getByTestId('field-specialization')).toHaveText('Косметолог');
    await page.getByTestId('commission-withdraw').click();

    await expect(page.getByTestId('commission-proposal')).toHaveCount(0);
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([
        { updatedAt: PROPOSED.updatedAt, commissionProposal: null },
        { updatedAt: changed.updatedAt, commissionProposal: null },
      ]);
  });

  test('a proposal that is no longer the platform’s is left to the Салон, once the card has learnt it', async ({
    page,
    mockBackend,
  }) => {
    let link = PROPOSED;
    await mockBackend(ADMIN, {
      ...cardOf(link),
      [`GET ${MASTER_PATH}`]: () => apiOk(link),
      [`PATCH ${MASTER_PATH}`]: () => {
        link = master({ ...PROPOSED, commissionProposal: proposal('salon') });
        return apiError(409, 'COMMISSION_PROPOSAL_CHANGED', undefined, { reason: 'NOT_YOURS' });
      },
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('commission-withdraw').click();

    await expect(toastOf(page)).toHaveCount(1);
    await expect(toastOf(page)).toContainText(COMMISSION_WAITS.uk.notWithdrawn);
    await expect(page.getByTestId('commission-proposal')).toHaveText(
      worded(COMMISSION_WAITS.uk.line.salon),
    );
  });

  test('the Комісія the Майстер asks for may be proposed to him, which replaces his request', async ({
    page,
    mockBackend,
  }) => {
    const asked = master({ commissionPercent: 20, commissionProposal: proposal('master') });
    const mock = await mockBackend(ADMIN, {
      ...cardOf(asked),
      [`PATCH ${MASTER_PATH}`]: apiOk({ ...asked, commissionProposal: proposal('admin') }),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await page.getByTestId('edit-commissionPercent').fill('35,5');
    await page.getByTestId('edit-save').click();

    await expect(toastOf(page)).toHaveText(worded(COMMISSION_WAITS.uk.toast));
    await expect(page.getByTestId('commission-proposal')).toContainText(
      COMMISSION_WAITS.uk.line.admin,
    );
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([{ updatedAt: null, commissionPercent: 35.5 }]);
  });

  test('a new specialization beside the Комісія that waits already is all that is sent and told', async ({
    page,
    mockBackend,
  }) => {
    const waiting = master({ commissionPercent: 20, commissionProposal: proposal('admin') });
    const mock = await mockBackend(ADMIN, {
      ...cardOf(waiting),
      [`PATCH ${MASTER_PATH}`]: apiOk({ ...waiting, specialization: 'cosmetologist' }),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await page.getByTestId('edit-commissionPercent').fill('35,5');
    await page.getByTestId('edit-save').click();

    await expect(toastOf(page)).toHaveText('Зміни збережено.');
    await expect(page.getByTestId('field-specialization')).toHaveText('Косметолог');
    await expect(page.getByTestId('commission-proposal')).toContainText(
      COMMISSION_WAITS.uk.line.admin,
    );
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([{ updatedAt: null, specialization: 'cosmetologist' }]);
  });

  test('a request the Майстер made while the form was open is shown before it can be replaced', async ({
    page,
    mockBackend,
  }) => {
    const asked = master({
      commissionProposal: proposal('master', 25),
      updatedAt: '2026-09-21T09:00:00.000Z',
    });
    let reads = 0;
    await mockBackend(ADMIN, {
      ...cardOf(master()),
      [`GET ${MASTER_PATH}`]: () => apiOk(reads++ === 0 ? master() : asked),
      [`PATCH ${MASTER_PATH}`]: apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await page.getByTestId('edit-commissionPercent').fill('30');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();

    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(page.getByTestId('edit-commissionPercent')).toHaveValue('40');
    await expect(page.getByTestId('commission-hint')).toContainText('Майстер просить 25%');
    await expect(page.getByTestId('commission-hint')).toContainText(
      COMMISSION_WAITS.uk.replacesRequest,
    );
  });

  test('an ended link shows no proposal, though an old one is still stored on it', async ({
    page,
    mockBackend,
  }) => {
    let link = master({ commissionProposal: proposal('admin') });
    await mockBackend(ADMIN, {
      ...cardOf(link),
      [`GET ${MASTER_PATH}`]: () => apiOk(link),
      [`DELETE ${MASTER_PATH}`]: () => {
        link = master({
          commissionProposal: proposal('admin'),
          status: 'INACTIVE',
          updatedAt: LEFT_AT,
        });
        return apiOk({ removed: true, masterId: 'm2', status: 'INACTIVE' });
      },
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
    await expect(page.getByTestId('commission-proposal')).toBeVisible();

    await page.getByTestId('master-remove').click();
    await page.getByTestId('reason-input').fill('Salon closed');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-status')).toHaveText('Співпрацю завершено');
    await expect(page.getByTestId('commission-proposal')).toHaveCount(0);
    await page.getByTestId('master-edit').click();
    await expect(page.getByTestId('commission-fixed')).toBeVisible();
    await expect(page.getByTestId('commission-hint')).toHaveCount(0);
  });

  test('leaves the horizon to the Салон: no field for it, and a Салон’s 0 holds nothing back', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ bookingForwardDays: 0 })),
      [`GET ${MASTER_PATH}`]: apiOk(master({ bookingForwardDays: 0 })),
      [`PATCH ${MASTER_PATH}`]: apiOk(
        master({
          bookingForwardDays: 0,
          specialization: 'cosmetologist',
          commissionProposal: proposal('admin', 50),
          updatedAt: '2026-09-21T10:00:00.000Z',
        }),
      ),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await expect(page.getByTestId('master-form').locator('label')).toHaveText([
      'Спеціалізація',
      'Комісія',
      'Причина зміни (необов’язково)',
    ]);

    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await page.getByTestId('edit-commissionPercent').fill('50');
    await page.getByTestId('edit-save').click();

    // Both went in one save: the specialization is there, the Комісія is only proposed.
    await expect(toastOf(page)).toHaveText(
      worded('Комісію 50% запропоновано Майстру. Доки він не погодиться, діє 40%.'),
    );
    await expect(page.getByTestId('field-specialization')).toHaveText('Косметолог');
    await expect(page.getByTestId('commission-proposal')).toContainText('50%');
    await expect(page.getByTestId('field-commission')).toHaveText('40%');
    await expect(page.getByTestId('field-bookingHorizon')).toHaveText('0 дн.');
    expect(mock.bodies[`PATCH ${MASTER_PATH}`]).toEqual([
      { updatedAt: null, specialization: 'cosmetologist', commissionPercent: 50 },
    ]);
  });

  test('changes the specialization from the platform’s own list', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [`GET ${MASTER_PATH}`]: apiOk(master({ updatedAt: '2026-06-01T00:00:00.000Z' })),
      [`PATCH ${MASTER_PATH}`]: apiOk(
        master({ specialization: 'cosmetologist', updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-specialization')).toHaveText('Косметолог');
    expect(mock.bodies[`PATCH ${MASTER_PATH}`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', specialization: 'cosmetologist' },
    ]);
  });

  test('offers to reload when the Власник салону changed the link meanwhile', async ({
    page,
    mockBackend,
  }) => {
    let reads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [`GET ${MASTER_PATH}`]: () =>
        apiOk(
          reads++ === 0
            ? master()
            : master({ commissionPercent: 45, updatedAt: '2026-09-21T09:00:00.000Z' }),
        ),
      [`PATCH ${MASTER_PATH}`]: apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await page.getByTestId('edit-commissionPercent').fill('50');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();

    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(page.getByTestId('edit-commissionPercent')).toHaveValue('45');
  });

  for (const { code, name } of LANGUAGES) {
    test(`offers no Комісія of a Майстер who has left and says why, and saves his Спеціалізація, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { labels, commission, chosen } = FORM_OF_A_FORMER_MASTER[code];
      const mock = await mockBackend(ADMIN, {
        ...cardOf(LEFT),
        [`PATCH ${MASTER_PATH}`]: savedSinceHeLeft,
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

      await page.getByTestId('master-edit').click();
      await expect(page.getByTestId('master-form').locator('label')).toHaveText(labels);
      await expect(page.getByTestId('edit-commissionPercent')).toHaveCount(0);
      await expect(page.getByTestId('commission-fixed')).toHaveText(commission);

      await choose(page.getByTestId('edit-specialization'), chosen);
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('field-specialization')).toHaveText(chosen);
      // The card goes on showing the figure his past Записи are counted by.
      await expect(page.getByTestId('field-commission')).toHaveText(/^40\s?%$/);
      await expect
        .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
        .toEqual([{ updatedAt: LEFT_AT, specialization: 'cosmetologist' }]);
    });
  }

  test('a form opened before he left: the conflict first, and no Комісія once it is reloaded', async ({
    page,
    mockBackend,
  }) => {
    let reads = 0;
    const mock = await mockBackend(ADMIN, {
      ...cardOf(master()),
      [`GET ${MASTER_PATH}`]: () => apiOk(reads++ === 0 ? master() : LEFT),
      [`PATCH ${MASTER_PATH}`]: savedSinceHeLeft,
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-edit').click();
    await page.getByTestId('edit-commissionPercent').fill('50');
    await expect(page.getByTestId('commission-fixed')).toHaveCount(0);
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();

    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(page.getByTestId('commission-fixed')).toBeVisible();
    await expect(page.getByTestId('edit-commissionPercent')).toHaveCount(0);

    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('master-form')).toHaveCount(0);
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([
        { updatedAt: null, commissionPercent: 50 },
        { updatedAt: LEFT_AT, specialization: 'cosmetologist' },
      ]);
  });

  test('a wrong Комісія typed as the card learns that he has left does not hold the save back', async ({
    page,
    mockBackend,
  }) => {
    const late = holdResponse(apiOk(LEFT));
    let reads = 0;
    const mock = await mockBackend(ADMIN, {
      ...cardOf(master()),
      [`GET ${MASTER_PATH}`]: () => (reads++ === 0 ? apiOk(master()) : late.respond()),
      [`PATCH ${MASTER_PATH}`]: savedSinceHeLeft,
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    // The refused save makes the card read him again; the next form is open before the answer.
    await page.getByTestId('master-edit').click();
    await page.getByTestId('edit-commissionPercent').fill('50');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await late.requested;
    await page.getByTestId('edit-cancel').click();
    await page.getByTestId('master-edit').click();
    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await page.getByTestId('edit-commissionPercent').fill('150');
    await expect(page.getByTestId('edit-save')).toBeDisabled();
    await late.release();

    await expect(page.getByTestId('commission-fixed')).toBeVisible();
    await expect(page.getByTestId('edit-commissionPercent')).toHaveCount(0);
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-specialization')).toHaveText('Косметолог');
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([
        { updatedAt: null, commissionPercent: 50 },
        { updatedAt: LEFT_AT, specialization: 'cosmetologist' },
      ]);
  });

  for (const status of ['ACTIVE', 'INACTIVE']) {
    test(`keeps the Комісія in the form of the Власник-майстер whose link is ${status}`, async ({
      page,
      mockBackend,
    }) => {
      const owner = master({ ...OWNER, status, updatedAt: LEFT_AT });
      const mock = await mockBackend(ADMIN, {
        ...cardOf(owner),
        'PATCH /admin/salons/s1/masters/s1': apiOk({ ...owner, commissionPercent: 10 }),
      });
      await signIn(page, ADMIN, '/salons/s1/masters/s1/profile');

      await page.getByTestId('master-edit').click();
      await page.getByTestId('edit-commissionPercent').fill('10');
      await expect(page.getByTestId('commission-fixed')).toHaveCount(0);
      // Nobody has to agree to it: it applies at once.
      await expect(page.getByTestId('commission-hint')).toHaveCount(0);
      await page.getByTestId('edit-save').click();

      await expect(toastOf(page)).toHaveText('Зміни збережено.');
      await expect(page.getByTestId('field-commission')).toHaveText('10%');
      await expect
        .poll(() => mock.bodies['PATCH /admin/salons/s1/masters/s1'])
        .toEqual([{ updatedAt: LEFT_AT, commissionPercent: 10 }]);
    });
  }

  test('has no status control, and no editing at all in a Видалений salon', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
      ),
      [`GET ${MASTER_PATH}`]: apiOk(master({ commissionProposal: proposal('admin') })),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await expect(page.getByTestId('field-status')).toHaveText('Активний');
    await expect(page.getByTestId('master-edit')).toHaveCount(0);
    await expect(page.getByTestId('commission-proposal')).toHaveText(
      worded(COMMISSION_WAITS.uk.line.admin),
    );
    await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
  });
});

test.describe('removal from the Ростер', () => {
  const REMOVED_AT = '2026-09-22T09:00:00.000Z';
  /** The link, and its removal: read again, it is an ended one with an `updatedAt` of its own. */
  const removable = (): MockRoutes => {
    let link = master();
    return {
      [`GET ${MASTER_PATH}`]: () => apiOk(link),
      [`DELETE ${MASTER_PATH}`]: () => {
        link = master({ status: 'INACTIVE', updatedAt: REMOVED_AT });
        return apiOk({ removed: true, masterId: 'm2', status: 'INACTIVE' });
      },
    };
  };

  test('asks for a reason first: no confirming without one, then a DELETE that carries it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      ...removable(),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-remove').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Ion Popa');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();

    // Blanks are not a reason.
    await page.getByTestId('reason-input').fill('   ');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();

    await page.getByTestId('reason-input').fill('  Salon closed, master asked to be released ');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Співпрацю завершено');
    await expect(page.getByTestId('card-context')).toHaveText(FORMER_MASTER.uk.line);
    await expect(page.getByTestId('master-remove')).toHaveCount(0);
    expect(mock.bodies[`DELETE ${MASTER_PATH}`]).toEqual([
      { reason: 'Salon closed, master asked to be released' },
    ]);
  });

  test('the next own save of the ended link goes under the `updatedAt` the removal has left', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      ...removable(),
      [`PATCH ${MASTER_PATH}`]: (_url, body) =>
        (body as { updatedAt: string | null }).updatedAt === REMOVED_AT
          ? apiOk(master({ status: 'INACTIVE', specialization: 'cosmetologist' }))
          : apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
    const updatedAt = page.getByTestId('field-updatedAt');
    const before = await updatedAt.innerText();

    await page.getByTestId('master-remove').click();
    await page.getByTestId('reason-input').fill('Salon closed');
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('card-status')).toHaveText('Співпрацю завершено');
    await expect(updatedAt).not.toHaveText(before);
    await page.getByTestId('master-edit').click();
    await choose(page.getByTestId('edit-specialization'), 'Косметолог');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('master-form')).toHaveCount(0);
    await expect
      .poll(() => mock.bodies[`PATCH ${MASTER_PATH}`])
      .toEqual([{ updatedAt: REMOVED_AT, specialization: 'cosmetologist' }]);
  });

  for (const { code, name } of LANGUAGES) {
    test(`says that he has been removed in another tab, or has left by himself, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { status, told } = ALREADY_LEFT[code];
      let link = master();
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        [`GET ${MASTER_PATH}`]: () => apiOk(link),
        [`DELETE ${MASTER_PATH}`]: apiError(404, 'NOT_FOUND'),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      await page.getByTestId('master-remove').click();
      link = master({ status: 'INACTIVE', updatedAt: REMOVED_AT });
      await page.getByTestId('reason-input').fill('Salon closed');
      await page.getByTestId('reason-confirm').click();

      await expect(page.locator('.p-toast-message')).toHaveText([told]);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText(status);
      await expect(page.getByTestId('card-context')).toHaveText(FORMER_MASTER[code].line);
      await expect(page.getByTestId('master-remove')).toHaveCount(0);
      // Asked for once, and read again once: the link has come whole.
      expect(mock.bodies[`DELETE ${MASTER_PATH}`]).toEqual([{ reason: 'Salon closed' }]);
      expect(mock.bodies[`GET ${MASTER_PATH}`]).toHaveLength(2);
    });
  }

  for (const { now, answer } of [
    { now: 'is gone with its row', answer: apiError(404, 'NOT_FOUND') },
    { now: 'still stands', answer: apiOk(master()) },
  ]) {
    test(`keeps the dialog and the reason when he is not found and his link ${now}`, async ({
      page,
      mockBackend,
    }) => {
      let reads = 0;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        [`GET ${MASTER_PATH}`]: () => (reads++ === 0 ? apiOk(master()) : answer),
        [`DELETE ${MASTER_PATH}`]: apiError(404, 'NOT_FOUND'),
      });
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

      await page.getByTestId('master-remove').click();
      await page.getByTestId('reason-input').fill('Salon closed');
      await page.getByTestId('reason-confirm').click();

      await expect(page.locator('.p-toast-message')).toHaveText(['Помилка Не знайдено.']);
      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(page.getByTestId('reason-input')).toHaveValue('Salon closed');
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
    });
  }

  test('cancelling sends nothing and forgets what was typed', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [`GET ${MASTER_PATH}`]: apiOk(master()),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('master-remove').click();
    await page.getByTestId('reason-input').fill('Changed my mind');
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

    await page.getByTestId('master-remove').click();
    await expect(page.getByTestId('reason-input')).toHaveValue('');
    expect(mock.bodies[`DELETE ${MASTER_PATH}`]).toBeUndefined();
  });

  test('stays available in a Видалений salon, where editing is not', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
      ),
      ...removable(),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    const banner = page.getByTestId('card-deleted-banner');
    await expect(banner).toHaveText(DELETED_SALON_BANNERS.uk.removable);
    await expect(page.getByTestId('master-remove')).toBeVisible();
    await expect(page.getByTestId('master-edit')).toHaveCount(0);
    await page.getByTestId('master-remove').click();
    await page.getByTestId('reason-input').fill('Stranded in a deleted salon');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-status')).toHaveText('Співпрацю завершено');
    await expect(page.getByTestId('master-remove')).toHaveCount(0);
    // The collaboration has ended, so the banner has no removal left to offer.
    await expect(banner).toHaveText(DELETED_SALON_BANNERS.uk.readOnly);
  });

  for (const { code, name } of LANGUAGES) {
    test(`the banner of a Видалений salon offers the removal only where there is one, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { removable, readOnly } = DELETED_SALON_BANNERS[code];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(
          salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
        ),
        'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
        'GET /admin/salons/s1/masters': apiOk({ items: [] }),
        'GET /admin/salons/s1/masters/s1': apiOk(OWNER),
        [`GET ${MASTER_PATH}`]: apiOk(master()),
        'GET /admin/salons/s1/masters/m3': apiOk(master({ masterId: 'm3', status: 'INACTIVE' })),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/roster');
      // Signed in for good: the session is kept, and the cards below open by their addresses.
      await expect(page.getByTestId('card-title')).toBeVisible();

      for (const { masterId, banner, buttons } of [
        { masterId: 's1', banner: readOnly, buttons: 0 },
        { masterId: 'm3', banner: readOnly, buttons: 0 },
        { masterId: 'm2', banner: removable, buttons: 1 },
      ]) {
        await page.goto(`/salons/s1/masters/${masterId}/profile`);
        await expect(page.getByTestId('field-commission')).toBeVisible();
        await expect(page.getByTestId('card-deleted-banner')).toHaveText(banner);
        await expect(page.getByTestId('master-remove')).toHaveCount(buttons);
      }
    });
  }

  test.describe('refused over active Записи', () => {
    const REMOVAL = `DELETE ${MASTER_PATH}`;
    const MARCH_10 = '2027-03-10T08:00:00Z';

    /** The refusal over Записи that start at `starts`. */
    const refusedOver = (starts: readonly string[]): MockResponse =>
      apiError(409, 'MASTER_HAS_ACTIVE_APPOINTMENTS', 'Cannot terminate collaboration', {
        appointmentCount: starts.length,
        appointments: starts.map((startAtUtc, index) => ({
          appointmentId: `a${index}`,
          masterId: 'm2',
          startAtUtc,
          durationMinutes: 45,
          clientName: 'Maria Client',
          serviceNames: ['Стрижка'],
          serviceIds: ['svc1'],
        })),
        timezone: 'Europe/Chisinau',
      });

    /** The day of `iso` in Chișinău, `YYYY-MM-DD`. */
    const dayOf = (iso: string): string =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Chisinau' }).format(new Date(iso));

    /** His card, and «Записи» that answer with those of the period; `asked` keeps each request. */
    const cardWith = (
      starts: readonly string[],
      asked: Record<string, string>[] = [],
    ): MockRoutes => ({
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      ...removable(),
      [REMOVAL]: refusedOver(starts),
      'GET /admin/salons/s1/appointments': (url) => {
        const query = Object.fromEntries(url.searchParams);
        asked.push(query);
        return apiOk({
          timezone: 'Europe/Chisinau',
          items: starts
            .filter((start) => dayOf(start) >= query['from'] && dayOf(start) <= query['to'])
            .map((startTime, index) => ({
              appointmentId: `a${index}`,
              startTime,
              endTime: new Date(Date.parse(startTime) + 45 * 60_000).toISOString(),
              status: 'BOOKED',
              clientName: 'Maria Client',
              masterId: 'm2',
              masterName: 'Ion Popa',
              salonId: 's1',
              serviceNames: ['Стрижка'],
              totalPrice: 350,
              currency: 'MDL',
              isManual: false,
            })),
        });
      },
    });

    const remove = async (page: Page): Promise<void> => {
      await page.getByTestId('master-remove').click();
      await page.getByTestId('reason-input').fill('Owner unreachable');
      await page.getByTestId('reason-confirm').click();
    };

    /** The refusal as the dialog tells it, announced to a screen reader as a toast is. */
    const told = (page: Page) => page.getByTestId('reason-dialog').getByRole('alert');

    for (const { code, name } of LANGUAGES) {
      test(`says how many there are and on which day, and leads to them, in ${name}`, async ({
        page,
        mockBackend,
      }) => {
        const { refused, march, link, booked } = ACTIVE_APPOINTMENTS[code];
        const asked: Record<string, string>[] = [];
        await mockBackend(ADMIN, cardWith([MARCH_10], asked));
        await page.addInitScript(
          (language) => localStorage.setItem('bookme.admin.language', language),
          code,
        );
        await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
        await remove(page);

        await expect(told(page)).toHaveText(`${refused('1', march)} ${link}`);
        await expect(page.locator('.p-toast-message')).toHaveCount(0);
        await expect(page.getByTestId('reason-input')).toHaveValue('Owner unreachable');
        await expect(page.getByTestId('reason-confirm')).toBeEnabled();

        await told(page).getByRole('link', { name: link }).click();
        await expect(page.getByTestId('appointment-row-when')).toContainText(march);
        await expect(page.getByTestId('appointments-filter-status')).toContainText(booked);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect
          .poll(() => asked)
          .toEqual([{ from: '2027-03-10', to: '2027-03-10', status: 'BOOKED', masterId: 'm2' }]);
      });
    }

    test('names each day once and five at most, and leads to as many days as «Записи» can show', async ({
      page,
      mockBackend,
    }) => {
      const { refused, link } = ACTIVE_APPOINTMENTS.uk;
      const asked: Record<string, string>[] = [];
      const january = ['11', '11', '12', '13', '14', '15'].map(
        (day, index) => `2027-01-${day}T${10 + index}:00:00Z`,
      );
      await mockBackend(ADMIN, cardWith([...january, '2027-06-01T08:00:00Z'], asked));
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      await remove(page);

      const days = ['11', '12', '13', '14', '15'].map((day) => `${day} січ. 2027 р.`);
      await expect(told(page)).toContainText(refused('7', `${days.join(', ')}, …`));

      await told(page).getByRole('link', { name: link }).click();
      await expect(page.getByTestId('appointment-row')).toHaveCount(6);
      // As the link says it, with nothing corrected on the way.
      await expect(page).toHaveURL(/\/appointments\?from=2027-01-11&to=2027-04-12&status=BOOKED$/);
      await expect(page.getByTestId('period-note')).toHaveText('');
      await expect.poll(() => asked.length).toBe(1);
    });

    test('without `details`, as an older admin-api answers, it reads as before and leads to his «Записи»', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        ...cardWith([]),
        [REMOVAL]: apiError(409, 'MASTER_HAS_ACTIVE_APPOINTMENTS'),
      });
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      await remove(page);

      const { link } = ACTIVE_APPOINTMENTS.uk;
      await expect(told(page)).toHaveText(
        `У Майстра є активні Записи в цьому Салоні — спершу їх треба скасувати. ${link}`,
      );
      await expect(told(page).getByRole('link', { name: link })).toHaveAttribute(
        'href',
        '/salons/s1/masters/m2/appointments',
      );
      await expect(page.getByTestId('reason-input')).toHaveValue('Owner unreachable');
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
    });

    test('the link opened in a new tab keeps the dialog, which removes him once no Запис is in the way', async ({
      page,
      context,
      mockBackend,
    }) => {
      const routes = cardWith([MARCH_10]);
      const mock = await mockBackend(ADMIN, routes);
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      await remove(page);

      const opened = context.waitForEvent('page');
      await told(page)
        .getByRole('link')
        .click({ modifiers: ['ControlOrMeta'] });
      const beside = await opened;
      await expect(beside.getByTestId('appointment-row')).toHaveCount(1);
      await beside.close();
      await expect(page.getByTestId('reason-input')).toHaveValue('Owner unreachable');

      const removed = holdResponse(apiOk({ removed: true, masterId: 'm2', status: 'INACTIVE' }));
      routes[REMOVAL] = removed.respond;
      routes[`GET ${MASTER_PATH}`] = apiOk(master({ status: 'INACTIVE', updatedAt: REMOVED_AT }));
      await page.getByTestId('reason-confirm').click();
      await removed.requested;
      await expect(told(page)).toHaveCount(0);
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await removed.release();

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText('Співпрацю завершено');
      await expect
        .poll(() => mock.bodies[REMOVAL])
        .toEqual([{ reason: 'Owner unreachable' }, { reason: 'Owner unreachable' }]);
    });

    test('goes with its dialog, not before it, and the next opening is without it', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, cardWith([MARCH_10]));
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      await remove(page);
      await expect(told(page)).toBeVisible();

      const fade = await holdFade(page);
      await page.getByTestId('reason-cancel').click();
      await fade.begun();
      await expect(told(page)).toContainText('10 бер. 2027 р.');
      await fade.end();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

      await page.getByTestId('master-remove').click();
      await expect(page.getByTestId('reason-input')).toHaveValue('');
      await expect(told(page)).toHaveCount(0);
    });

    for (const timezoneId of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
      test.describe(`in a browser in ${timezoneId}`, () => {
        test.use({ timezoneId });

        test('the day is the one of the Салон, for a Запис just after midnight too', async ({
          page,
          mockBackend,
        }) => {
          const { refused, march, link } = ACTIVE_APPOINTMENTS.uk;
          // 00:30 on the 10th in Chișinău.
          await mockBackend(ADMIN, cardWith(['2027-03-09T22:30:00Z']));
          await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
          await remove(page);

          await expect(told(page)).toContainText(refused('1', march));
          await told(page).getByRole('link', { name: link }).click();
          await expect(page.getByTestId('appointment-row-when')).toContainText(march);
          await expect(page).toHaveURL(/from=2027-03-10&to=2027-03-10/);
        });
      });
    }
  });

  for (const [who, path, body] of [
    ['the Власник-майстер', '/admin/salons/s1/masters/s1', OWNER],
    ['an ended collaboration', MASTER_PATH, master({ status: 'INACTIVE' })],
  ] as const) {
    test(`has no button for ${who}`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        [`GET ${path}`]: apiOk(body),
      });
      await signIn(page, ADMIN, `${path.replace('/admin', '')}/profile`);

      await expect(page.getByTestId('master-edit')).toBeVisible();
      await expect(page.getByTestId('master-remove')).toHaveCount(0);
    });
  }
});

test.describe('a Майстер whose collaboration has ended', () => {
  for (const { code, name } of LANGUAGES) {
    test(`is called a former one, and nothing says what a Клієнт sees of him, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { line, link } = FORMER_MASTER[code];
      await mockBackend(ADMIN, cardOf(master({ status: 'INACTIVE' })));
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

      await expect(page.getByTestId('card-context')).toHaveText(line);
      await expect(page.getByTestId('card-context').getByRole('link')).toHaveText([
        'Beauty Lab',
        link,
      ]);
      await expectClientNotes(page, 0);
    });
  }

  test('leads to the card he has today: his own, or the one in his present Салон', async ({
    page,
    mockBackend,
  }) => {
    const own = {
      ...salon(),
      masterId: 'm2',
      name: 'Ion Popa',
      specialization: 'barber',
      salon: {
        salonId: 's1',
        name: 'Beauty Lab',
        status: 'active',
        current: false,
        joinedAt: '2026-02-01T09:00:00.000Z',
        leftAt: '2026-07-01T12:00:00.000Z',
      },
    };
    const joined = {
      ...own.salon,
      salonId: 's2',
      name: 'Nail Studio',
      current: true,
      leftAt: null,
    };
    let reads = 0;
    await mockBackend(ADMIN, {
      ...cardOf(master({ status: 'INACTIVE' })),
      'GET /admin/masters/m2': () => apiOk(reads++ === 0 ? own : { ...own, salon: joined }),
      'GET /admin/salons/s2': apiOk(salon({ salonId: 's2', name: 'Nail Studio' })),
      'GET /admin/salons/s2/masters/m2': apiOk(master()),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('card-present').click();
    await expect(page).toHaveURL(/\/independent-masters\/m2\/profile$/);
    await expect(page.getByTestId('card-former-salon')).toContainText('Beauty Lab');

    // He has joined another Салон since.
    await page.goBack();
    await page.getByTestId('card-present').click();
    await expect(page).toHaveURL(/\/salons\/s2\/masters\/m2\/profile$/);
    await expect(page.getByTestId('card-context')).toHaveText('Майстер салону Nail Studio');
    await expect(page.getByTestId('card-present')).toHaveCount(0);
  });

  test('a working Майстер keeps his line and both notes', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, cardOf(master()));
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await expect(page.getByTestId('card-context')).toHaveText('Майстер салону Beauty Lab');
    await expect(page.getByTestId('card-present')).toHaveCount(0);
    await expectClientNotes(page, 1);
  });

  test('the Власник-майстер who is off booking has not left, yet no Клієнт books him either', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, cardOf({ ...OWNER, status: 'INACTIVE' }));
    await signIn(page, ADMIN, '/salons/s1/masters/s1/profile');

    await expect(page.getByTestId('card-context')).toHaveText('Майстер салону Beauty Lab');
    await expect(page.getByTestId('card-present')).toHaveCount(0);
    await expectClientNotes(page, 0);
  });
});

test.describe('«Історія» of a Майстер салону', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  const row = (auditId: string, action: string, overrides: Record<string, unknown> = {}) => ({
    auditId,
    adminId: 'e2e-user-sub',
    adminEmail: ADMIN.email,
    targetType: 'master',
    targetId: 'm2',
    salonId: 's1',
    action,
    createdAt: '2026-09-21T10:00:00.000Z',
    changes: [],
    reason: null,
    affected: [],
    ...overrides,
  });
  /** The Журнал дій of one Майстер; asked for anybody else's, it refuses. */
  const auditOf = (masterId: string, items: unknown[]) => (url: URL) =>
    url.searchParams.get('target') === `master:${masterId}`
      ? apiOk({ items, nextCursor: null })
      : apiError(422, 'VALIDATION_ERROR');

  test('lists all that was changed of him, in another Салон and as a Незалежний майстер too', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...cardOf(master()),
      'GET /admin/audit': auditOf('m2', [
        row('a6', 'salon.master.update', {
          changes: [{ field: 'specialization', before: 'barber', after: 'hair_specialist' }],
          reason: 'Asked by phone',
        }),
        row('a5', 'salon.master.hours.update'),
        row('a4', 'salon.master.time-off.create'),
        row('a3', 'salon.master.service.create'),
        row('a2', 'salon.master.remove', { salonId: 's9' }),
        row('a1', 'master.block', { salonId: null }),
      ]),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');

    await page.getByTestId('card-tab').filter({ hasText: 'Історія' }).click();

    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2\/history$/);
    const entries = page.getByTestId('history-entry');
    await expect(entries.getByRole('heading')).toHaveText([
      'Зміна даних Майстра салону',
      'Зміна тижневих годин Майстра',
      'Створення Відсутності Майстра',
      'Додавання Копії послуги Майстру',
      'Вилучення Майстра зі Списку майстрів',
      'Блокування Майстра',
    ]);
    const change = entries.nth(0);
    await expect(change).toContainText(ADMIN.email);
    await expect(change).toContainText('Asked by phone');
    // 10:00Z is 13:00 in Chișinău in September, on the Салон's clock.
    await expect(change).toContainText('13:00');
    await expect(change.getByTestId('history-change')).toHaveText(
      /Спеціалізація\s*Барбер\s*Спеціаліст з волосся/,
    );
  });

  test('says in which Салон each change was made, and leads to its card', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...cardOf(master()),
      'GET /admin/salons/s9': apiOk(salon({ salonId: 's9', name: 'Nail Studio' })),
      'GET /admin/audit': auditOf('m2', [
        row('a5', 'salon.master.update', { salonName: 'Beauty Lab' }),
        row('a4', 'salon.master.remove', { salonId: 's9', salonName: 'Nail Studio' }),
        // The backend has no name for the Салон.
        row('a3', 'salon.master.update', { salonId: 's-gone', salonName: null }),
        // A backend older than the field.
        row('a2', 'salon.master.update'),
        // Changed as a Незалежний майстер.
        row('a1', 'master.block', { salonId: null }),
      ]),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/history');

    const entries = page.getByTestId('history-entry');
    await expect(entries).toHaveCount(5);
    await expect(page.getByTestId('history-target')).toHaveText([
      'Майстер · Салон «Beauty Lab»',
      'Майстер · Салон «Nail Studio»',
      'Майстер · Салон «s-gone»',
    ]);
    await expect(entries.nth(3).getByTestId('history-target')).toHaveCount(0);
    await expect(entries.nth(4).getByTestId('history-target')).toHaveCount(0);

    const nail = entries.nth(1).getByTestId('audit-salon');
    // Told from the muted text around it, as a link of the Журнал дій is.
    await expect(nail).toHaveCSS('color', 'rgb(245, 158, 12)');
    await nail.click();

    await expect(page).toHaveURL(/\/salons\/s9(\/profile)?$/);
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
  });

  test('names the послуга whose Копія was changed or taken away', async ({ page, mockBackend }) => {
    const held = { name: 'Haircut', durationMinutes: 45, price: 700, currency: 'MDL' };
    await mockBackend(ADMIN, {
      ...cardOf(master()),
      'GET /admin/audit': auditOf('m2', [
        row('a2', 'salon.master.service.remove', {
          changes: [{ field: 'services.svc1', before: held, after: null }],
          serviceNames: { svc1: 'Haircut' },
        }),
        row('a1', 'salon.master.service.update', {
          changes: [{ field: 'services.svc1.price', before: 650, after: 700 }],
          serviceNames: { svc1: 'Haircut' },
        }),
      ]),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/history');

    await expect(page.getByTestId('history-change')).toHaveText([
      /^\s*Послуга «Haircut»\s*Haircut · 45\sхв · 700\sMDL\s*—/,
      /^\s*Послуга «Haircut» · Ціна\s*650\sMDL\s*700\sMDL/,
    ]);
  });

  for (const { who, link, action } of [
    { who: 'the Власник-майстер', link: OWNER, action: 'salon.master.update' },
    {
      who: 'a Майстер whose collaboration has ended',
      link: master({ status: 'INACTIVE' }),
      action: 'salon.master.remove',
    },
  ]) {
    test(`is on the card of ${who}`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, {
        ...cardOf(link),
        'GET /admin/audit': auditOf(link.masterId, [
          row('a1', action, { targetId: link.masterId, salonName: 'Beauty Lab' }),
        ]),
      });
      await signIn(page, ADMIN, `/salons/s1/masters/${link.masterId}/profile`);

      await page.getByTestId('card-tab').filter({ hasText: 'Історія' }).click();

      await expect(page.getByTestId('history-entry')).toHaveCount(1);
      await expect(page.getByTestId('history-target')).toHaveText('Майстер · Салон «Beauty Lab»');
    });
  }

  test('speaks of the Майстер when nothing was changed yet', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { ...cardOf(master()), 'GET /admin/audit': auditOf('m2', []) });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/history');

    await expect(page.getByTestId('history-empty')).toHaveText('Дій над цим Майстром ще не було.');
  });
});

test.describe('salon invites', () => {
  test('shows status, email and expiry on the salon’s clock — read-only', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/invites': apiOk({
        items: [
          invite(),
          invite({
            inviteId: 'i2',
            email: 'gone@bookme.md',
            status: 'EXPIRED',
            deliveryFailed: true,
          }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/invites');

    const rows = page.getByTestId('invite-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('new.master@bookme.md');
    await expect(rows.nth(0).getByTestId('invite-status')).toHaveText('Очікує');
    await expect(rows.nth(0).getByTestId('invite-expiresAt')).toContainText('8 вер. 2026');
    await expect(rows.nth(1).getByTestId('invite-status')).toHaveText('Термін вичерпано');
    await expect(rows.nth(1).getByTestId('invite-delivery-failed')).toBeVisible();
    await expect(page.getByTestId('invites-more')).toHaveCount(0);
    // Read-only: nothing to send, resend or revoke. Scoped to the tab — the card's own header
    // carries the Блокування action, which is about the profile, not about these invitations.
    await expect(page.locator('app-salon-invites-tab').getByRole('button')).toHaveCount(0);
  });

  test('pages through older Інвайти by cursor', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/invites': (url) =>
        url.searchParams.get('cursor') === 'next-1'
          ? apiOk({
              items: [invite({ inviteId: 'i2', email: 'older@bookme.md' })],
              nextCursor: null,
            })
          : apiOk({ items: [invite()], nextCursor: 'next-1' }),
    });
    await signIn(page, ADMIN, '/salons/s1/invites');

    await page.getByTestId('invites-more').click();

    await expect(page.getByTestId('invite-row')).toHaveCount(2);
    await expect(page.getByTestId('invites-more')).toHaveCount(0);
  });

  for (const { code, name } of LANGUAGES) {
    test(`an empty list speaks of the last days only and says how long a row lives, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const { empty, note } = NO_RECENT_INVITES[code];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        'GET /admin/salons/s1/invites': apiOk({ items: [], nextCursor: null }),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, '/salons/s1/invites');

      await expect(page.getByTestId('invites-empty')).toHaveText(empty);
      await expect(page.getByTestId('invites-note')).toHaveText(note);
    });
  }
});
