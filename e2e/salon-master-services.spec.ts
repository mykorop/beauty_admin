import type { Locator } from '@playwright/test';
import { apiError, apiOk } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { expectMarked, expectUnmarked } from './fixtures/field';
import { choose, heightOf, openSelect, optionNames, optionsOf, searchOf } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const COPIES_PATH = '/admin/salons/s1/masters/m2/services';
const TAB = '/salons/s1/masters/m2/services';
const REMOVAL = `DELETE ${COPIES_PATH}/svc1`;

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

const catalogService = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 1,
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  ...overrides,
});

/** A Копія with the master's own price and duration, next to the Каталог's. */
const copy = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 45,
  price: 700,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  catalog: { durationMinutes: 30, price: 500, isActive: true },
  createdAt: '2026-04-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  ...overrides,
});

const BEARD = catalogService({
  serviceId: 'svc2',
  name: 'Beard trim',
  category: 'beard_and_mustache',
  durationMinutes: 20,
  price: 250,
  masterCopyCount: 0,
});
/** What a screen reader calls it in the list a new Копія is chosen from. */
const BEARD_OPTION = 'Beard trim · Барберинг · 20 хв · 250 MDL';

/** What is said of a Копія that goes, with 3 Записи ahead, and of one that is gone already. */
const WORDS = {
  uk: {
    question:
      'Копію послуги «Haircut» (1 250 MDL / год, 45 хв) буде прибрано. Власна ціна й тривалість Майстра зникнуть разом із нею.',
    upcoming:
      'Майбутніх Записів на цю послугу: 3. Вони лишаються чинними, але Клієнт, Салон і Майстер не зможуть перенести їх, не змінивши Майстра чи послугу. З панелі їх перенести можна.',
    gone: 'Копію послуги «Haircut» уже прибрано.',
  },
  ru: {
    question:
      'Копия услуги «Haircut» (1 250 MDL / час, 45 мин) будет убрана. Собственные цена и длительность Мастера исчезнут вместе с ней.',
    upcoming:
      'Будущих Записей на эту услугу: 3. Они остаются в силе, но Клиент, Салон и Мастер не смогут перенести их, не сменив Мастера или услугу. Из панели их перенести можно.',
    gone: 'Копия услуги «Haircut» уже убрана.',
  },
  ro: {
    question:
      'Copia serviciului „Haircut” (1.250 MDL / oră, 45 min) va fi eliminată. Prețul și durata proprii ale Maestrului dispar odată cu ea.',
    upcoming:
      'Programări viitoare la acest serviciu: 3. Rămân valabile, dar Clientul, Salonul și Maestrul nu le vor putea muta fără a schimba Maestrul sau serviciul. Din panou pot fi mutate.',
    gone: 'Copia serviciului „Haircut” a fost deja eliminată.',
  },
};

/** What the price of a Копія takes. */
const PRICE_LIMIT = 'Ціле число без крапки й коми, від 0 до 10\u00a0000\u00a0000.';

const STEP = { timeout: 2_000 };
const ALL = { timeout: 30_000 };

/**
 * These options and no others, in this order, whichever spaces they are written with; opened again
 * when the list closed meanwhile.
 */
const expectOffered = (select: Locator, names: string[], typed = ''): Promise<void> =>
  expect(async () => {
    await openSelect(select);
    await searchOf(select).fill(typed, STEP);
    await expect
      .poll(async () => (await optionNames(select)).map((name) => name.replace(/\s/g, ' ')), STEP)
      .toEqual(names);
  }).toPass(ALL);

