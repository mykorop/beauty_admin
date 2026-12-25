import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { CITIES, CITIES_ROUTE, NICOLAEVCA_HINTS } from './fixtures/cities';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const PATCH = 'PATCH /admin/salons/s1/profile';
const SEEN_UPDATED_AT = '2026-05-02T11:30:00.000Z';

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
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
  updatedAt: SEEN_UPDATED_AT,
  ...overrides,
});

const auditEntry = (overrides: Record<string, unknown> = {}) => ({
  auditId: 'a1',
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: 'salon',
  targetId: 's1',
  salonId: 's1',
  action: 'salon.profile.update',
  createdAt: '2026-09-21T10:00:00.000Z',
  changes: [
    { field: 'phone', before: '+37360000001', after: '+37360000002' },
    { field: 'brandColor', before: null, after: '#aa3366' },
  ],
  reason: 'Owner asked by phone',
  ...overrides,
});

const input = (page: import('@playwright/test').Page, name: string) => page.getByTestId(`edit-${name}`);

test.describe('salon profile editing', () => {
  test('sends a PATCH with only the changed fields and the updatedAt the admin saw', async ({
    page,
    mockBackend,
  }) => {
    const saved = salon({ name: 'Beauty Lab 2', bufferMinutes: 15, updatedAt: '2026-09-21T10:00:00.000Z' });
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: apiOk(saved),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('profile-edit').click();
    // Nothing changed yet — nothing to save.
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    await input(page, 'name').fill('Beauty Lab 2');
    await input(page, 'bufferMinutes').fill('15');
    // Touched and put back: not a change.
    await input(page, 'description').fill('Something else');
    await input(page, 'description').fill('Hair and nails');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-name')).toHaveText('Beauty Lab 2');
    await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab 2');
    await expect(page.getByTestId('field-buffer')).toContainText('15');
    expect(mock.bodies[PATCH]).toEqual([{ updatedAt: SEEN_UPDATED_AT, name: 'Beauty Lab 2', bufferMinutes: 15 }]);
  });

  test('sends the optional reason along, and an emptied brand colour as null', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: apiOk(salon({ brandColor: null })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('profile-edit').click();
    await input(page, 'brandColor').fill('');
    await input(page, 'reason').fill('Owner asked by phone');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('field-brandColor')).toHaveText('—');
    expect(mock.bodies[PATCH]).toEqual([
      { updatedAt: SEEN_UPDATED_AT, brandColor: null, reason: 'Owner asked by phone' },
    ]);
  });

  test('keeps the account email read-only and refuses an invalid value before sending', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('profile-edit').click();

    await expect(input(page, 'email')).toBeDisabled();
    await expect(input(page, 'email')).toHaveValue('ana@beautylab.md');

    await input(page, 'addressZipCode').fill('2012');
    await expect(page.getByTestId('edit-save')).toBeDisabled();
    expect(mock.bodies[PATCH]).toBeUndefined();

    await page.getByTestId('edit-cancel').click();
    await expect(page.getByTestId('field-name')).toHaveText('Beauty Lab');
  });

  test('says under the buffer and the horizon what they take, and saves nothing else', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });
    await signIn(page, ADMIN, '/salons/s1/profile');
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

  test('says under every marked field what it takes, in the language of the panel', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();

    const wrong = {
      name: '',
      description: 'a'.repeat(2001),
      addressStreet: 'a'.repeat(201),
      addressHouseNumber: 'a'.repeat(31),
      addressCityCode: '123',
      addressZipCode: '2012',
      phone: 'abc',
      bufferMinutes: '121',
      bookingForwardDays: '366',
      brandColor: 'red',
    };
    for (const [field, typed] of Object.entries(wrong)) {
      await expectUnmarked(input(page, field), field === 'addressCityCode' ? /^0100000: / : '');
      await input(page, field).fill(typed);
    }

    for (const [language, texts] of [
      [
        'Українська',
        {
          name: 'Обов’язкове поле, до 80 символів.',
          description: 'Не більше 2000 символів.',
          addressStreet: 'Обов’язкове поле, до 200 символів.',
          addressHouseNumber: 'Обов’язкове поле, до 30 символів.',
          addressCityCode:
            'Сім цифр коду CUATM, наприклад 0100000. Зараз: Chișinău. Сім цифр; індекс має належати населеному пункту з цим кодом.',
          addressZipCode: 'Індекс у вигляді MD-2012.',
          phone: 'Вкажіть повний молдовський або український номер, наприклад +373 60 123 456.',
          bufferMinutes: 'Ціле число без крапки й коми, від 0 до 120.',
          bookingForwardDays: 'Ціле число без крапки й коми, від 0 до 365.',
          brandColor: 'Колір у вигляді #aa3366 або порожньо.',
        },
      ],
      [
        'Русский',
        {
          name: 'Обязательное поле, до 80 символов.',
          description: 'Не более 2000 символов.',
          addressStreet: 'Обязательное поле, до 200 символов.',
          addressHouseNumber: 'Обязательное поле, до 30 символов.',
          addressCityCode:
            'Семь цифр кода CUATM, например 0100000. Сейчас: Chișinău. Семь цифр; индекс должен принадлежать населённому пункту с этим кодом.',
          addressZipCode: 'Индекс в виде MD-2012.',
          phone: 'Укажите полный молдавский или украинский номер, например +373 60 123 456.',
          bufferMinutes: 'Целое число без точки и запятой, от 0 до 120.',
          bookingForwardDays: 'Целое число без точки и запятой, от 0 до 365.',
          brandColor: 'Цвет в виде #aa3366 или пусто.',
        },
      ],
      [
        'Română',
        {
          name: 'Câmp obligatoriu, cel mult 80 de caractere.',
          description: 'Cel mult 2000 de caractere.',
          addressStreet: 'Câmp obligatoriu, cel mult 200 de caractere.',
          addressHouseNumber: 'Câmp obligatoriu, cel mult 30 de caractere.',
          addressCityCode:
            'Șapte cifre din codul CUATM, de exemplu 0100000. Acum: Chișinău. Șapte cifre; codul poștal trebuie să aparțină localității cu acest cod.',
          addressZipCode: 'Codul poștal în forma MD-2012.',
          phone: 'Indicați un număr complet din Moldova sau Ucraina, de exemplu +373 60 123 456.',
          bufferMinutes: 'Un număr întreg, fără punct sau virgulă, de la 0 la 120.',
          bookingForwardDays: 'Un număr întreg, fără punct sau virgulă, de la 0 la 365.',
          brandColor: 'Culoarea în forma #aa3366 sau gol.',
        },
      ],
    ] as const) {
      await switchLanguage(page, language);
      for (const [field, text] of Object.entries(texts)) {
        await expectMarked(input(page, field), text);
      }
    }
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    await switchLanguage(page, 'Українська');
    await expect(input(page, 'name')).toHaveAccessibleName('Назва');
    await expect(input(page, 'addressCityCode')).toHaveAccessibleName(
      'Код населеного пункту (CUATM)',
    );
  });

  test('stops a name longer than 80 characters or of spaces alone, and cuts neither', async ({
    page,
    mockBackend,
  }) => {
    const longest = 'a'.repeat(80);
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: apiOk(salon({ name: longest })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();
    const name = input(page, 'name');

    for (const typed of [`${longest}b`, '   ']) {
      await paste(name, typed);
      await expect(name).toHaveValue(typed);
      await expectMarked(name, 'Обов’язкове поле, до 80 символів.');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
    }

    await paste(name, ` ${longest} `);
    await expectUnmarked(name);
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('field-name')).toHaveText(longest);
    expect(mock.bodies[PATCH]).toEqual([{ updatedAt: SEEN_UPDATED_AT, name: longest }]);
  });

  test('saves a buffer over a stored name too long for today and a missing phone, and sends neither', async ({
    page,
    mockBackend,
  }) => {
    const old = { name: 'a'.repeat(120), phone: '' };
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon(old)),
      [PATCH]: apiOk(salon({ ...old, bufferMinutes: 15 })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();

    await input(page, 'bufferMinutes').fill('15');
    await expectUnmarked(input(page, 'name'));
    await expectUnmarked(input(page, 'phone'));
    await expect(page.getByTestId('edit-save')).toBeEnabled();

    // Typed over, it is judged like any other.
    await input(page, 'name').fill('a'.repeat(119));
    await expectMarked(input(page, 'name'), 'Обов’язкове поле, до 80 символів.');
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    await page.getByTestId('edit-cancel').click();
    await page.getByTestId('profile-edit').click();
    await input(page, 'bufferMinutes').fill('15');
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
      'GET /admin/salons/s1': apiOk(salon(old)),
      [PATCH]: apiOk(salon({ ...old, bufferMinutes: 15 })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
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

  test('a new city marks the street that was never stored, for the address is saved as a whole', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ addressStreet: '' })),
      [PATCH]: apiOk(salon({ addressCityCode: '0300000', addressCity: 'Bălți' })),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();

    await input(page, 'bufferMinutes').fill('15');
    await expectUnmarked(input(page, 'addressStreet'));
    await input(page, 'bufferMinutes').fill('10');
    // Pasted with a space, which is not a mistake.
    await input(page, 'addressCityCode').fill('0300000 ');

    await expectUnmarked(input(page, 'addressCityCode'), /^0300000: Bălți\. /);
    await expectMarked(input(page, 'addressStreet'), 'Обов’язкове поле, до 200 символів.');
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    await input(page, 'addressStreet').fill('Strada Pușkin');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('profile-form')).toHaveCount(0);
    expect(mock.bodies[PATCH]).toEqual([
      { updatedAt: SEEN_UPDATED_AT, addressStreet: 'Strada Pușkin', addressCityCode: '0300000' },
    ]);
  });

  test('names the city of the code in the field before the save, and its region on the card after it', async ({
    page,
    mockBackend,
  }) => {
    const cities = holdResponse(apiOk(CITIES));
    const nicolaevca = {
      addressCityCode: '4519001',
      addressCity: 'Nicolaevca',
      addressState: 'Florești',
      addressZipCode: 'MD-5031',
    };
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(
        salon({
          addressCityCode: '0300000',
          addressCity: 'Bălți',
          addressState: 'Bălți',
          addressZipCode: 'MD-3100',
        }),
      ),
      [CITIES_ROUTE]: cities.respond,
      [PATCH]: apiOk(salon(nicolaevca)),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    const address = page.getByTestId('field-address').locator('div');
    await expect(address).toHaveText(['Strada Pușkin 22', 'MD-3100 Bălți', 'Moldova']);
    expect(mock.bodies[CITIES_ROUTE], 'a card that is only read needs no list').toBeUndefined();
    await page.getByTestId('profile-edit').click();
    const code = input(page, 'addressCityCode');
    const stored = 'Зараз: Bălți. Сім цифр; індекс має належати населеному пункту з цим кодом.';

    // Until the list has come, nothing is said of the code.
    await cities.requested;
    await code.fill('4519001');
    await expectUnmarked(code, stored);
    await cities.release();

    for (const [language, hint] of NICOLAEVCA_HINTS) {
      await switchLanguage(page, language);
      await expectUnmarked(code, hint);
    }

    // It follows the field: another city of the same name, no whole code, one of no city at all.
    await code.fill('4532000');
    await expectUnmarked(code, /^4532000: Nicolaevca, Florești\. /);
    await code.fill('451900');
    await expectMarked(code, `Сім цифр коду CUATM, наприклад 0100000. ${stored}`);
    await code.fill('9999999');
    await expectUnmarked(code, 'Такого коду немає в переліку населених пунктів.');
    await expect(page.getByTestId('edit-save')).toBeEnabled();
    await code.fill('0300000');
    await expectUnmarked(code, '0300000: Bălți. Індекс має належати цьому населеному пункту.');

    await code.fill('4519001');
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

    // Read once: the next form names the city of the saved code at once.
    await page.getByTestId('profile-edit').click();
    await expectUnmarked(code, /^4519001: Nicolaevca, Florești\. /);
    expect(mock.bodies[CITIES_ROUTE]).toHaveLength(1);
  });

  for (const { refusal, answer } of [
    // As API Gateway answers for an admin-api without the route.
    { refusal: 404, answer: { status: 404, body: { message: 'Not Found' } } },
    { refusal: 500, answer: apiError(500, 'INTERNAL_SERVER_ERROR') },
  ]) {
    test(`a list of cities refused with ${refusal} leaves the code to be typed and saved, and is read again by the next form`, async ({
      page,
      mockBackend,
    }) => {
      let reads = 0;
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        [CITIES_ROUTE]: () => (reads++ === 0 ? answer : apiOk(CITIES)),
        [PATCH]: apiOk(salon({ addressCityCode: '0300000', addressCity: 'Bălți' })),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');
      const refused = page.waitForResponse((response) => response.status() === refusal);
      await page.getByTestId('profile-edit').click();
      await refused;
      const code = input(page, 'addressCityCode');

      for (const typed of ['9999999', '0300000']) {
        await code.fill(typed);
        await expectUnmarked(
          code,
          'Зараз: Chișinău. Сім цифр; індекс має належати населеному пункту з цим кодом.',
        );
      }
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      expect(mock.bodies[PATCH]).toEqual([
        { updatedAt: SEEN_UPDATED_AT, addressCityCode: '0300000' },
      ]);

      await page.getByTestId('profile-edit').click();
      await expectUnmarked(code, /^0300000: Bălți\. /);
    });
  }

  test('says at every field the backend refused why, in the language of the panel', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
        body: {
          phone: ['phone must be a full Moldovan or Ukrainian number'],
          name: ['Links are not allowed in a name', 'A name may not use the BookMe brand'],
          description: ['Only Instagram, Facebook or TikTok links are allowed'],
          addressStreet: ['An address may not use the BookMe brand'],
          addressHouseNumber: ['Phone numbers are not allowed in an address'],
          addressCityCode: ['must identify a supported Moldova city'],
          addressZipCode: ['addressZipCode must belong to addressCityCode'],
        },
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();
    const typed = {
      name: 'bookme.md',
      description: 'See lux.md',
      addressStreet: 'BookMe',
      addressHouseNumber: '069 123 456',
      addressCityCode: '9999999',
      addressZipCode: 'MD-3100',
      phone: '+373 60 123 456',
    };
    for (const [field, value] of Object.entries(typed)) {
      await input(page, field).fill(value);
    }
    await input(page, 'phone').press('Enter');

    await expect(page.locator('.p-toast-message')).toContainText('Дані не пройшли перевірку.');
    // The first of them on screen, not in the answer.
    await expect(input(page, 'name')).toBeFocused();
    for (const [language, texts] of [
      [
        'Українська',
        {
          name: 'Посилання в назві чи імені не дозволені.',
          description: 'Посилання дозволені лише на Instagram, Facebook або TikTok.',
          addressStreet: 'Не можна використовувати «BookMe» в адресі.',
          addressHouseNumber: 'Номер телефону в адресі не дозволений.',
          addressCityCode:
            'Такого коду немає в переліку населених пунктів. Зараз: Chișinău. Сім цифр; індекс має належати населеному пункту з цим кодом.',
          addressZipCode: 'Індекс не належить цьому населеному пункту.',
          phone: 'Вкажіть повний молдовський або український номер, наприклад +373 60 123 456.',
        },
      ],
      [
        'Русский',
        {
          name: 'Ссылки в названии или имени не допускаются.',
          description: 'Разрешены только ссылки на Instagram, Facebook или TikTok.',
          addressStreet: 'Нельзя использовать «BookMe» в адресе.',
          addressHouseNumber: 'Номер телефона в адресе не допускается.',
          addressCityCode:
            'Такого кода нет в списке населённых пунктов. Сейчас: Chișinău. Семь цифр; индекс должен принадлежать населённому пункту с этим кодом.',
          addressZipCode: 'Индекс не принадлежит этому населённому пункту.',
          phone: 'Укажите полный молдавский или украинский номер, например +373 60 123 456.',
        },
      ],
      [
        'Română',
        {
          name: 'Linkurile nu sunt permise în nume.',
          description: 'Sunt permise doar linkuri către Instagram, Facebook sau TikTok.',
          addressStreet: 'BookMe nu poate fi folosit în adresă.',
          addressHouseNumber: 'Numerele de telefon nu sunt permise în adresă.',
          addressCityCode:
            'Acest cod nu există în lista localităților. Acum: Chișinău. Șapte cifre; codul poștal trebuie să aparțină localității cu acest cod.',
          addressZipCode: 'Codul poștal nu aparține acestei localități.',
          phone: 'Indicați un număr complet din Moldova sau Ucraina, de exemplu +373 60 123 456.',
        },
      ],
    ] as const) {
      await switchLanguage(page, language);
      for (const [field, text] of Object.entries(texts)) {
        await expectMarked(input(page, field), text);
      }
    }
    for (const [field, value] of Object.entries(typed)) {
      await expect(input(page, field)).toHaveValue(value);
    }
    await expect(page.getByTestId('edit-save')).toBeDisabled();

    // Wrong by the field's own rule now, and said so; the other marks have gone with the change.
    await input(page, 'name').fill('');
    await expectMarked(input(page, 'name'), 'Câmp obligatoriu, cel mult 80 de caractere.');
    await expectUnmarked(input(page, 'phone'));
  });

  test('a city and a postal code that do not fit mark the postal code, until either is corrected', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: apiError(400, 'BAD_REQUEST', 'Postal code does not belong to the selected city', {
        body: { addressZipCode: ['Postal code does not belong to the selected city'] },
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();
    const city = input(page, 'addressCityCode');
    const postalCode = input(page, 'addressZipCode');
    const save = page.getByTestId('edit-save');
    const expectRefused = async () => {
      await expectMarked(postalCode, 'Індекс не належить цьому населеному пункту.');
      await expect(postalCode).toBeFocused();
      await expectUnmarked(city, /^0[13]00000: /);
      await expect(save).toBeDisabled();
    };

    // The postal code alone, corrected by either of the two.
    await postalCode.fill('MD-3100');
    await save.click();
    await expect(page.locator('.p-toast-message')).toContainText('Некоректний запит.');
    await expectRefused();
    await postalCode.fill('MD-2001');
    await expectUnmarked(postalCode);
    await expect(save).toBeEnabled();

    await save.click();
    await expectRefused();
    await city.fill('0300000');
    await expectUnmarked(postalCode);
    await expect(save).toBeEnabled();

    // The city alone: the refused postal code is the stored one, which nobody typed.
    await postalCode.fill('MD-2012');
    await save.click();
    await expectRefused();
    await expect(city).toHaveValue('0300000');
    await postalCode.fill('MD-3100');
    await expectUnmarked(postalCode);
    await expect(save).toBeEnabled();

    expect(mock.bodies[PATCH]).toEqual([
      { updatedAt: SEEN_UPDATED_AT, addressZipCode: 'MD-3100' },
      { updatedAt: SEEN_UPDATED_AT, addressZipCode: 'MD-2001' },
      { updatedAt: SEEN_UPDATED_AT, addressCityCode: '0300000' },
    ]);
  });

  test('a refusal that comes while «Заблокувати» is open marks the field and leaves the focus there', async ({
    page,
    mockBackend,
  }) => {
    const refusal = holdResponse(
      apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
        body: { name: ['Links are not allowed in a name'] },
      }),
    );
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
      [PATCH]: refusal.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();
    await input(page, 'name').fill('lab.md');
    await page.getByTestId('edit-save').click();
    await refusal.requested;
    await page.getByTestId('block-open').click();
    // The dialog puts it there once it stands open; before that it would take it back by itself.
    await expect(page.getByTestId('reason-input')).toBeFocused();

    await refusal.release();

    await expect(input(page, 'name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('reason-input')).toBeFocused();
  });

  test('a refusal that comes after the form was left is told and breaks nothing', async ({
    page,
    mockBackend,
  }) => {
    const refusal = holdResponse(
      apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
        body: { name: ['Links are not allowed in a name'] },
      }),
    );
    const errors: string[] = [];
    page.on('console', (message) => {
      // The browser's own line about the 422 is no error of the panel.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
        errors.push(message.text());
      }
    });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
      [PATCH]: refusal.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();
    await input(page, 'name').fill('lab.md');
    await page.getByTestId('edit-save').click();
    await refusal.requested;
    await page.getByTestId('card-tab').filter({ hasText: 'Історія' }).click();
    await expect(page.getByTestId('history-empty')).toBeVisible();

    await refusal.release();

    await expect(page.locator('.p-toast-message')).toContainText('Дані не пройшли перевірку.');
    await page.getByTestId('card-tab').filter({ hasText: 'Профіль' }).click();
    await page.getByTestId('profile-edit').click();
    await expect(input(page, 'name')).toHaveValue('Beauty Lab');
    await expectUnmarked(input(page, 'name'));
    expect(errors).toEqual([]);
  });

  test('says whose sign-in address the email is, and that the phone is the salon’s contact number', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons/s1': apiOk(salon()) });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('profile-edit').click();

    for (const { language, emailLabel, emailHint, phoneHint } of [
      {
        language: 'Українська',
        emailLabel: 'Email акаунта Власника',
        emailHint:
          'З цим email Власник входить в акаунт. Змінити його не можна ні тут, ні в застосунку.',
        phoneHint: 'Контактний номер профілю; новий номер стає непідтвердженим.',
      },
      {
        language: 'Русский',
        emailLabel: 'Email аккаунта Владельца',
        emailHint:
          'С этим email Владелец входит в аккаунт. Изменить его нельзя ни здесь, ни в приложении.',
        phoneHint: 'Контактный номер профиля; новый номер становится неподтверждённым.',
      },
      {
        language: 'Română',
        emailLabel: 'Emailul contului Proprietarului',
        emailHint:
          'Cu acest email Proprietarul intră în cont. Nu poate fi schimbat nici aici, nici în aplicație.',
        phoneHint: 'Numărul de contact al profilului; un număr nou devine neconfirmat.',
      },
    ]) {
      await switchLanguage(page, language);

      await expect(page.getByLabel(emailLabel, { exact: true })).toHaveValue('ana@beautylab.md');
      await expect(input(page, 'email').locator('..')).toHaveText(emailHint);
      await expect(input(page, 'phone')).toBeEditable();
      await expect(input(page, 'phone').locator('..')).toHaveText(phoneHint);
    }
  });

  test('on an edit conflict offers to reload, and reloads the form with the owner’s data', async ({
    page,
    mockBackend,
  }) => {
    let reads = 0;
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      // The second read is the reload: the owner renamed the salon meanwhile.
      'GET /admin/salons/s1': () =>
        apiOk(reads++ === 0 ? salon() : salon({ name: 'Owner’s Name', updatedAt: '2026-09-21T09:00:00.000Z' })),
      [PATCH]: apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('profile-edit').click();
    await input(page, 'description').fill('Admin’s description');
    await page.getByTestId('edit-save').click();

    await expect(page.getByTestId('edit-conflict')).toContainText('Дані змінились');
    // The conflict is the form's own message, not also a toast.
    await expect(page.locator('.p-toast-message')).toHaveCount(0);

    await page.getByTestId('edit-reload').click();

    await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
    await expect(input(page, 'name')).toHaveValue('Owner’s Name');
    await expect(input(page, 'description')).toHaveValue('Hair and nails');
    await expect(page.getByTestId('card-title')).toHaveText('Owner’s Name');

    // The next save carries the updatedAt of the reloaded salon.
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
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: apiError(409, 'SALON_DELETED'),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('profile-edit').click();
    await input(page, 'name').fill('New');
    await page.getByTestId('edit-save').click();

    await expect(page.locator('.p-toast-message')).toContainText('Салон видалено');
    await expect(input(page, 'name')).toHaveValue('New');
  });

  test('offers no editing on a Deleted salon', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon({ status: 'deleted', deletedAt: '2026-08-01T12:00:00.000Z' })),
      // Not active, so the card asks how many Записи are still ahead of it (§12).
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await expect(page.getByTestId('field-name')).toHaveText('Beauty Lab');
    await expect(page.getByTestId('profile-edit')).toHaveCount(0);
  });
});

