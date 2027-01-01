import { apiError, apiOk, holdResponse, NO_ANSWER } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { catalogOf, fillNewService, UUID } from './fixtures/new-service';
import { choose, closeList, openSelect, optionsOf } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SERVICES_PATH = '/admin/salons/s1/services';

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

const service = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 2,
  masterCopies: [
    { masterId: 's1', masterName: 'Ana Rusu' },
    { masterId: 'm2', masterName: 'Ion Popa' },
  ],
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
  ...overrides,
});

/** In the list behind «Майстрів із Копією»: a Майстер whose Копія is switched off. */
const COPY_OFF = {
  uk: 'Копію деактивовано',
  ru: 'Копия деактивирована',
  ro: 'Copie dezactivată',
} as const;

const DICTIONARIES = apiOk({
  serviceCategories: ['haircut', 'styling', 'beard_and_mustache'],
  specializations: ['barber'],
  serviceCurrencies: ['MDL'],
});

/** The mark of a Прихована послуга, and the note under the Каталог: which price counts. */
const CATALOG_TEXTS = {
  uk: {
    mark: 'Прихована від Клієнтів',
    note: 'Ціна й тривалість Каталогу — лише відправна точка: Запис створюється за ціною й тривалістю Копії майстра, і зміни Каталогу на Копії не переносяться.',
  },
  ru: {
    mark: 'Скрыта от Клиентов',
    note: 'Цена и длительность Каталога — лишь отправная точка: Запись создаётся по цене и длительности Копии мастера, и изменения Каталога на Копии не переносятся.',
  },
  ro: {
    mark: 'Ascuns de Clienți',
    note: 'Prețul și durata din Catalog sunt doar punctul de pornire: Programarea se face la prețul și durata Copiei maestrului, iar modificările din Catalog nu se transferă pe Copii.',
  },
} as const;

/** What the price of a послуга takes. */
const PRICE_LIMIT = {
  uk: 'Ціле число без крапки й коми, від 0 до 10\u00a0000\u00a0000.',
  ru: 'Целое число без точки и запятой, от 0 до 10\u00a0000\u00a0000.',
  ro: 'Un număr întreg, fără punct sau virgulă, de la 0 la 10\u00a0000\u00a0000.',
} as const;

const base = (
  items: unknown[],
  salonOverrides: Record<string, unknown> = {},
  bookingCounts: Record<string, number> = {},
) => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon(salonOverrides)),
  // A card that is not active warns about the Записи still ahead of it (§12), and reads the count.
  ...(salonOverrides['status']
    ? { 'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }) }
    : {}),
  'GET /admin/dictionaries': DICTIONARIES,
  [`GET ${SERVICES_PATH}`]: apiOk({ items, bookingCounts }),
});

/** The Каталог of `s1`, empty at first, that loses the answers to the POSTs `lost` names. */
const losingCatalog = (lost: (post: number) => boolean) =>
  catalogOf(
    SERVICES_PATH,
    (sent) => service({ masterCopyCount: 0, masterCopies: [], ...sent }),
    (post) => lost(post) && NO_ANSWER,
  );

