import type { Page } from '@playwright/test';
import { type ApiMock, apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, test as base } from './fixtures/app.fixture';
import { choose } from './fixtures/select';

/**
 * A number typed by hand, key by key: `fill` sets the value in one step and cannot see what a
 * browser does to a key. A browser's own number field reads a comma and a point by the language of
 * its interface, whatever language the page is in, so the same keys are typed in each.
 */

type MockBackend = (account: typeof ADMIN, routes: MockRoutes) => Promise<ApiMock>;

/**
 * The language of the interface is an argument the browser starts with. The `locale` of a context
 * changes what a page is told, and leaves the number field in the language of the machine.
 */
const test = base.extend<{ browserLanguage: string }>({
  browserLanguage: ['en-US', { option: true }],
  context: async ({ playwright, browserLanguage, baseURL }, use) => {
    const browser = await playwright.chromium.launch({ args: [`--lang=${browserLanguage}`] });
    await use(await browser.newContext({ baseURL }));
    await browser.close();
  },
});

const BROWSER_LANGUAGES = ['uk', 'ru', 'ro', 'en-US'];

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const SALON = apiOk({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  addressCity: 'Chișinău',
  timezone: 'Europe/Chisinau',
  bookingForwardDays: 30,
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
});

const SEEN = '2026-06-01T00:00:00.000Z';
const SAVED = '2026-12-21T10:00:00.000Z';

const master = (overrides: Record<string, unknown> = {}) => ({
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
  updatedAt: SEEN,
  ...overrides,
});

const service = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: '',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 0,
  masterCopies: [],
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: SEEN,
  ...overrides,
});

const PATCH_MASTER = 'PATCH /admin/salons/s1/masters/m2';
const PATCH_SERVICE = 'PATCH /admin/salons/s1/services/svc1';

/** The form of a Майстер салону with this Комісія; the answer to a save repeats what was sent. */
const openCommission = async (
  page: Page,
  mockBackend: MockBackend,
  commissionPercent: number,
): Promise<ApiMock> => {
  const mock = await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons/s1': SALON,
    'GET /admin/salons/s1/masters/m2': apiOk(master({ commissionPercent })),
    [PATCH_MASTER]: (_url, body) =>
      apiOk(master({ ...(body as Record<string, unknown>), updatedAt: SAVED })),
  });
  await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
  await page.getByTestId('master-edit').click();
  return mock;
};

/** The form of a service of 30 minutes at 500 MDL; the answer to a save repeats what was sent. */
const openService = async (page: Page, mockBackend: MockBackend): Promise<ApiMock> => {
  const mock = await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons/s1': SALON,
    'GET /admin/dictionaries': apiOk({
      serviceCategories: ['haircut'],
      specializations: ['barber'],
      serviceCurrencies: ['MDL'],
    }),
    'GET /admin/salons/s1/services': apiOk({ items: [service()], bookingCounts: {} }),
    [PATCH_SERVICE]: (_url, body) =>
      apiOk(service({ ...(body as Record<string, unknown>), updatedAt: SAVED })),
  });
  await signIn(page, ADMIN, '/salons/s1/services');
  await page.getByTestId('service-edit').click();
  return mock;
};

const COMMISSION = 'edit-commissionPercent';
const PRICE = 'service-price';

const typeOver = async (page: Page, field: string, keys: string): Promise<void> => {
  await page.getByTestId(field).fill('');
  await page.getByTestId(field).pressSequentially(keys);
};

/** Marked, still as typed, told in words that a screen reader finds from the field, and unsaved. */
const expectRefused = async (
  page: Page,
  { field, save, shown, says }: { field: string; save: string; shown: string; says: string },
): Promise<void> => {
  const input = page.getByTestId(field);
  await expect(input, `typed «${shown}»`).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveValue(shown);
  await expect(input).toHaveAccessibleDescription(says);
  await expect(page.getByTestId(save)).toBeDisabled();
};

for (const browserLanguage of BROWSER_LANGUAGES) {
  test.describe(`a number typed in a browser set to ${browserLanguage}`, () => {
    test.use({ browserLanguage });

    for (const [typed, sent] of [
      ['7,5', 7.5],
      ['7.5', 7.5],
      ['35,5', 35.5],
    ] as const) {
      test(`a Комісія of ${typed} is sent as ${sent}`, async ({ page, mockBackend }) => {
        const mock = await openCommission(page, mockBackend, 40);

        await typeOver(page, COMMISSION, typed);
        await expect(page.getByTestId(COMMISSION)).toHaveValue(typed);
        await page.getByTestId('edit-save').click();

        await expect(page.getByTestId('master-form')).toHaveCount(0);
        await expect
          .poll(() => mock.bodies[PATCH_MASTER])
          .toEqual([{ updatedAt: SEEN, commissionPercent: sent }]);
      });
    }

    test('a Ціна with a comma or a point is refused, one with a space is saved', async ({
      page,
      mockBackend,
    }) => {
      const mock = await openService(page, mockBackend);

      for (const typed of ['1.000', '1,000', '1.500', '150,50', '150,00', '150 50']) {
        await typeOver(page, PRICE, typed);
        await expectRefused(page, {
          field: PRICE,
          save: 'service-save',
          shown: typed,
          says: 'Ціле число без крапки й коми, від 0 до 10\u00a0000\u00a0000.',
        });
      }

      await typeOver(page, PRICE, '1 500');
      await expect(page.getByTestId(PRICE)).toHaveAttribute('aria-invalid', 'false');
      await expect(page.getByTestId(PRICE)).toHaveAccessibleDescription('');
      await page.getByTestId('service-save').click();

      await expect(page.getByTestId('service-form')).toHaveCount(0);
      await expect
        .poll(() => mock.bodies[PATCH_SERVICE])
        .toEqual([{ updatedAt: SEEN, price: 1500 }]);
    });
  });
}