/** The mark of a Прихована послуга, what is said of its Копія, and the note under the table. */
const COPY_TEXTS = {
  uk: {
    mark: 'Прихована від Клієнтів',
    reason:
      'Послугу приховано від Клієнтів у Каталозі — Клієнти її не бачать, записує лише бізнес.',
    note: 'Запис створюється за ціною й тривалістю Копії. Каталог послуг Салону звідси не змінюється.',
  },
  ru: {
    mark: 'Скрыта от Клиентов',
    reason: 'Услуга скрыта от Клиентов в Каталоге — Клиенты её не видят, записывает только бизнес.',
    note: 'Запись создаётся по цене и длительности Копии. Каталог услуг Салона отсюда не меняется.',
  },
  ro: {
    mark: 'Ascuns de Clienți',
    reason:
      'Serviciul este ascuns de Clienți în Catalog — Clienții nu îl văd, îi programează doar businessul.',
    note: 'Programarea se face la prețul și durata Copiei. Catalogul de servicii al Salonului nu se modifică de aici.',
  },
} as const;
const HIDDEN_IN_CATALOG = {
  durationMinutes: 30,
  price: 500,
  isActive: true,
  hiddenFromClients: true,
};

const base = (
  copies: unknown[],
  catalog: unknown[] = [catalogService()],
  salonOverrides = {},
  bookingCounts: Record<string, number> = {},
) => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon(salonOverrides)),
  'GET /admin/salons/s1/masters/m2': apiOk(MASTER),
  'GET /admin/salons/s1/services': apiOk({ items: catalog, bookingCounts: {} }),
  [`GET ${COPIES_PATH}`]: apiOk({ items: copies, bookingCounts }),
});