test.describe('salon history tab', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('lists the actions over the salon with full old and new values and the reason', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': (url) =>
        url.searchParams.get('target') === 'salon:s1'
          ? apiOk({ items: [auditEntry()], nextCursor: null })
          : apiError(422, 'VALIDATION_ERROR'),
    });

    await signIn(page, ADMIN, '/salons/s1/history');

    const entry = page.getByTestId('history-entry');
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText('Зміна профілю');
    await expect(entry).toContainText(ADMIN.email);
    // 10:00Z is 13:00 in Chișinău in September.
    await expect(entry).toContainText('13:00');
    await expect(entry).toContainText('Owner asked by phone');
    // Only a Майстер is said to have been changed in some Салон.
    await expect(entry.getByTestId('history-target')).toHaveCount(0);

    const changes = entry.getByTestId('history-change');
    await expect(changes).toHaveCount(2);
    await expect(changes.nth(0)).toContainText('Телефон');
    await expect(changes.nth(0)).toContainText('+37360000001');
    await expect(changes.nth(0)).toContainText('+37360000002');
    await expect(changes.nth(1)).toContainText('Колір бренду');
    await expect(changes.nth(1)).toContainText('—');
  });

  test('shows a saved edit right away', async ({ page, mockBackend }) => {
    let saved = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      [PATCH]: () => {
        saved = true;
        return apiOk(salon({ name: 'Beauty Lab 2' }));
      },
      'GET /admin/audit': () =>
        apiOk({
          items: saved
            ? [auditEntry({ changes: [{ field: 'name', before: 'Beauty Lab', after: 'Beauty Lab 2' }], reason: null })]
            : [],
          nextCursor: null,
        }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');
    await expect(page.getByTestId('history-empty')).toBeVisible();

    await page.getByTestId('card-tab').filter({ hasText: 'Профіль' }).click();
    await page.getByTestId('profile-edit').click();
    await input(page, 'name').fill('Beauty Lab 2');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('field-name')).toHaveText('Beauty Lab 2');

    await page.getByTestId('card-tab').filter({ hasText: 'Історія' }).click();

    await expect(page.getByTestId('history-change')).toContainText('Beauty Lab 2');
  });

  test('loads older entries on demand', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/audit': (url) =>
        url.searchParams.get('cursor') === 'next-1'
          ? apiOk({ items: [auditEntry({ auditId: 'a2' })], nextCursor: null })
          : apiOk({ items: [auditEntry()], nextCursor: 'next-1' }),
    });
    await signIn(page, ADMIN, '/salons/s1/history');

    await expect(page.getByTestId('history-entry')).toHaveCount(1);
    await page.getByTestId('history-more').click();

    await expect(page.getByTestId('history-entry')).toHaveCount(2);
    await expect(page.getByTestId('history-more')).toHaveCount(0);
  });
});