test.describe('a number that is not one', () => {
  test('is refused in the panel’s language, and stays in the field through a switch', async ({
    page,
    mockBackend,
  }) => {
    await openService(page, mockBackend);
    await typeOver(page, PRICE, '1.000');

    const says = {
      uk: 'Ціле число без крапки й коми, від 0 до 10\u00a0000\u00a0000.',
      ru: 'Целое число без точки и запятой, от 0 до 10\u00a0000\u00a0000.',
      ro: 'Un număr întreg, fără punct sau virgulă, de la 0 la 10\u00a0000\u00a0000.',
    };
    for (const { code, name } of LANGUAGES) {
      await choose(page.getByTestId('language-switcher'), name);
      await expectRefused(page, {
        field: PRICE,
        save: 'service-save',
        shown: '1.000',
        says: says[code],
      });
    }
  });

  test('is a Комісія of letters, of two signs, with a power or a minus', async ({
    page,
    mockBackend,
  }) => {
    await openCommission(page, mockBackend, 40);

    for (const typed of ['abc', '1e1', '-5', '7,5,5', '1.000,5', '100,5']) {
      await typeOver(page, COMMISSION, typed);
      await expectRefused(page, {
        field: COMMISSION,
        save: 'edit-save',
        shown: typed,
        // The second sentence stands under the field in any case.
        says: 'Число від 0 до 100. Нову Комісію має погодити Майстер; доти діє поточна.',
      });
    }
  });

  test('is a Тривалість with a fraction, or out of its limits', async ({ page, mockBackend }) => {
    await openService(page, mockBackend);

    for (const typed of ['37,5', '1.000', '0', '721']) {
      await typeOver(page, 'service-duration', typed);
      await expectRefused(page, {
        field: 'service-duration',
        save: 'service-save',
        shown: typed,
        says: 'Ціле число без крапки й коми, від 1 до 720.',
      });
    }
  });

  test('is told apart when a price is pasted with its spaces or its currency', async ({
    page,
    mockBackend,
  }) => {
    const mock = await openService(page, mockBackend);
    const price = page.getByTestId(PRICE);
    /** As a paste does it: the whole text in one step, over what was there. */
    const paste = async (text: string): Promise<void> => {
      await price.selectText();
      await page.keyboard.insertText(text);
    };

    await paste('1.500 MDL');
    await expectRefused(page, {
      field: PRICE,
      save: 'service-save',
      shown: '1.500 MDL',
      says: 'Ціле число без крапки й коми, від 0 до 10\u00a0000\u00a0000.',
    });

    await paste(' 1\u00a0500 ');
    await page.getByTestId('service-save').click();
    await expect(page.getByTestId('service-form')).toHaveCount(0);
    await expect.poll(() => mock.bodies[PATCH_SERVICE]).toEqual([{ updatedAt: SEEN, price: 1500 }]);
  });
});

test.describe('a number already stored', () => {
  for (const { code, name } of LANGUAGES) {
    test(`a Комісія of 35.5 opens with a comma in ${code} and is not sent with another change`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await openCommission(page, mockBackend, 35.5);
      await page.getByTestId('edit-cancel').click();
      await choose(page.getByTestId('language-switcher'), name);
      await page.getByTestId('master-edit').click();
      await expect(page.getByTestId(COMMISSION)).toHaveValue('35,5');

      // Typed over and put back, with either sign: not a change.
      await typeOver(page, COMMISSION, '40');
      await expect(page.getByTestId('edit-save')).toBeEnabled();
      await typeOver(page, COMMISSION, '35.5');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await expect(page.getByTestId(COMMISSION)).toHaveAttribute('aria-invalid', 'false');

      const cosmetologist = { uk: 'Косметолог', ru: 'Косметолог', ro: 'Cosmetolog' }[code];
      await choose(page.getByTestId('edit-specialization'), cosmetologist);
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('master-form')).toHaveCount(0);
      await expect
        .poll(() => mock.bodies[PATCH_MASTER])
        .toEqual([{ updatedAt: SEEN, specialization: 'cosmetologist' }]);
    });
  }

  test('a price is not changed by the arrows', async ({ page, mockBackend }) => {
    await openService(page, mockBackend);
    const price = page.getByTestId(PRICE);

    await price.click();
    await page.keyboard.press('ArrowUp');

    await expect(price).toHaveValue('500');
    await expect(page.getByTestId('service-save')).toBeDisabled();
  });
});