test.describe('salon master service copies', () => {
  test('lists the Копії with their own price and duration next to the Каталог values', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      base(
        [
          copy(),
          copy({
            serviceId: 'svc2',
            name: 'Beard trim',
            category: 'beard_and_mustache',
            durationMinutes: 20,
            price: 250,
            catalog: { durationMinutes: 20, price: 250, isActive: false },
          }),
          copy({
            serviceId: 'svc3',
            name: 'Styling',
            category: 'styling',
            isActive: false,
            catalog: null,
          }),
        ],
        undefined,
        undefined,
        { svc1: 14, svc3: 2 },
      ),
    );
    await signIn(page, ADMIN, TAB);

    const rows = page.getByTestId('copy-row');
    await expect(rows).toHaveCount(3);
    // How many Записи of each he has taken here; nobody booked the beard trim.
    await expect(page.getByTestId('copy-row-bookings')).toHaveText(['14', '0', '2']);
    await expect(rows.nth(0).getByTestId('copy-row-name')).toHaveText('Haircut');
    await expect(rows.nth(0).getByTestId('copy-row-category')).toHaveText('Стрижки');
    // No line ends between a number and its unit: a string here would match an ordinary space too.
    await expect(rows.nth(0).getByTestId('copy-row-duration')).toHaveText(/45\u00a0хв/);
    await expect(rows.nth(0).getByTestId('copy-row-catalog-duration')).toHaveText(/30\u00a0хв/);
    await expect(rows.nth(0).getByTestId('copy-row-price')).toHaveText(/700\u00a0MDL/);
    await expect(rows.nth(0).getByTestId('copy-row-catalog-price')).toHaveText(/500\u00a0MDL/);
    await expect(rows.nth(0).getByTestId('copy-row-active')).toHaveText('Активна');
    await expect(rows.nth(0).getByTestId('copy-row-not-offered')).toHaveCount(0);

    // Switched on, yet nobody can book it: the Каталог service is deactivated.
    await expect(rows.nth(1).getByTestId('copy-row-not-offered')).toContainText(
      'деактивовано в Каталозі',
    );
    // A switched-off Копія says so itself; the Каталог no longer holds its service.
    await expect(rows.nth(2).getByTestId('copy-row-active')).toHaveText('Деактивована');
    await expect(rows.nth(2).getByTestId('copy-row-catalog-price')).toHaveText('—');
    await expect(rows.nth(2).getByTestId('copy-row-not-offered')).toHaveCount(0);
    await expect(page.getByTestId('copies-note')).toBeVisible();
  });

  test('marks the Копія of a Прихована послуга, and says why no Клієнт sees it', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      base([
        copy({ catalog: HIDDEN_IN_CATALOG }),
        copy({ serviceId: 'svc2', isActive: false, catalog: HIDDEN_IN_CATALOG }),
        copy({ serviceId: 'svc3', catalog: { ...HIDDEN_IN_CATALOG, isActive: false } }),
        copy({ serviceId: 'svc4', catalog: { ...HIDDEN_IN_CATALOG, hiddenFromClients: false } }),
        // As an older admin-api answers.
        copy({ serviceId: 'svc5' }),
      ]),
    );
    await signIn(page, ADMIN, TAB);

    const rows = page.getByTestId('copy-row');
    await expect(rows).toHaveCount(5);
    const mark = (index: number) => rows.nth(index).getByTestId('copy-row-hidden');
    const reason = (index: number) => rows.nth(index).getByTestId('copy-row-not-offered');
    await expect(rows.nth(0).getByTestId('copy-row-active')).toHaveText('Активна');
    await expect(mark(0)).toHaveText(COPY_TEXTS.uk.mark);
    await expect(reason(0)).toHaveText(COPY_TEXTS.uk.reason);
    // Off itself, it needs no reason.
    await expect(rows.nth(1).getByTestId('copy-row-active')).toHaveText('Деактивована');
    await expect(mark(1)).toHaveText(COPY_TEXTS.uk.mark);
    await expect(reason(1)).toHaveCount(0);
    // Switched off in the Каталог too: the business does not book it either.
    await expect(mark(2)).toHaveText(COPY_TEXTS.uk.mark);
    await expect(reason(2)).toHaveText('Послугу деактивовано в Каталозі — Клієнти її не бачать.');
    for (const index of [3, 4]) {
      await expect(mark(index)).toHaveCount(0);
      await expect(reason(index)).toHaveCount(0);
    }

    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expect(mark(0)).toHaveText(COPY_TEXTS[code].mark);
      await expect(reason(0)).toHaveText(COPY_TEXTS[code].reason);
      await expect(page.getByTestId('copies-note')).toHaveText(COPY_TEXTS[code].note);
    }
  });

  test('says in the form that it is a Прихована послуга, and offers nothing to change it', async ({
    page,
    mockBackend,
  }) => {
    const hidden = { ...BEARD, hiddenFromClients: true };
    const styling = catalogService({ serviceId: 'svc3', name: 'Styling', category: 'styling' });
    await mockBackend(
      ADMIN,
      base([copy({ catalog: HIDDEN_IN_CATALOG })], [catalogService(), hidden, styling]),
    );
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-edit').click();
    await expect(page.getByTestId('copy-hidden')).toHaveText(COPY_TEXTS.uk.mark);
    await expect(page.getByTestId('copy-form').getByRole('checkbox')).toHaveCount(1);
    await page.getByTestId('copy-cancel').click();

    // A new one says it as soon as such a послуга is chosen.
    await page.getByTestId('copy-new').click();
    const service = page.getByTestId('copy-service');
    await choose(service, BEARD_OPTION, undefined, 'Beard trim');
    await expect(page.getByTestId('copy-hidden')).toHaveText(COPY_TEXTS.uk.mark);
    await choose(service, 'Styling · Укладка · 30 хв · 500 MDL', undefined, 'Styling');
    await expect(page.getByTestId('copy-hidden')).toHaveCount(0);
  });

  test('does not say that the business books a Прихована послуга with a Майстер whose співпраця has ended', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([copy({ catalog: HIDDEN_IN_CATALOG })]),
      'GET /admin/salons/s1/masters/m2': apiOk({ ...MASTER, status: 'INACTIVE' }),
    });
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('copy-row-hidden')).toHaveText(COPY_TEXTS.uk.mark);
    await expect(page.getByTestId('copy-row-not-offered')).toHaveCount(0);
  });

  test('edits price, duration and activity of a Копія — only what changed', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([copy()]),
      [`PATCH ${COPIES_PATH}/svc1`]: apiOk(
        copy({ price: 800, isActive: false, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-edit').click();
    await expect(page.getByTestId('copy-service-name')).toHaveText('Haircut');
    await expect(page.getByTestId('copy-catalog-price')).toHaveText(/500\u00a0MDL/);
    await expect(page.getByTestId('copy-catalog-duration')).toHaveText(/30\u00a0хв/);
    await expect(page.getByTestId('copy-save')).toBeDisabled();

    // Typed over and put back is not a change.
    await page.getByTestId('copy-duration').fill('60');
    await page.getByTestId('copy-duration').fill('45');
    await expect(page.getByTestId('copy-save')).toBeDisabled();

    await page.getByTestId('copy-price').fill('800');
    await page.getByTestId('copy-active').click();
    await page.getByTestId('copy-reason').fill('Owner asked by phone');
    await page.getByTestId('copy-save').click();

    await expect(page.getByTestId('copy-row-price')).toContainText('800 MDL');
    await expect(page.getByTestId('copy-row-active')).toHaveText('Деактивована');
    expect(mock.bodies[`PATCH ${COPIES_PATH}/svc1`]).toEqual([
      {
        updatedAt: '2026-06-01T00:00:00.000Z',
        price: 800,
        isActive: false,
        reason: 'Owner asked by phone',
      },
    ]);
  });

  test('refuses a price or a duration with a comma or a point, and says what it takes', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, base([copy()]));
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('copy-edit').click();

    for (const [field, stored, wrong, says] of [
      ['copy-price', '700', ['1.000', '150,50', '10000001', ''], PRICE_LIMIT],
      [
        'copy-duration',
        '45',
        ['37,5', '0', '721', ''],
        'Ціле число без крапки й коми, від 1 до 720.',
      ],
    ] as const) {
      const input = page.getByTestId(field);
      for (const typed of wrong) {
        await input.fill(typed);
        await expect(input, `${field} «${typed}»`).toHaveAccessibleDescription(says);
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByTestId('copy-save')).toBeDisabled();
      }

      // Put back, it is neither a mistake nor a change.
      await input.fill(stored);
      await expect(input).toHaveAccessibleDescription('');
      await expect(page.getByTestId('copy-save')).toBeDisabled();
    }
  });

  test('saves a price of 10 000 000', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([copy()]),
      [`PATCH ${COPIES_PATH}/svc1`]: apiOk(copy({ price: 10_000_000 })),
    });
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('copy-edit').click();

    await page.getByTestId('copy-price').fill('10000000');
    await expectUnmarked(page.getByTestId('copy-price'));
    await page.getByTestId('copy-save').click();

    await expect(page.getByTestId('copy-form')).toHaveCount(0);
    expect(mock.bodies[`PATCH ${COPIES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', price: 10_000_000 },
    ]);
  });

  test('says of a price stored above the limit what it takes, and saves the duration beside it', async ({
    page,
    mockBackend,
  }) => {
    const stored = copy({ price: 25_000_000 });
    const mock = await mockBackend(ADMIN, {
      ...base([stored]),
      [`PATCH ${COPIES_PATH}/svc1`]: apiOk({ ...stored, durationMinutes: 60 }),
    });
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('copy-edit').click();

    await expect(page.getByTestId('copy-price')).toHaveValue('25000000');
    await expectMarked(page.getByTestId('copy-price'), PRICE_LIMIT);
    await expectUnmarked(page.getByTestId('copy-duration'));

    await page.getByTestId('copy-duration').fill('60');
    await page.getByTestId('copy-save').click();
    await expect(page.getByTestId('copy-form')).toHaveCount(0);
    expect(mock.bodies[`PATCH ${COPIES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', durationMinutes: 60 },
    ]);
  });

  test('says at once that a new Копія starts from a price above the limit, and does not send it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(
      ADMIN,
      base([copy()], [catalogService(), { ...BEARD, price: 25_000_000 }]),
    );
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('copy-new').click();
    await expectUnmarked(page.getByTestId('copy-price'));

    await choose(
      page.getByTestId('copy-service'),
      BEARD_OPTION.replace('250', '25\u00a0000\u00a0000'),
      undefined,
      'Beard trim',
    );
    await expectMarked(page.getByTestId('copy-price'), PRICE_LIMIT);

    await page.getByTestId('copy-save').click();
    await expect(page.getByTestId('copy-price')).toBeFocused();
    expect(mock.bodies[`POST ${COPIES_PATH}`]).toBeUndefined();
  });

  test('adds a Копія from the Каталог, starting from its price and duration', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([copy()], [catalogService(), BEARD]),
      [`POST ${COPIES_PATH}`]: {
        status: 201,
        body: apiOk(
          copy({
            serviceId: 'svc2',
            name: 'Beard trim',
            category: 'beard_and_mustache',
            durationMinutes: 20,
            price: 300,
            catalog: { durationMinutes: 20, price: 250, isActive: true },
          }),
        ).body,
      },
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-new').click();
    await expect(page.getByTestId('copy-save')).toBeDisabled();

    // Only what the master does not hold yet is on offer.
    const service = page.getByTestId('copy-service');
    await expectOffered(service, [BEARD_OPTION]);
    await choose(service, BEARD_OPTION, undefined, 'Beard trim');

    await expect(page.getByTestId('copy-price')).toHaveValue('250');
    await expect(page.getByTestId('copy-duration')).toHaveValue('20');
    await page.getByTestId('copy-price').fill('300');
    await page.getByTestId('copy-save').click();

    await expect(page.getByTestId('copy-row')).toHaveCount(2);
    await expect(page.getByTestId('copy-row').nth(1).getByTestId('copy-row-price')).toContainText(
      '300 MDL',
    );
    expect(mock.bodies[`POST ${COPIES_PATH}`]).toEqual([
      { serviceId: 'svc2', price: 300, durationMinutes: 20 },
    ]);
    // Every Каталог service is now held.
    await expect(page.getByTestId('copy-new')).toBeDisabled();
    await expect(page.getByTestId('copy-new-none')).toBeVisible();
  });

  test('a press on a new Копія without a service marks the list, and sends nothing', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, base([copy()], [catalogService(), BEARD]));
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('copy-new').click();
    const service = page.getByTestId('copy-service').getByRole('combobox');

    await page.getByTestId('copy-price').fill('300');
    await expectUnmarked(service);
    await page.getByTestId('copy-save').click();

    await expectMarked(service, 'Оберіть значення зі списку.');
    await expectMarked(
      page.getByTestId('copy-duration'),
      'Ціле число без крапки й коми, від 1 до 720.',
    );
    await expect(service).toBeFocused();
    expect(mock.bodies[`POST ${COPIES_PATH}`]).toBeUndefined();

    // Choosing one fills in the rest.
    await choose(page.getByTestId('copy-service'), BEARD_OPTION, undefined, 'Beard trim');
    await expectUnmarked(service);
    await expectUnmarked(page.getByTestId('copy-duration'));
    await expect(page.getByTestId('copy-save')).toBeEnabled();
  });

  test('tells two services of one name apart when a Копія is added', async ({
    page,
    mockBackend,
  }) => {
    const namesake = (serviceId: string, overrides: Record<string, unknown>) =>
      catalogService({
        serviceId,
        name: 'QA Укладка',
        durationMinutes: 45,
        price: 250,
        ...overrides,
      });
    const mock = await mockBackend(ADMIN, {
      ...base(
        [],
        [
          namesake('svc-off', { category: 'makeup', isActive: false }),
          namesake('svc-styling', { category: 'styling' }),
          BEARD,
          namesake('svc-haircut', { category: 'haircut', price: 1250, priceUnit: 'PER_HOUR' }),
        ],
      ),
      [`POST ${COPIES_PATH}`]: {
        status: 201,
        body: apiOk(copy({ serviceId: 'svc-haircut' })).body,
      },
    });
    await signIn(page, ADMIN, TAB);
    await page.getByTestId('copy-new').click();
    const service = page.getByTestId('copy-service');
    const styling = 'QA Укладка · Укладка · 45 хв · 250 MDL';
    const haircut = 'QA Укладка · Стрижки · 45 хв · 1 250 MDL / год';
    const off = 'QA Укладка · Деактивована · Макіяж · 45 хв · 250 MDL';

    // Active ones first, then by name; those of one name as the Каталог has them.
    await expectOffered(service, [BEARD_OPTION, styling, haircut, off]);
    // Found by the name, and by the Категорія послуги, which no name here says.
    await expectOffered(service, [styling, haircut, off], 'укладка');
    await expectOffered(service, [haircut], 'стриж');

    // The field shows the name; which one it is stays a pointer, or a screen reader, away.
    await choose(service, haircut, 'стриж', 'QA Укладка');
    await expect(service.getByRole('combobox')).toHaveAccessibleName('Послуга Каталогу');
    await service.getByRole('combobox').hover();
    await expect(page.getByRole('tooltip')).toHaveText(haircut);
    await expect(page.getByTestId('copy-price')).toHaveValue('1250');

    await page.getByTestId('copy-save').click();
    await expect(page.getByTestId('copy-row')).toHaveCount(1);
    expect(mock.bodies[`POST ${COPIES_PATH}`]).toEqual([
      { serviceId: 'svc-haircut', price: 1250, durationMinutes: 45 },
    ]);
  });

  for (const width of [390, 1440]) {
    test(`cuts a long name at ${width} px, never the line under it`, async ({
      page,
      mockBackend,
    }) => {
      const name =
        `Комплексний догляд за волоссям ${'із професійною косметикою '.repeat(5)}`.trim();
      const details = 'Деактивована · Воскова депіляція і шугаринг · 120 хв · 12 500 MDL / год';
      const long = catalogService({
        serviceId: 'svc-long',
        name,
        category: 'waxing',
        durationMinutes: 120,
        price: 12500,
        priceUnit: 'PER_HOUR',
        isActive: false,
      });
      await mockBackend(ADMIN, base([], [BEARD, long]));
      await page.setViewportSize({ width, height: 844 });
      await signIn(page, ADMIN, TAB);
      await page.getByTestId('copy-new').click();
      const service = page.getByTestId('copy-service');
      const height = await heightOf(service);

      const option = (text: string) => optionsOf(service).getByText(text, { exact: true });
      const isCut = (text: string) =>
        option(text).evaluate((line) => line.scrollWidth > line.clientWidth, null, STEP);
      const sizeOf = async (locator: Locator) => (await locator.boundingBox(STEP))!;
      // Again until the list stands still: it grows while it opens.
      await expect(async () => {
        await openSelect(service);
        expect(await isCut(name)).toBe(true);
        expect((await sizeOf(option(name))).height).toBe(
          (await sizeOf(option('Beard trim'))).height,
        );
        expect(await isCut(details)).toBe(false);
        // Nor does the name make the list wider than its field.
        const list = await sizeOf(service.locator('.p-select-overlay'));
        expect(list.width).toBeCloseTo((await sizeOf(service)).width, 0);
      }).toPass(ALL);

      await choose(service, `${name} · ${details}`, undefined, name);
      expect(await heightOf(service)).toBe(height);
    });
  }

  test('removes a Копія only once the question is confirmed, with the reason typed in it', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([copy()]),
      [REMOVAL]: apiOk({ removed: true, serviceId: 'svc1' }),
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-remove').click();
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('copy-row')).toHaveCount(1);
    await expect(page.getByTestId('copy-remove')).toBeFocused();

    await page.getByTestId('copy-remove').click();
    await page.getByTestId('reason-input').fill('Owner asked by phone');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('copies-empty')).toBeVisible();
    await expect(page.getByText('Копію прибрано.')).toBeVisible();
    // «Прибрати» went with its row.
    await expect(page.locator('main')).toBeFocused();
    // Once, by the confirmation alone: the cancelled question has sent nothing.
    expect(mock.bodies[REMOVAL]).toEqual([{ reason: 'Owner asked by phone' }]);
    // The service is back among what can be added.
    await expect(page.getByTestId('copy-new')).toBeEnabled();
  });

  test('removes a Копія without a reason too, and then sends no body', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([copy()]),
      [REMOVAL]: apiOk({ removed: true, serviceId: 'svc1' }),
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-remove').click();
    await expect(page.getByTestId('reason-input')).toHaveAccessibleName('Причина (необов’язково)');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('copies-empty')).toBeVisible();
    expect(mock.bodies[REMOVAL]).toEqual([null]);
  });

  for (const { code } of LANGUAGES) {
    for (const width of [1024, 1440]) {
      test(`names the Копія and the Записи it leaves behind, in ${code} at ${width} px`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(ADMIN, {
          ...base([]),
          [`GET ${COPIES_PATH}`]: apiOk({
            items: [copy({ price: 1250, priceUnit: 'PER_HOUR' })],
            bookingCounts: { svc1: 14 },
            upcomingBookingCounts: { svc1: 3 },
          }),
        });
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (language) => localStorage.setItem('bookme.admin.language', language),
          code,
        );
        await signIn(page, ADMIN, TAB);

        await page.getByTestId('copy-remove').click();
        const question = page.getByTestId('copy-remove-question');
        await expect(question).toHaveText(WORDS[code].question);
        await expect(question).toBeInViewport({ ratio: 1 });
        const left = page.getByTestId('copy-remove-upcoming');
        await expect(left).toHaveText(WORDS[code].upcoming);
        await expect(left).toBeInViewport({ ratio: 1 });
        await page.getByTestId('reason-cancel').click();
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

        // Switched off, the Копія leaves the same Записи behind; the form says so before the save.
        await page.getByTestId('copy-edit').click();
        const active = page.getByTestId('copy-active').getByRole('checkbox');
        await expect(active).toBeChecked();
        await expect(page.getByTestId('copy-upcoming')).toHaveCount(0);
        await active.click();
        await expect(page.getByTestId('copy-upcoming')).toHaveText(WORDS[code].upcoming);
        await active.click();
        await expect(page.getByTestId('copy-upcoming')).toHaveCount(0);
      });
    }
  }

  for (const [answer, counts] of [
    ['counts none ahead', { upcomingBookingCounts: { svc1: 0, svc2: 3 } }],
    ['has the Копія in no count', { upcomingBookingCounts: {} }],
    ['is an older one, without the counts', {}],
  ] as const) {
    test(`says nothing of Записи when the answer ${answer}`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, {
        ...base([]),
        [`GET ${COPIES_PATH}`]: apiOk({ items: [copy()], bookingCounts: { svc1: 14 }, ...counts }),
      });
      await signIn(page, ADMIN, TAB);

      await page.getByTestId('copy-remove').click();
      await expect(page.getByTestId('copy-remove-question')).toHaveText(
        /^Копію послуги «Haircut» \(700\u00a0MDL, 45\u00a0хв\) буде прибрано\./,
      );
      await expect(page.getByTestId('copy-remove-upcoming')).toHaveCount(0);
      await page.getByTestId('reason-cancel').click();

      await page.getByTestId('copy-edit').click();
      await page.getByTestId('copy-active').getByRole('checkbox').click();
      // The form has taken the switch, so the line would stand by now.
      await expect(page.getByTestId('copy-save')).toBeEnabled();
      await expect(page.getByTestId('copy-upcoming')).toHaveCount(0);
    });
  }

  test('says of a Копія already off how many Записи are ahead when it goes, not when it is switched on', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([]),
      [`GET ${COPIES_PATH}`]: apiOk({
        items: [copy({ isActive: false })],
        bookingCounts: {},
        upcomingBookingCounts: { svc1: 3 },
      }),
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-remove').click();
    await expect(page.getByTestId('copy-remove-upcoming')).toContainText(
      'Майбутніх Записів на цю послугу: 3.',
    );
    await page.getByTestId('reason-cancel').click();

    await page.getByTestId('copy-edit').click();
    await page.getByTestId('copy-active').getByRole('checkbox').click();
    await expect(page.getByTestId('copy-save')).toBeEnabled();
    await expect(page.getByTestId('copy-upcoming')).toHaveCount(0);
  });

  test('offers to reload when the Копія was edited meanwhile', async ({ page, mockBackend }) => {
    let reads = 0;
    await mockBackend(ADMIN, {
      ...base([]),
      [`GET ${COPIES_PATH}`]: () =>
        apiOk({
          items: [
            reads++ === 0 ? copy() : copy({ price: 750, updatedAt: '2026-09-21T10:00:00.000Z' }),
          ],
        }),
      [`PATCH ${COPIES_PATH}/svc1`]: apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-edit').click();
    await page.getByTestId('copy-price').fill('800');
    await page.getByTestId('copy-save').click();

    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();
    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(page.getByTestId('copy-price')).toHaveValue('750');

    // What the reload brought is the table's too, whether or not anything is saved after it.
    await page.getByTestId('copy-cancel').click();
    await expect(page.getByTestId('copy-row-price')).toContainText('750');
  });

  test('is read-only inside a Видалений salon', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, base([copy()], [catalogService(), BEARD], { status: 'deleted' }));
    await signIn(page, ADMIN, TAB);

    await expect(page.getByTestId('copy-row')).toHaveCount(1);
    await expect(page.getByTestId('copy-new')).toHaveCount(0);
    await expect(page.getByTestId('copy-edit')).toHaveCount(0);
    await expect(page.getByTestId('copy-remove')).toHaveCount(0);
  });

  test('words an added and a removed Копія in the Журнал дій as a line, not as raw data', async ({
    page,
    mockBackend,
  }) => {
    const entry = (auditId: string, action: string, before: unknown, after: unknown) => ({
      auditId,
      adminId: 'e2e-user-sub',
      adminEmail: ADMIN.email,
      targetType: 'master',
      targetId: 'm2',
      salonId: 's1',
      action,
      createdAt: '2026-09-21T10:00:00.000Z',
      changes: [{ field: 'services.svc1', before, after }],
      reason: null,
      affected: [],
    });
    const held = {
      name: 'Haircut',
      durationMinutes: 45,
      price: 700,
      currency: 'MDL',
      priceUnit: '',
      isActive: true,
    };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({
        items: [
          entry('a2', 'salon.master.service.remove', held, null),
          entry('a1', 'salon.master.service.create', null, held),
          entry(
            'a0',
            'salon.master.service.remove',
            { ...held, priceUnit: 'PER_HOUR', isActive: false },
            null,
          ),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    const rows = page.getByTestId('audit-row');
    await expect(rows.nth(0)).toContainText('Прибирання Копії послуги Майстра');
    await expect(rows.nth(1)).toContainText('Додавання Копії послуги Майстру');

    await rows.nth(0).getByTestId('audit-row-toggle').click();
    const change = page.getByTestId('history-change');
    await expect(change).toContainText('Послуга');
    await expect(change).toContainText('Haircut · 45 хв · 700 MDL');
    await expect(change).not.toContainText('{');
    await expect(change).not.toContainText('Деактивована');

    // After a removal the row is all that is left of the Копія: that it was off is told here only.
    await rows.nth(0).getByTestId('audit-row-toggle').click();
    await rows.nth(2).getByTestId('audit-row-toggle').click();
    await expect(change).toContainText('Haircut · 45 хв · 700 MDL / год · Деактивована');
  });

  for (const { code } of LANGUAGES) {
    test(`drops a Копія the Власник салону removed first, and says so by name, in ${code}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, { ...base([copy()]), [REMOVAL]: apiError(404, 'NOT_FOUND') });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      await signIn(page, ADMIN, TAB);

      await page.getByTestId('copy-remove').click();
      await page.getByTestId('reason-confirm').click();

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('copies-empty')).toBeVisible();
      await expect(page.locator('.p-toast-message')).toHaveText([WORDS[code].gone]);
    });
  }

  test('says so when the Копія already existed and the typed price was not written', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([], [BEARD]),
      // The idempotent POST answers with what the Власник салону stored a moment ago.
      [`POST ${COPIES_PATH}`]: {
        status: 201,
        body: apiOk(
          copy({ serviceId: 'svc2', name: 'Beard trim', price: 400, durationMinutes: 20 }),
        ).body,
      },
    });
    await signIn(page, ADMIN, TAB);

    await page.getByTestId('copy-new').click();
    await choose(page.getByTestId('copy-service'), BEARD_OPTION, undefined, 'Beard trim');
    await page.getByTestId('copy-price').fill('300');
    await page.getByTestId('copy-save').click();

    await expect(page.getByText('Майстер уже мав цю Копію')).toBeVisible();
    await expect(page.getByTestId('copy-row-price')).toContainText('400 MDL');
  });
});
