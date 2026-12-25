import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';

/**
 * What the tables of Салони, Незалежні майстри and Клієнти are called; what the three say while their
 * list has not arrived, and once a refused «Оновити» has left them the list they had; that a total of
 * thousands is written by the language; that a typed search is one step for Back; and that each finds
 * a person however his phone and name are written. The three are one table (`ProfileTablePage`), each
 * with a template of its own, so every case runs on all three; «Місто» on two, because a Клієнт has
 * none.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const REFUSED = apiError(500, 'INTERNAL_SERVER_ERROR');

const profile = (id: string, name: string, phone = '+37360000000') => ({
  // Each list identifies its rows by an id of its own and ignores the other two.
  salonId: id,
  masterId: id,
  clientId: id,
  name,
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  specialization: 'barber',
  email: `${id}@bookme.md`,
  phone,
  rating: 4.5,
  reviewCount: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
});

const LISTING = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [profile('p1', 'Beauty Lab'), profile('p2', 'Maria Rusu')],
});

for (const list of [
  {
    path: '/salons',
    call: 'GET /admin/salons',
    testId: 'salons',
    title: { uk: 'Салони', ru: 'Салоны', ro: 'Saloane' },
  },
  {
    path: '/independent-masters',
    call: 'GET /admin/masters',
    testId: 'masters',
    title: { uk: 'Незалежні майстри', ru: 'Независимые мастера', ro: 'Maeștri independenți' },
  },
  {
    path: '/clients',
    call: 'GET /admin/clients',
    testId: 'clients',
    title: { uk: 'Клієнти', ru: 'Клиенты', ro: 'Clienți' },
  },
]) {
  test.describe(`the list of ${list.path}`, () => {
    test('is a table named as the section, in every language', async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: LISTING });
      await signIn(page, ADMIN, list.path);
      await expect(page.getByTestId(`${list.testId}-total`)).toBeVisible();

      for (const { code, name } of LANGUAGES) {
        await switchLanguage(page, name);
        await expect(
          page.getByRole('table', { name: list.title[code], exact: true }),
        ).toContainText('Beauty Lab');
      }
    });

    test('names no total until it has arrived', async ({ page, mockBackend }) => {
      const held = holdResponse(LISTING);
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: held.respond });
      await signIn(page, ADMIN, list.path);
      const total = page.getByTestId(`${list.testId}-total`);

      await held.requested;
      await expect(page.getByTestId(`${list.testId}-search`)).toBeVisible();
      await expect(total).toHaveCount(0);

      await held.release();
      await expect(total).toHaveText('Знайдено: 2');
    });

    test('names no total when it was refused, and one once «Оновити» brings it', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.call]: (url) => (url.searchParams.get('refresh') === 'true' ? LISTING : REFUSED),
      });
      await signIn(page, ADMIN, list.path);
      const total = page.getByTestId(`${list.testId}-total`);

      await expect(page.getByTestId(`${list.testId}-empty`)).toHaveText(
        'Не вдалося завантажити список. Натисніть «Оновити».',
      );
      await expect(total).toHaveCount(0);

      await page.getByTestId(`${list.testId}-refresh`).click();
      await expect(total).toHaveText('Знайдено: 2');
    });

    test('writes a total of thousands by the language, also after a switch', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.call]: apiOk({
          builtAt: '2026-09-20T10:00:00.000Z',
          items: Array.from({ length: 1539 }, (_, index) => profile(`p${index}`, `Name ${index}`)),
        }),
      });
      await signIn(page, ADMIN, list.path);
      const total = page.getByTestId(`${list.testId}-total`);

      // A regular expression: a string would take U+00A0 for the space a line may end at.
      await expect(total).toHaveText(/^Знайдено: 1\u00a0539$/);

      await switchLanguage(page, 'Română');
      await expect(total).toHaveText('Rezultate: 1.539');

      await switchLanguage(page, 'Русский');
      await expect(total).toHaveText(/^Найдено: 1\u00a0539$/);
    });

    test('stays searchable after a refused «Оновити»: a search without a match says so', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.call]: (url) => (url.searchParams.get('refresh') === 'true' ? REFUSED : LISTING),
      });
      await signIn(page, ADMIN, list.path);
      const total = page.getByTestId(`${list.testId}-total`);
      await expect(total).toHaveText('Знайдено: 2');

      await page.getByTestId(`${list.testId}-refresh`).click();
      await expect(page.getByTestId('toast')).toContainText(
        'Помилка на сервері. Спробуйте пізніше.',
      );
      await expect(total).toHaveText('Знайдено: 2');

      await page.getByTestId(`${list.testId}-search`).fill('zzzz');
      await expect(page.getByTestId(`${list.testId}-empty`)).toHaveText('Нічого не знайдено.');
      await expect(total).toHaveText('Знайдено: 0');
    });

    test('Back from a typed search returns to the list as it was, also to its second page', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.call]: apiOk({
          builtAt: '2026-09-20T10:00:00.000Z',
          items: [
            profile('p0', 'Beauty Lab'),
            ...Array.from({ length: 29 }, (_, index) => profile(`p${index + 1}`, `Name ${index}`)),
          ],
        }),
      });
      await signIn(page, ADMIN, list.path);
      const search = page.getByTestId(`${list.testId}-search`);
      const rows = page.getByTestId(`${list.testId}-table`).locator('tbody tr');
      await expect(rows).toHaveCount(25);

      const searchAndGoBack = async (addressBefore: RegExp) => {
        await search.fill('beauty');
        await expect(page).toHaveURL(new RegExp(`${list.path}\\?q=beauty$`));
        await expect(rows).toHaveCount(1);
        await expect(rows).toContainText('Beauty Lab');
        await page.goBack();
        await expect(page).toHaveURL(addressBefore);
        await expect(search).toHaveValue('');
      };
      await searchAndGoBack(new RegExp(`${list.path}$`));
      await expect(rows).toHaveCount(25);

      await page.getByRole('button', { name: 'Наступна сторінка' }).click();
      await expect(rows).toHaveCount(5);
      await searchAndGoBack(new RegExp(`${list.path}\\?page=2$`));
      await expect(rows).toHaveCount(5);
    });

    test('finds a person by the phone and the name as they are usually written', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [list.call]: apiOk({
          builtAt: '2026-09-20T10:00:00.000Z',
          items: [
            profile('p1', 'Дарина Орлеанська', '+37360024008'),
            profile('p2', 'Роман Пʼятко'),
            profile('p3', 'Олена Ștefănescu'),
          ],
        }),
      });
      await signIn(page, ADMIN, list.path);
      const rows = page.getByTestId(`${list.testId}-table`).locator('tbody tr');
      await expect(rows).toHaveCount(3);

      for (const [typed, name] of [
        ['060024008', 'Дарина Орлеанська'],
        ["П'ятко", 'Роман Пʼятко'],
        ['Орлеанська Дарина', 'Дарина Орлеанська'],
        ['Stefanescu', 'Олена Ștefănescu'],
      ]) {
        await page.getByTestId(`${list.testId}-search`).fill(typed);
        await expect(rows).toHaveCount(1);
        await expect(rows).toContainText(name);
      }
    });
  });
}

for (const list of [
  { path: '/salons', call: 'GET /admin/salons', testId: 'salons' },
  { path: '/independent-masters', call: 'GET /admin/masters', testId: 'masters' },
]) {
  test.describe(`the «Місто» filter of ${list.path}`, () => {
    const CITIES = apiOk({
      builtAt: '2026-09-20T10:00:00.000Z',
      items: [
        // Older than the city directory: a name typed by hand and no code.
        { ...profile('p1', 'Legacy'), city: 'Chisinau', cityCode: '' },
        profile('p2', 'Today'),
        { ...profile('p3', 'Abroad'), city: 'Чернівці', cityCode: '' },
        { ...profile('p4', 'Abroad too'), city: 'чернівці', cityCode: '' },
      ],
    });

    test('offers each city once and lists every profile of it', async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: CITIES });
      await signIn(page, ADMIN, list.path);
      const rows = page.getByTestId(`${list.testId}-table`).locator('tbody tr');
      await expect(rows).toHaveCount(4);
      const filter = page.getByTestId(`${list.testId}-city-filter`);

      await expect(async () => {
        await filter.click({ timeout: 2_000 });
        const typed = page.locator('.p-select-filter');
        // A repeat finds what the last try has typed.
        await typed.fill('', { timeout: 2_000 });
        const options = page.getByRole('option');
        await expect(options).toHaveText(['Чернівці', 'Chișinău'], { timeout: 2_000 });
        await typed.fill('chisinau', { timeout: 2_000 });
        await expect(options).toHaveText(['Chișinău'], { timeout: 2_000 });
        await options.click({ timeout: 2_000 });
        await expect(filter).toContainText('Chișinău', { timeout: 2_000 });
      }).toPass();

      await expect(rows).toHaveCount(2);
      await expect(rows.filter({ hasText: 'Legacy' })).toHaveCount(1);
      await expect(rows.filter({ hasText: 'Today' })).toHaveCount(1);
      await expect(page).toHaveURL(/\?city=0100000$/);
    });

    test('opens the same entry from an address with an old spelling', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: CITIES });
      await signIn(page, ADMIN, `${list.path}?city=Chisinau`);

      await expect(page.getByTestId(`${list.testId}-total`)).toHaveText('Знайдено: 2');
      const filter = page.getByTestId(`${list.testId}-city-filter`);
      await expect(filter).toContainText('Chișinău');
      await expect(async () => {
        await filter.click({ timeout: 2_000 });
        await expect(page.getByRole('option')).toHaveText(['Чернівці', 'Chișinău'], {
          timeout: 2_000,
        });
      }).toPass();
      await expect(page.getByRole('option', { name: 'Chișinău' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });
  });
}
