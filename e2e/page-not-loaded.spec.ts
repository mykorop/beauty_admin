import type { Page } from '@playwright/test';
import { apiError, apiOk } from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  NO_DETAILED_STATS,
  expect,
  signIn,
  submitPassword,
  submitTotp,
  test,
} from './fixtures/app.fixture';
import { loseFiles } from './fixtures/lost-files';

const CLIENT = {
  clientId: 'c1',
  name: 'Maria Rusu',
  email: 'maria@bookme.md',
  phone: '+37360000001',
  status: 'active',
  createdAt: '2026-01-10T22:30:00.000Z',
};

const PANEL = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/stats/basic': EMPTY_STATS,
  'GET /admin/stats/detailed': NO_DETAILED_STATS,
  'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
  'GET /admin/clients': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [CLIENT] }),
  'GET /admin/clients/c1': apiOk({
    ...CLIENT,
    firstName: 'Maria',
    lastName: 'Rusu',
    avatarUrl: '',
    language: 'uk',
    deletedAt: null,
    blockedAt: null,
    blockedReason: null,
    updatedAt: null,
  }),
  'GET /admin/settings': apiOk({ ukrainianPhonesEnabled: false, updatedAt: null }),
};

const NOT_LOADED =
  'Сторінку не вдалося відкрити. Перевірте з’єднання і спробуйте ще раз. Якщо не допоможе, оновіть сторінку.';

/** The toasts on screen, by their text. */
const messages = (page: Page) => page.locator('.p-toast-message');

/**
 * What `read` finds in the document, asked again and again by the page itself: Playwright would wait
 * for a full load that has begun before it looks at the page still on screen.
 */
async function watch<T>(page: Page, read: () => T): Promise<() => T | undefined> {
  let last: T | undefined;
  await page.exposeFunction('seen', (found: T) => void (last = found));
  await page.evaluate(`setInterval(() => seen((${read})()), 50)`);
  return () => last;
}

/**
 * Holds the panel's own page the next time it is asked for: `asked` settles when a full load has
 * begun, and the page on screen stays until `letGo`. The click that leads to the load is awaited
 * only after that: Playwright can wait for the load before it ends the click.
 */
async function holdNextLoad(page: Page): Promise<{ asked: Promise<void>; letGo: () => void }> {
  let ask!: () => void;
  let letGo!: () => void;
  const asked = new Promise<void>((resolve) => (ask = resolve));
  const released = new Promise<void>((resolve) => (letGo = resolve));
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'document') {
      ask();
      await released;
    }
    await route.fallback();
  });
  return { asked, letGo };
}

test.describe('a page whose file does not load', () => {
  for (const as of ['offline', 'missing'] as const) {
    test(`a section says so and stays where it was, and a reload opens it (${as})`, async ({
      page,
      mockBackend,
    }) => {
      await page.clock.install();
      await mockBackend(ADMIN, PANEL);
      await signIn(page, ADMIN, '/audit-log');
      await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
      const files = await loseFiles(page, { after: 'app-shell', as });
      const settings = page.getByTestId('sidebar').getByRole('link', { name: 'Налаштування' });

      await settings.click();
      await expect(messages(page)).toContainText([NOT_LOADED]);
      await expect(page).toHaveURL(/\/audit-log$/);
      await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');

      await page.clock.fastForward(60_000);
      await expect(messages(page)).toHaveCount(0);
      await settings.click();
      await expect(messages(page)).toContainText([NOT_LOADED]);

      files.giveBack();
      await page.goto('/settings');
      await expect(page.getByTestId('section-title')).toHaveText('Налаштування');
    });
  }

  test('a list row and a card’s tab say so too, and leave what is on screen', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, '/clients');
    const row = page.getByTestId('client-row');
    await expect(row).toContainText('Maria Rusu');
    const files = await loseFiles(page, { after: 'app-shell' });

    await row.getByText(CLIENT.phone).click();
    await expect(messages(page)).toContainText([NOT_LOADED]);
    await expect(page).toHaveURL(/\/clients$/);
    await expect(row).toBeVisible();

    files.giveBack();
    await page.goto('/clients/c1/profile');
    await expect(page.getByTestId('card-title')).toHaveText('Maria Rusu');
    await loseFiles(page, { after: 'app-shell' });
    await page.getByTestId('card-tab').filter({ hasText: 'Активність' }).click();
    await expect(messages(page)).toContainText([NOT_LOADED]);
    await expect(page).toHaveURL(/\/clients\/c1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Maria Rusu');
  });

  test('the first page says so in the empty window until closed, and a reload opens the address asked for', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
    const files = await loseFiles(page, { after: 'app-root > *' });
    await page.clock.install();

    await page.goto('/settings?from=mail');
    await expect(messages(page)).toContainText([NOT_LOADED]);
    await expect(page).toHaveURL(/\/settings\?from=mail$/);
    // The loading sign would promise a page that is not coming.
    await expect(page.getByTestId('panel-loading')).toHaveCount(0);
    await page.clock.fastForward(60_000);
    await expect(messages(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'Закрити', exact: true }).click();
    await expect(messages(page)).toHaveCount(0);

    files.giveBack();
    await page.reload();
    await expect(page.getByTestId('section-title')).toHaveText('Налаштування');
  });
});

