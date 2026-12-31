import type { Page } from '@playwright/test';
import { apiOk } from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  NO_DETAILED_STATS,
  expect,
  signIn,
  test,
} from './fixtures/app.fixture';
import { MARIA_ROUTES } from './fixtures/client';

/**
 * A browser keeps the page it leaves in its memory, and Back shows it as it was, without a load.
 * Playwright turns that off, and the headless shell it runs by default cannot do it at all, so in
 * the other specs Back always loads the page anew. That is why these tests have a file of their
 * own: a browser is chosen for a whole file only.
 */
test.use({
  channel: 'chromium',
  launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
});

const PANEL = {
  'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
  'GET /admin/stats/basic': EMPTY_STATS,
  'GET /admin/stats/detailed': NO_DETAILED_STATS,
  ...MARIA_ROUTES,
};

/** Tells afterwards whether the browser has shown the page now open in `page` out of its memory. */
async function noteReturn(page: Page): Promise<() => Promise<boolean>> {
  await page.evaluate(() =>
    addEventListener('pageshow', ({ persisted }) =>
      sessionStorage.setItem('returned', String(persisted)),
    ),
  );
  return async () => (await page.evaluate(() => sessionStorage.getItem('returned'))) === 'true';
}

/** Not `page.goBack()`: that waits for a load, and a page out of the memory has none. */
async function goBack(page: Page): Promise<void> {
  await page.evaluate(() => history.back());
}

test.describe('Back after «Вийти» to a page the browser has kept', () => {
  test('opens the sign-in form in a tab that had gone on to another site', async ({
    page,
    context,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await context.route('https://other.example/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>Another site</p>' }),
    );
    await signIn(page, ADMIN);
    await expect(page.getByTestId('tile-salons-total')).toBeVisible();
    const otherTab = await context.newPage();
    await otherTab.goto('/clients/c1/profile');
    await expect(otherTab.getByTestId('card-title')).toHaveText('Maria Rusu');
    const hasReturned = await noteReturn(otherTab);
    await otherTab.goto('https://other.example/');

    await page.getByTestId('sign-out').click();
    await expect(page.getByTestId('login-email')).toBeVisible();
    await goBack(otherTab);

    await expect(otherTab.getByTestId('login-email')).toBeVisible();
    await expect(otherTab).toHaveURL('/login?returnUrl=%2Fclients%2Fc1%2Fprofile');
    await expect(otherTab.getByTestId('card-title')).toHaveCount(0);
    expect(await hasReturned()).toBe(true);
  });

  test('opens the sign-in form in the same tab, after two pages opened by their address', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, PANEL);
    await signIn(page, ADMIN, '/clients/c1/profile');
    await expect(page.getByTestId('card-title')).toHaveText('Maria Rusu');
    const hasReturned = await noteReturn(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('tile-salons-total')).toBeVisible();

    await page.getByTestId('sign-out').click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('login-email')).toBeVisible();
    await goBack(page);
    await expect(page).toHaveURL('/login?returnUrl=%2Fdashboard');
    await goBack(page);

    await expect(page).toHaveURL('/login?returnUrl=%2Fclients%2Fc1%2Fprofile');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect(page.getByTestId('card-title')).toHaveCount(0);
    expect(await hasReturned()).toBe(true);
  });
});
