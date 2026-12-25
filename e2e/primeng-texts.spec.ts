import type { Page } from '@playwright/test';
import { apiError, apiOk } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { closeList, openList, searchOf } from './fixtures/select';

/**
 * The strings PrimeNG brings itself (empty lists, the names a screen reader meets) in the panel's
 * language. None of them is in a template of the panel, so reading one would not show their English.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const profile = (index: number) => ({
  name: `Profile ${index}`,
  city: 'Chișinău',
  cityCode: '0100000',
  ownerName: 'Ana Rusu',
  specialization: 'barber',
  email: `p${index}@bookme.md`,
  phone: '+37360000000',
  rating: 4.5,
  reviewCount: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
});

/** Two pages of profiles, identified as the list in question identifies them. */
const listing = (id: 'salonId' | 'masterId' | 'clientId') =>
  apiOk({
    builtAt: '2026-09-20T10:00:00.000Z',
    items: Array.from({ length: 30 }, (_, index) => ({ [id]: `p${index}`, ...profile(index) })),
  });

const SALONS = listing('salonId');

/** What each language calls the lists, an empty one included, and the controls of a paginator. */
const NAMES = {
  uk: {
    switcher: 'Мова інтерфейсу',
    options: 'Список варіантів',
    nothing: 'Нічого не знайдено.',
    paginator: ['Перша сторінка', 'Попередня сторінка', 'Наступна сторінка', 'Остання сторінка'],
    pageSize: 'Рядків на сторінці',
  },
  ru: {
    switcher: 'Язык интерфейса',
    options: 'Список вариантов',
    nothing: 'Ничего не найдено.',
    paginator: [
      'Первая страница',
      'Предыдущая страница',
      'Следующая страница',
      'Последняя страница',
    ],
    pageSize: 'Строк на странице',
  },
  ro: {
    switcher: 'Limba interfeței',
    options: 'Listă de opțiuni',
    nothing: 'Nu s-a găsit nimic.',
    paginator: ['Prima pagină', 'Pagina anterioară', 'Pagina următoare', 'Ultima pagină'],
    pageSize: 'Rânduri pe pagină',
  },
};

const startIn = (page: Page, language: string) =>
  page.addInitScript((code) => localStorage.setItem('bookme.admin.language', code), language);

test('a list with nothing left by its filter says so in the language just switched to', async ({
  page,
  mockBackend,
}) => {
  await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
  await signIn(page, ADMIN, '/salons');
  // The header and a page of 25.
  await expect(page.getByRole('row')).toHaveCount(26);
  const filter = page.getByTestId('salons-city-filter');

  for (const language of LANGUAGES) {
    await switchLanguage(page, language.name);

    const { options, nothing } = NAMES[language.code];
    const list = page.getByRole('listbox', { name: options });
    await expect(async () => {
      await openList(filter);
      await expect(list).toBeVisible({ timeout: 2_000 });
      await searchOf(filter).fill('zzzz', { timeout: 2_000 });
      await expect(list).toHaveText(nothing, { timeout: 2_000 });
    }).toPass();

    await closeList(filter);
  }
});

for (const list of [
  { path: '/salons', call: 'GET /admin/salons', id: 'salonId' },
  { path: '/independent-masters', call: 'GET /admin/masters', id: 'masterId' },
  { path: '/clients', call: 'GET /admin/clients', id: 'clientId' },
] as const) {
  test(`the paginator of ${list.path} is named in the language just switched to`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, [list.call]: listing(list.id) });
    await signIn(page, ADMIN, list.path);
    // The header and a page of 25.
    await expect(page.getByRole('row')).toHaveCount(26);

    for (const language of LANGUAGES) {
      await switchLanguage(page, language.name);

      const { paginator, pageSize } = NAMES[language.code];
      for (const name of paginator) {
        await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
      }
      await expect(page.getByRole('combobox', { name: pageSize })).toBeVisible();
    }
  });
}

for (const language of LANGUAGES) {
  test(`a dropdown is one control for a screen reader, in ${language.code}`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/salons': SALONS });
    await startIn(page, language.code);
    const { switcher, pageSize } = NAMES[language.code];
    const arrows = page.getByRole('button', { name: 'dropdown trigger' });

    await page.goto('/login');
    await expect(page.getByRole('combobox', { name: switcher })).toBeVisible();
    await expect(arrows).toHaveCount(0);

    await signIn(page, ADMIN, '/salons');
    await expect(page.getByRole('row')).toHaveCount(26);
    await expect(page.getByRole('combobox', { name: switcher })).toBeVisible();
    await expect(page.getByRole('combobox', { name: pageSize })).toBeVisible();
    await expect(arrows).toHaveCount(0);

    // Hidden from a screen reader only: the pointer still opens the list with it.
    await page.getByTestId('salons-status-filter').locator('.p-select-dropdown').click();
    await expect(page.getByRole('listbox')).toBeVisible();
  });

  test(`the «×» of a toast is named in ${language.code}`, async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': apiError(500, 'INTERNAL_SERVER_ERROR', 'boom'),
      'GET /admin/salons': SALONS,
    });
    await startIn(page, language.code);
    await signIn(page, ADMIN, '/salons');

    await page
      .getByTestId('toast')
      .getByRole('button', { name: language.close, exact: true })
      .click();
    await expect(page.locator('.p-toast-message')).toHaveCount(0);
  });
}