test.describe('the page after an accepted code, whose file does not load', () => {
  test('opens by a full load, without a word about the sign-in and without another code', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    const toCognito: string[] = [];
    page.on('request', (request) => {
      const operation = request.headers()['x-amz-target']?.split('.').pop();
      if (operation) toCognito.push(operation);
    });
    // An entry of the form older than the one that is signed in from.
    await page.goto('/login');
    await page.goto('/settings');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fsettings$/);
    const entries = await page.evaluate(() => history.length);
    const files = await loseFiles(page, { after: 'app-root > *' });
    const load = await holdNextLoad(page);

    const form = await watch(page, () => ({
      message: document.querySelector('.p-toast-detail')?.textContent,
      signInFailed: document.querySelector('[data-testid="login-error"]') !== null,
      confirm: document.querySelector('[data-testid="login-totp-submit"] button:enabled') !== null,
    }));

    await submitPassword(page, ADMIN.email);
    const confirmed = submitTotp(page, '123456');
    await load.asked;
    await expect.poll(form).toEqual({ message: NOT_LOADED, signInFailed: false, confirm: false });
    files.giveBack();
    load.letGo();
    await confirmed;

    await expect(page.getByTestId('section-title')).toHaveText('Налаштування');
    await expect(page).toHaveURL(/\/settings$/);
    await expect
      .poll(() => toCognito)
      .toEqual(['InitiateAuth', 'RespondToAuthChallenge', 'RespondToAuthChallenge']);
    expect(await page.evaluate(() => history.length), 'the page replaces the form').toBe(entries);
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
  });

  test('lost for good leaves the message of a first load, which opens the page once it is back', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await page.goto('/settings');
    await expect(page.getByTestId('login-email')).toBeVisible();
    const files = await loseFiles(page, { after: 'app-root > *', as: 'missing' });
    let loads = 0;
    page.on('request', (request) => void (request.isNavigationRequest() && loads++));

    await submitPassword(page, ADMIN.email);
    await submitTotp(page, '123456');

    await expect(page).toHaveURL(/\/settings$/);
    await expect(messages(page)).toContainText([NOT_LOADED]);
    await expect(page.getByTestId('login-email')).toHaveCount(0);

    files.giveBack();
    await page.reload();
    await expect(page.getByTestId('section-title')).toHaveText('Налаштування');
    expect(
      loads,
      'the one after the code and this reload: the panel does not go on by itself',
    ).toBe(2);
  });
});

test('a form over a live session gives way to the panel also when the panel’s files do not load', async ({
  page,
  context,
  mockBackend,
}) => {
  await mockBackend(ADMIN, PANEL);
  const otherTab = await context.newPage();
  await otherTab.goto('/login?returnUrl=%2Fsettings');
  await expect(otherTab.getByTestId('login-email')).toBeVisible();
  await signIn(page, ADMIN, '/audit-log');
  await expect(page.getByTestId('audit-empty')).toBeVisible();
  const files = await loseFiles(otherTab, { after: 'app-root > *' });

  await otherTab.evaluate(() => window.dispatchEvent(new Event('focus')));

  await expect(otherTab).toHaveURL(/\/settings$/);
  await expect(messages(otherTab)).toContainText([NOT_LOADED]);
  await expect(otherTab.getByTestId('login-email')).toHaveCount(0);
  files.giveBack();
  await otherTab.reload();
  await expect(otherTab.getByTestId('section-title')).toHaveText('Налаштування');
});

test.describe('the end of a session while the file of the sign-in page does not load', () => {
  /** A tab at `/audit-log`, one entry after `/settings`, that did not get that file ahead. */
  async function openWithoutSignInFile(page: Page): Promise<void> {
    await signIn(page, ADMIN, '/settings');
    await page.getByTestId('sidebar').getByRole('link', { name: 'Журнал дій' }).click();
    await expect(page.getByTestId('audit-empty')).toBeVisible();
    const files = await loseFiles(page, { after: 'app-shell', as: 'missing' });
    await page.reload();
    await expect(page.getByTestId('audit-empty')).toBeVisible();
    await expect.poll(() => files.lost.length).toBeGreaterThan(0);
  }

  /** Presses the button that ends the session; the panel is off the screen before the load is over. */
  async function leaveBy(page: Page, testId: 'sign-out' | 'audit-refresh'): Promise<void> {
    const panelShown = await watch(
      page,
      () => document.querySelector('app-shell')?.checkVisibility() ?? false,
    );
    await expect.poll(panelShown).toBe(true);
    const load = await holdNextLoad(page);

    const pressed = page.getByTestId(testId).click();
    await load.asked;
    await expect.poll(panelShown).toBe(false);
    load.letGo();
    await pressed;
  }

  test('«Вийти» takes the page off the screen at once and ends on the form', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await openWithoutSignInFile(page);

    await leaveBy(page, 'sign-out');

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('login-email')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fsettings$/);
    await expect(page.getByTestId('login-email')).toBeVisible();
  });

  test('an expired session does the same, with its message and the address to return to', async ({
    page,
    mockBackend,
  }) => {
    let expired = false;
    await mockBackend(ADMIN, {
      ...PANEL,
      'GET /admin/audit': () =>
        expired ? apiError(401, 'UNAUTHORIZED') : PANEL['GET /admin/audit'],
    });
    await openWithoutSignInFile(page);

    expired = true;
    await leaveBy(page, 'audit-refresh');

    await expect(page).toHaveURL(/\/login\?returnUrl=%2Faudit-log&reason=sessionExpired$/);
    await expect(page.getByTestId('login-info')).toContainText('Сесія спливла');
    await page.goBack();
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fsettings$/);
    await expect(page.getByTestId('login-email')).toBeVisible();
  });
});