test.describe('salon service catalog', () => {
  test('names the Майстри behind the Копії count on hover, each opening his card', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([service(), service({ serviceId: 'svc2', masterCopyCount: 0, masterCopies: [] })]),
      'GET /admin/salons/s1/masters/m2': apiOk({
        masterId: 'm2',
        isOwner: false,
        masterName: 'Ion Popa',
        masterAvatar: '',
        email: 'ion@bookme.md',
        specialization: 'barber',
        status: 'ACTIVE',
        commissionPercent: 40,
        bookingForwardDays: 30,
        rating: 0,
        reviewCount: 0,
        joinedAt: '2026-02-01T09:00:00.000Z',
        updatedAt: null,
      }),
      'GET /admin/reviews': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    const rows = page.getByTestId('service-row');
    // Nothing to name: the count is plain text.
    await expect(rows.nth(1).getByTestId('service-row-copies-trigger')).toHaveCount(0);
    await expect(rows.nth(1).getByTestId('service-row-copies')).toHaveText('0');

    await rows.nth(0).getByTestId('service-row-copies-trigger').hover();
    const list = page.getByTestId('service-row-copies-list');
    await expect(list.getByRole('link')).toHaveText(['Ana Rusu', 'Ion Popa']);

    await list.getByRole('link', { name: 'Ion Popa' }).click();
    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Ion Popa');
  });

  test('marks a Майстер whose Копія is switched off, inside his link, and counts him as before', async ({
    page,
    mockBackend,
  }) => {
    const masterCopies = [
      { masterId: 's1', masterName: 'Ana Rusu', isActive: true },
      { masterId: 'm2', masterName: 'Ion Popa', isActive: false },
    ];
    await mockBackend(
      ADMIN,
      base([
        service({ masterCopies }),
        // Switched off itself: its row says so, and an active Копія of it stays unmarked.
        service({ serviceId: 'svc2', name: 'Beard trim', isActive: false, masterCopies }),
      ]),
    );
    await signIn(page, ADMIN, '/salons/s1/services');

    const counts = page.getByTestId('service-row-copies-trigger');
    const list = page.getByTestId('service-row-copies-list');
    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expect(counts).toHaveText(['2', '2']);
      const marked = `Ion Popa · ${COPY_OFF[code]}`;
      for (const row of [0, 1]) {
        await counts.nth(row).hover();
        await expect(list.getByRole('link')).toHaveText(['Ana Rusu', marked]);
        // A screen reader hears the mark with the name, and the link leads where it did.
        await expect(list.getByRole('link', { name: marked, exact: true })).toHaveAttribute(
          'href',
          '/salons/s1/masters/m2',
        );
        // The open list lies over the count of the next row.
        await page.mouse.move(0, 0);
        await expect(list).toHaveCount(0);
      }
    }
  });

  test('opens the same list from the keyboard', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, base([service()]));
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-row-copies-trigger').focus();
    await page.keyboard.press('Enter');
    const list = page.getByTestId('service-row-copies-list');
    await expect(list.getByRole('link').first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
  });

  test('lists the Каталог with category, duration, price, currency, activity and Копії count', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      base(
        [
          service(),
          service({
            serviceId: 'svc2',
            name: 'Beard trim',
            category: 'beard_and_mustache',
            isActive: false,
            masterCopyCount: 0,
            masterCopies: [],
          }),
        ],
        {},
        { svc1: 37 },
      ),
    );
    await signIn(page, ADMIN, '/salons/s1/services');

    const rows = page.getByTestId('service-row');
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('service-row-bookings')).toHaveText(['37', '0']);
    await expect(rows.nth(0).getByTestId('service-row-name')).toHaveText('Haircut');
    await expect(rows.nth(0).getByTestId('service-row-category')).toHaveText('Стрижки');
    await expect(rows.nth(0).getByTestId('service-row-duration')).toHaveText('30 хв');
    await expect(rows.nth(0).getByTestId('service-row-price')).toContainText('500');
    await expect(rows.nth(0).getByTestId('service-row-currency')).toHaveText('MDL');
    await expect(rows.nth(0).getByTestId('service-row-active')).toHaveText('Активна');
    await expect(rows.nth(0).getByTestId('service-row-copies')).toHaveText('2');
    await expect(rows.nth(1).getByTestId('service-row-category')).toHaveText('Барберинг');
    await expect(rows.nth(1).getByTestId('service-row-active')).toHaveText('Деактивована');
    await expect(page.getByTestId('services-copies-note')).toBeVisible();
  });

  test('marks a Прихована послуга, also once it is deactivated, and says which price counts', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([
        service({ hiddenFromClients: true }),
        service({ serviceId: 'svc2', hiddenFromClients: false }),
      ]),
      [`DELETE ${SERVICES_PATH}/svc1`]: apiOk(
        service({
          isActive: false,
          hiddenFromClients: true,
          updatedAt: '2026-09-21T10:00:00.000Z',
        }),
      ),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    const rows = page.getByTestId('service-row');
    const active = rows.nth(0).getByTestId('service-row-active');
    const mark = rows.nth(0).getByTestId('service-row-hidden');
    await expect(active).toHaveText('Активна');
    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expect(mark).toHaveText(CATALOG_TEXTS[code].mark);
      await expect(page.getByTestId('services-copies-note')).toHaveText(CATALOG_TEXTS[code].note);
    }
    await expect(rows.nth(1).getByTestId('service-row-hidden')).toHaveCount(0);

    await rows.nth(0).getByTestId('service-deactivate').click();
    await expect(active).toHaveText('Dezactivat');
    await expect(mark).toHaveText(CATALOG_TEXTS.ro.mark);
  });

  test('creates a new service — in MDL only', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([]),
      [`POST ${SERVICES_PATH}`]: {
        status: 201,
        body: apiOk(
          service({
            serviceId: 'svc9',
            name: 'Beard trim',
            category: 'beard_and_mustache',
            durationMinutes: 20,
            price: 250,
            masterCopyCount: 0,
          }),
        ).body,
      },
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await expect(page.getByTestId('services-empty')).toBeVisible();

    await page.getByTestId('service-new').click();
    await expect(page.getByTestId('service-mdl-only')).toBeVisible();
    await expect(page.getByTestId('service-save')).toBeDisabled();

    // The only currency on offer is MDL.
    const currency = page.getByTestId('service-currency');
    await expect(async () => {
      await openSelect(currency);
      await expect(optionsOf(currency)).toHaveText(['MDL'], { timeout: 2_000 });
    }).toPass();
    await closeList(currency);

    await page.getByTestId('service-name').fill('Beard trim');
    await choose(page.getByTestId('service-category'), 'Барберинг');
    await page.getByTestId('service-duration').fill('20');
    await page.getByTestId('service-price').fill('250');
    // A new service has no Копії to warn about.
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-row-name')).toHaveText('Beard trim');
    expect(mock.bodies[`POST ${SERVICES_PATH}`]).toEqual([
      {
        serviceId: expect.stringMatching(UUID),
        name: 'Beard trim',
        description: '',
        category: 'beard_and_mustache',
        durationMinutes: 20,
        price: 250,
        currency: 'MDL',
        isActive: true,
      },
    ]);
  });

  test('a press on a new service that misses its category marks what is missing, and sends nothing', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([]),
      [`POST ${SERVICES_PATH}`]: {
        status: 201,
        body: apiOk(service({ masterCopyCount: 0, masterCopies: [] })).body,
      },
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await page.getByTestId('service-new').click();
    const save = page.getByTestId('service-save');
    const category = page.getByTestId('service-category').getByRole('combobox');
    const duration = page.getByTestId('service-duration');
    const price = page.getByTestId('service-price');
    await expect(save).toBeDisabled();

    await page.getByTestId('service-name').fill('Haircut');
    await price.fill('500');
    // Nothing is said of a field nobody came to yet.
    await expectUnmarked(category);
    await save.click();

    await expectMarked(category, 'Оберіть значення зі списку.');
    await expectMarked(duration, 'Ціле число без крапки й коми, від 1 до 720.');
    await expectUnmarked(price);
    await expect(category).toBeFocused();
    for (const [language, text] of [
      ['Русский', 'Выберите значение из списка.'],
      ['Română', 'Alegeți o valoare din listă.'],
      ['Українська', 'Оберіть значення зі списку.'],
    ]) {
      await switchLanguage(page, language);
      await expectMarked(category, text);
    }

    await choose(page.getByTestId('service-category'), 'Стрижки');
    await expectUnmarked(category);
    await duration.fill('30');
    await save.click();
    await expect(page.getByTestId('service-row')).toHaveCount(1);
    // One request, of the second press.
    expect(mock.bodies[`POST ${SERVICES_PATH}`]).toEqual([
      expect.objectContaining({ name: 'Haircut', category: 'haircut', durationMinutes: 30 }),
    ]);
  });

  test('a new service whose name the backend refuses is sent again only once something changes', async ({
    page,
    mockBackend,
  }) => {
    const POST = `POST ${SERVICES_PATH}`;
    let saves = 0;
    const mock = await mockBackend(ADMIN, {
      ...base([]),
      [POST]: () =>
        saves++ === 0
          ? apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
              body: { name: ['Links are not allowed in a name'] },
            })
          : {
              status: 201,
              body: apiOk(service({ masterCopyCount: 0, masterCopies: [] })).body,
            },
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await page.getByTestId('service-new').click();
    const name = page.getByTestId('service-name');
    const save = page.getByTestId('service-save');
    await name.fill('hair.cut');
    await choose(page.getByTestId('service-category'), 'Стрижки');
    await page.getByTestId('service-duration').fill('30');
    await page.getByTestId('service-price').fill('500');
    await save.click();

    await expectMarked(name, 'Посилання в назві чи імені не дозволені.');
    await expect(name).toBeFocused();
    await expect(page.getByTestId('service-price')).toHaveValue('500');
    await save.click();
    await expect(name).toBeFocused();

    await name.fill('Haircut');
    await expectUnmarked(name);
    await save.click();
    await expect(page.getByTestId('service-row')).toHaveCount(1);
    expect(mock.bodies[POST]).toEqual([
      expect.objectContaining({ name: 'hair.cut' }),
      expect.objectContaining({ name: 'Haircut' }),
    ]);
  });

  test('a new service whose answer is lost is sent again under the same id, and there is one', async ({
    page,
    mockBackend,
  }) => {
    const catalog = losingCatalog((post) => post < 3);
    const mock = await mockBackend(ADMIN, { ...base([]), ...catalog.routes });
    await signIn(page, ADMIN, '/salons/s1/services');
    await fillNewService(page);

    const save = page.getByTestId('service-save');
    const messages = page.locator('.p-toast-message');
    for (const [language, text] of [
      [
        'Українська',
        'Відповідь не надійшла. Можливо, зміну вже збережено: перевірте, перш ніж повторювати.',
      ],
      [
        'Русский',
        'Ответ не пришёл. Возможно, изменение уже сохранено: проверьте, прежде чем повторять.',
      ],
      [
        'Română',
        'Răspunsul nu a sosit. Poate că modificarea a fost deja salvată: verificați înainte de a repeta.',
      ],
    ]) {
      await switchLanguage(page, language);
      await save.click();
      await expect(messages.filter({ hasText: text })).toHaveCount(1);
      await expect(page.getByTestId('service-name')).toHaveValue('Beard trim');
    }
    await switchLanguage(page, 'Українська');
    await save.click();

    await expect(page.getByTestId('service-row-name')).toHaveText(['Beard trim']);
    await expect(messages.filter({ hasText: 'Зміни збережено.' })).toHaveCount(1);
    const sent = mock.bodies[`POST ${SERVICES_PATH}`] as { serviceId: string }[];
    expect(sent).toHaveLength(4);
    expect(sent[0].serviceId).toMatch(UUID);
    expect(new Set(sent.map(({ serviceId }) => serviceId)).size).toBe(1);
  });

  for (const { language, changed, text } of [
    {
      language: 'Українська',
      changed: 'price',
      text: 'Послугу збережено ще з першої спроби, з тими даними. Відредагуйте її, якщо потрібно.',
    },
    {
      language: 'Русский',
      changed: 'category',
      text: 'Услуга сохранена ещё с первой попытки, с теми данными. Отредактируйте её, если нужно.',
    },
    {
      language: 'Română',
      changed: 'price',
      text: 'Serviciul a fost salvat încă de la prima încercare, cu datele de atunci. Editați-l, dacă este nevoie.',
    },
  ]) {
    test(`says that the first try has stored it with another ${changed}: ${language}`, async ({
      page,
      mockBackend,
    }) => {
      const catalog = losingCatalog((post) => post === 0);
      const mock = await mockBackend(ADMIN, { ...base([]), ...catalog.routes });
      await signIn(page, ADMIN, '/salons/s1/services');
      await fillNewService(page);
      const save = page.getByTestId('service-save');
      await save.click();
      await expect(page.getByTestId('toast')).toContainText('Відповідь не надійшла.');

      if (changed === 'price') {
        await page.getByTestId('service-price').fill('300');
      } else {
        await choose(page.getByTestId('service-category'), 'Стрижки');
      }
      await switchLanguage(page, language);
      await save.click();

      await expect(page.locator('.p-toast-message').filter({ hasText: text })).toHaveCount(1);
      await switchLanguage(page, 'Українська');
      await expect(page.getByTestId('service-row')).toHaveCount(1);
      await expect(page.getByTestId('service-row-price')).toHaveText('250');
      await expect(page.getByTestId('service-row-category')).toHaveText('Барберинг');
      expect(mock.bodies[`POST ${SERVICES_PATH}`]).toHaveLength(2);
    });
  }

  test('«Скасувати» after a lost answer reads the services again, and says when it could not', async ({
    page,
    mockBackend,
  }) => {
    const catalog = losingCatalog((post) => post === 0);
    const again = holdResponse(NO_ANSWER);
    let reads = 0;
    const mock = await mockBackend(ADMIN, {
      ...base([]),
      ...catalog.routes,
      [`GET ${SERVICES_PATH}`]: () => (++reads === 2 ? again.respond() : catalog.read()),
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await expect(page.getByTestId('services-empty')).toBeVisible();

    // Nothing was sent, so there is nothing to look for.
    await fillNewService(page);
    await page.getByTestId('service-cancel').click();
    await expect(page.getByTestId('services-empty')).toBeVisible();
    expect(reads).toBe(1);

    await fillNewService(page);
    await page.getByTestId('service-save').click();
    await expect(page.getByTestId('toast')).toContainText('Відповідь не надійшла.');
    await page.getByTestId('service-cancel').click();
    // The table without the service would invite to create it once more.
    await expect(page.getByTestId('services-loading')).toBeVisible();
    await expect(page.getByTestId('service-new')).toHaveCount(0);

    await again.release();
    await expect(page.getByTestId('services-failed')).toBeVisible();
    await expect(page.getByTestId('toast')).toContainText('Немає зв’язку із сервером.');
    await page.getByTestId('services-failed-retry').click();
    await expect(page.getByTestId('service-row-name')).toHaveText(['Beard trim']);

    // The next form is of another service, though it is filled in alike.
    await fillNewService(page);
    await page.getByTestId('service-save').click();
    await expect(page.getByTestId('service-row')).toHaveCount(2);
    const [first, second] = mock.bodies[`POST ${SERVICES_PATH}`] as { serviceId: string }[];
    expect(second.serviceId).toMatch(UUID);
    expect(second.serviceId).not.toBe(first.serviceId);
  });

  test('a service switched off while the list is read again is shown switched off', async ({
    page,
    mockBackend,
  }) => {
    const off = service({ isActive: false, updatedAt: '2026-09-21T10:00:00.000Z' });
    const deactivation = holdResponse(apiOk(off));
    // Read before the deactivation was stored, and never answered in time.
    const early = holdResponse(apiOk({ items: [service()], bookingCounts: {} }));
    let reads = 0;
    await mockBackend(ADMIN, {
      ...base([]),
      [`GET ${SERVICES_PATH}`]: () => {
        reads++;
        return reads === 2
          ? early.respond()
          : apiOk({ items: [reads === 1 ? service() : off], bookingCounts: {} });
      },
      [`DELETE ${SERVICES_PATH}/svc1`]: deactivation.respond,
      [`POST ${SERVICES_PATH}`]: NO_ANSWER,
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-deactivate').click();
    await deactivation.requested;
    await fillNewService(page);
    await page.getByTestId('service-save').click();
    await expect(page.getByTestId('toast')).toContainText('Відповідь не надійшла.');
    await page.getByTestId('service-cancel').click();
    await early.requested;
    await deactivation.release();

    await expect(page.getByTestId('service-row-active')).toHaveText('Деактивована');
    await early.release();
    await expect(page.getByTestId('service-row-active')).toHaveText('Деактивована');
    expect(reads).toBe(3);
  });

  test('stops a name longer than 100 characters or of spaces alone and a long description, and cuts none', async ({
    page,
    mockBackend,
  }) => {
    const longest = 'a'.repeat(100);
    const mock = await mockBackend(ADMIN, {
      ...base([service()]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(service({ name: longest })),
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await page.getByTestId('service-edit').click();
    const save = page.getByTestId('service-save');

    for (const [field, typed, text] of [
      ['service-name', `${longest}b`, 'Обов’язкове поле, до 100 символів.'],
      ['service-name', '   ', 'Обов’язкове поле, до 100 символів.'],
      ['service-description', 'a'.repeat(2001), 'Не більше 2000 символів.'],
    ]) {
      await paste(page.getByTestId(field), typed);
      await expect(page.getByTestId(field)).toHaveValue(typed);
      await expectMarked(page.getByTestId(field), text);
      await expect(save).toBeDisabled();
    }

    await paste(page.getByTestId('service-name'), longest);
    await paste(page.getByTestId('service-description'), 'Wash and cut');
    await save.click();
    await expect(page.getByTestId('service-row-name')).toHaveText(longest);
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', name: longest },
    ]);
  });

  test('stops a price above 10 000 000, and saves that price itself', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([service()]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(service({ price: 10_000_000 })),
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await page.getByTestId('service-edit').click();
    const price = page.getByTestId('service-price');

    await price.fill('10000001');
    await expect(page.getByTestId('service-save')).toBeDisabled();
    for (const { code, name } of LANGUAGES) {
      await switchLanguage(page, name);
      await expectMarked(price, PRICE_LIMIT[code]);
    }

    // As the text itself writes it.
    await price.fill('10\u00a0000\u00a0000');
    await expectUnmarked(price);
    await page.getByTestId('service-save').click();
    await expect(page.getByTestId('service-form')).toHaveCount(0);
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', price: 10_000_000 },
    ]);
  });

  test('says of a price stored above the limit what it takes, and saves another field beside it', async ({
    page,
    mockBackend,
  }) => {
    const stored = service({ price: 25_000_000 });
    const mock = await mockBackend(ADMIN, {
      ...base([stored]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk({ ...stored, name: 'Cut' }),
    });
    await signIn(page, ADMIN, '/salons/s1/services');
    await page.getByTestId('service-edit').click();

    const price = page.getByTestId('service-price');
    await expect(price).toHaveValue('25000000');
    await expectMarked(price, PRICE_LIMIT.uk);
    await expect(page.getByTestId('service-duration')).toHaveValue('30');
    await expectUnmarked(page.getByTestId('service-duration'));

    await page.getByTestId('service-name').fill('Cut');
    await page.getByTestId('service-save').click();
    await expect(page.getByTestId('service-row-name')).toHaveText('Cut');
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', name: 'Cut' },
    ]);
  });

  test('warns that Копії майстрів do not change once price or duration is touched', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([service()]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(
        service({ price: 600, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-edit').click();
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);
    await expect(page.getByTestId('service-save')).toBeDisabled();

    // A rename alone is not something the Копії keep for themselves.
    await page.getByTestId('service-name').fill('Classic haircut');
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);
    await page.getByTestId('service-name').fill('Haircut');

    await page.getByTestId('service-duration').fill('40');
    await expect(page.getByTestId('service-copies-warning')).toContainText(
      'Копії майстрів не змінюються',
    );
    await page.getByTestId('service-duration').fill('30');
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);

    await page.getByTestId('service-price').fill('600');
    await expect(page.getByTestId('service-copies-warning')).toContainText('2');
    await page.getByTestId('service-reason').fill('Owner asked by phone');
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('service-row-price')).toContainText('600');
    // Only the changed field, under the `updatedAt` the form was opened with.
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', price: 600, reason: 'Owner asked by phone' },
    ]);
  });

  test('says nothing of Копії while no Майстер has one of the service', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, base([service({ masterCopyCount: 0, masterCopies: [] })]));
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-edit').click();
    await page.getByTestId('service-price').fill('600');
    // The form has taken the new price, so a warning would stand by now.
    await expect(page.getByTestId('service-save')).toBeEnabled();
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);

    await page.getByTestId('service-price').fill('500');
    await expect(page.getByTestId('service-save')).toBeDisabled();
    await page.getByTestId('service-duration').fill('40');
    await expect(page.getByTestId('service-save')).toBeEnabled();
    await expect(page.getByTestId('service-copies-warning')).toHaveCount(0);
  });

  test('words the warning alike for one Майстер with a Копія and for several, in every language', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(
      ADMIN,
      base([
        service({
          masterCopyCount: 1,
          masterCopies: [{ masterId: 'm2', masterName: 'Ion Popa' }],
        }),
        service({ serviceId: 'svc2', masterCopyCount: 2 }),
      ]),
    );
    await signIn(page, ADMIN, '/salons/s1/services');

    const warning = page.getByTestId('service-copies-warning');
    for (const [row, count] of [1, 2].entries()) {
      await page.getByTestId('service-edit').nth(row).click();
      await page.getByTestId('service-price').fill('600');
      for (const [language, text] of [
        [
          'Українська',
          `Майстрів із Копією цієї послуги: ${count}. Ціна й тривалість Копії редагуються окремо, на картці кожного такого Майстра.`,
        ],
        [
          'Русский',
          `Мастеров с Копией этой услуги: ${count}. Цена и длительность Копии редактируются отдельно, на карточке каждого такого Мастера.`,
        ],
        [
          'Română',
          `Maeștri cu Copia acestui serviciu: ${count}. Prețul și durata unei Copii se editează separat, în fișa fiecărui astfel de Maestru.`,
        ],
      ]) {
        await choose(page.getByTestId('language-switcher'), language);
        await expect(warning).toContainText(text);
      }
      await page.getByTestId('service-cancel').click();
    }
  });

  test('offers to reload when the Власник салону edited the service meanwhile', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([service()]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiError(409, 'EDIT_CONFLICT'),
      [`GET ${SERVICES_PATH}/svc1`]: apiOk(
        service({ name: 'Haircut deluxe', updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-edit').click();
    await page.getByTestId('service-price').fill('600');
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('edit-conflict')).toBeVisible();
    await page.getByTestId('edit-reload').click();
    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(page.getByTestId('service-name')).toHaveValue('Haircut deluxe');
    await expect(page.getByTestId('service-price')).toHaveValue('500');

    // What the reload brought is the table's too, whether or not anything is saved after it.
    await page.getByTestId('service-cancel').click();
    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-row-name')).toHaveText('Haircut deluxe');
  });

  test('«Активувати» refused by a newer edit takes the fresh row, and the next press goes under it', async ({
    page,
    mockBackend,
  }) => {
    const fresh = service({ isActive: false, price: 650, updatedAt: '2026-09-21T10:00:00.000Z' });
    let saves = 0;
    const mock = await mockBackend(ADMIN, {
      ...base([service({ isActive: false })]),
      [`PATCH ${SERVICES_PATH}/svc1`]: () =>
        saves++ === 0
          ? apiError(409, 'EDIT_CONFLICT')
          : apiOk({ ...fresh, isActive: true, updatedAt: '2026-09-21T10:05:00.000Z' }),
      [`GET ${SERVICES_PATH}/svc1`]: apiOk(fresh),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-activate').click();
    await expect(page.getByText('натисніть «Активувати» ще раз')).toBeVisible();
    // There is no form here to reload.
    expect(await page.getByText('Перезавантажте форму').count()).toBe(0);
    await expect(page.getByTestId('service-row-price')).toContainText('650');
    await expect(page.getByTestId('service-row-active')).toHaveText('Деактивована');

    await page.getByTestId('service-activate').click();
    await expect(page.getByTestId('service-row-active')).toHaveText('Активна');
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', isActive: true },
      { updatedAt: '2026-09-21T10:00:00.000Z', isActive: true },
    ]);
  });

  test('«Активувати» on a service somebody has activated meanwhile says so and asks for no second press', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      ...base([service({ isActive: false })]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiError(409, 'EDIT_CONFLICT'),
      [`GET ${SERVICES_PATH}/svc1`]: apiOk(service({ updatedAt: '2026-09-21T10:00:00.000Z' })),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-activate').click();
    await expect(page.getByText('уже активували')).toBeVisible();
    await expect(page.getByTestId('service-row-active')).toHaveText('Активна');
    await expect(page.getByTestId('service-deactivate')).toBeEnabled();
  });

  test('deactivates a service and brings it back — it is never deleted', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([service()]),
      [`DELETE ${SERVICES_PATH}/svc1`]: apiOk(
        service({ isActive: false, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(service({ updatedAt: '2026-09-21T10:05:00.000Z' })),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-deactivate').click();
    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-row-active')).toHaveText('Деактивована');

    await page.getByTestId('service-activate').click();
    await expect(page.getByTestId('service-row-active')).toHaveText('Активна');
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-09-21T10:00:00.000Z', isActive: true },
    ]);
  });

  test('never re-denominates a legacy price: the currency of an existing service is not editable', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...base([service({ currency: 'EUR', price: 40 })]),
      [`PATCH ${SERVICES_PATH}/svc1`]: apiOk(service({ currency: 'EUR', price: 45 })),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-edit').click();
    await expect(page.getByTestId('service-currency')).toContainText('EUR');
    await expect(page.getByTestId('service-currency').getByRole('combobox')).toBeDisabled();

    await page.getByTestId('service-price').fill('45');
    await page.getByTestId('service-save').click();

    await expect(page.getByTestId('service-row-currency')).toHaveText('EUR');
    expect(mock.bodies[`PATCH ${SERVICES_PATH}/svc1`]).toEqual([
      { updatedAt: '2026-06-01T00:00:00.000Z', price: 45 },
    ]);
  });

  test('names a changed service in the «Історія», and shows the id of one that is gone', async ({
    page,
    mockBackend,
  }) => {
    const entry = (
      auditId: string,
      action: string,
      changes: unknown[],
      serviceNames: Record<string, string>,
    ) => ({
      auditId,
      adminId: 'e2e-user-sub',
      adminEmail: ADMIN.email,
      targetType: 'salon',
      targetId: 's1',
      salonId: 's1',
      action,
      createdAt: '2026-09-21T10:00:00.000Z',
      changes,
      serviceNames,
      reason: null,
      affected: [],
    });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': apiOk({
        items: [
          entry(
            'a3',
            'salon.service.deactivate',
            [{ field: 'services.svc1.isActive', before: true, after: false }],
            { svc1: 'Haircut' },
          ),
          entry(
            'a2',
            'salon.service.update',
            [
              { field: 'services.svc2.price', before: 200, after: 220 },
              { field: 'services.svc2.durationMinutes', before: 20, after: 30 },
            ],
            { svc2: 'Beard trim' },
          ),
          entry(
            'a1',
            'salon.service.update',
            [{ field: 'services.svc9.price', before: 100, after: 150 }],
            {},
          ),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    await expect(page.getByTestId('history-change')).toHaveText([
      /^\s*Послуга «Haircut» · Активність\s*так\s*ні/,
      /^\s*Послуга «Beard trim» · Ціна\s*200\sMDL\s*220\sMDL/,
      /^\s*Послуга «Beard trim» · Тривалість, хв\s*20\s*30/,
      /^\s*Послуга svc9 · Ціна\s*100\sMDL\s*150\sMDL/,
    ]);
  });

  test('words a created service in the «Історія» as a line, not as raw data', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'salon',
            targetId: 's1',
            salonId: 's1',
            action: 'salon.service.create',
            createdAt: '2026-09-21T10:00:00.000Z',
            changes: [
              {
                field: 'services.svc9',
                before: null,
                after: {
                  name: 'Beard trim',
                  description: '',
                  category: 'beard_and_mustache',
                  durationMinutes: 20,
                  price: 250,
                  currency: 'MDL',
                  priceUnit: '',
                  isActive: true,
                },
              },
            ],
            reason: null,
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    await expect(page.getByText('Створення послуги Каталогу')).toBeVisible();
    const change = page.getByTestId('history-change');
    await expect(change).toContainText('Послуга');
    await expect(change).toContainText('Beard trim · Барберинг · 20 хв · 250 MDL');
    await expect(change).not.toContainText('{');
    await expect(change).not.toContainText('Деактивована');
  });

  test('says in the «Історія» that a created service was off, priced by the hour, and described', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType: 'salon',
            targetId: 's1',
            salonId: 's1',
            action: 'salon.service.create',
            createdAt: '2026-09-21T10:00:00.000Z',
            changes: [
              {
                field: 'services.svc9',
                before: null,
                after: {
                  name: 'Beard trim',
                  description: 'With a hot towel',
                  category: 'beard_and_mustache',
                  durationMinutes: 20,
                  price: 250,
                  currency: 'MDL',
                  priceUnit: 'PER_HOUR',
                  isActive: false,
                },
              },
            ],
            reason: null,
            affected: [],
          },
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    const change = page.getByTestId('history-change');
    await expect(change).toContainText(
      'Beard trim · Барберинг · 20 хв · 250 MDL / год · Деактивована',
    );
    // The description stands on a line of its own.
    await expect.poll(() => change.innerText()).toContain('Деактивована\nWith a hot towel');
  });

  test('is read-only in a Видалений salon', async ({ page, mockBackend }) => {
    await mockBackend(
      ADMIN,
      base([service()], { status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' }),
    );
    await signIn(page, ADMIN, '/salons/s1/services');

    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-new')).toHaveCount(0);
    await expect(page.getByTestId('service-edit')).toHaveCount(0);
    await expect(page.getByTestId('service-deactivate')).toHaveCount(0);
  });
});
