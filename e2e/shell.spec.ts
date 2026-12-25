import type { Page } from '@playwright/test';
import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  NO_DETAILED_STATS,
  expect,
  signIn,
  test,
} from './fixtures/app.fixture';
import { choose } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

test('narrow navigation opens by keyboard, closes on Escape or selection, and returns focus', async ({
  page,
  mockBackend,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/stats/basic': EMPTY_STATS,
    'GET /admin/stats/detailed': NO_DETAILED_STATS,
    'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
  });
  await signIn(page, ADMIN);

  const toggle = page.getByRole('button', { name: 'Навігація', exact: true });
  const navigation = page.getByTestId('sidebar');
  await expect(navigation).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(navigation.getByRole('link')).toHaveCount(9);
  await page.keyboard.press('Tab');
  await expect(navigation.getByRole('link').first()).toBeFocused();
  await expect(navigation.getByRole('link').first()).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(navigation).toBeHidden();
  await expect(toggle).toBeFocused();

  await page.keyboard.press('Space');
  await navigation.getByRole('link', { name: 'Журнал дій' }).click();
  await expect(page).toHaveURL(/\/audit-log$/);
  await expect(navigation).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(page.getByTestId('section-title')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test.describe('the open narrow menu', () => {
  const menuOf = (page: Page) => ({
    // Hidden too: a wide window has no use for the button, but its state still says what is open.
    toggle: page.getByRole('button', { name: 'Навігація', exact: true, includeHidden: true }),
    navigation: page.getByTestId('sidebar'),
  });

  test.beforeEach(async ({ page, mockBackend }) => {
    await page.setViewportSize({ width: 1023, height: 768 });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
      'GET /admin/clients': apiOk({ builtAt: '2026-12-25T09:00:00Z', items: [] }),
    });
  });

  test('is closed by Back and Forward, and takes the focus along only from inside', async ({
    page,
  }) => {
    await signIn(page, ADMIN);
    const { toggle, navigation } = menuOf(page);
    await toggle.click();
    await navigation.getByRole('link', { name: 'Журнал дій' }).click();
    await expect(page.getByRole('heading', { name: 'Журнал дій' })).toBeVisible();

    await toggle.click();
    await expect(navigation).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(navigation.getByRole('link').first()).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(navigation).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();

    await toggle.click();
    await expect(navigation).toBeVisible();
    const signOut = page.getByTestId('sign-out').getByRole('button');
    await signOut.focus();
    await page.goForward();
    await expect(page).toHaveURL(/\/audit-log$/);
    await expect(navigation).toBeHidden();
    await expect(signOut).toBeFocused();
  });

  test('stays closed after the window was wide in between', async ({ page }) => {
    await signIn(page, ADMIN);
    const { toggle, navigation } = menuOf(page);
    await toggle.click();
    await expect(navigation).toBeVisible();
    await page.keyboard.press('Tab');
    const first = navigation.getByRole('link').first();
    await expect(first).toBeFocused();

    await page.setViewportSize({ width: 1440, height: 768 });
    await expect(toggle).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // The wide window shows the same links beside the page: whoever stands on one stays there.
    await expect(first).toBeFocused();

    await page.setViewportSize({ width: 1023, height: 768 });
    await expect(toggle).toBeVisible();
    await expect(navigation).toBeHidden();

    // One press opens it again, the next one, on the «×», closes it.
    await toggle.click();
    await expect(navigation).toBeVisible();
    await toggle.click();
    await expect(navigation).toBeHidden();
  });

  test('is left open by a search typed under it, and closed by Back to that search', async ({
    page,
  }) => {
    await signIn(page, ADMIN, '/clients');
    const { toggle, navigation } = menuOf(page);
    await toggle.click();
    await page.getByTestId('clients-search').fill('Олена');
    await expect(page).toHaveURL(/\/clients\?q=/);
    await expect(navigation).toBeVisible();

    // Choosing the section it is in drops the search; the menu closes though the page is the same.
    await navigation.getByRole('link', { name: 'Клієнти' }).click();
    await expect(page).toHaveURL(/\/clients$/);
    await expect(navigation).toBeHidden();
    // Once more, now to the very address it is at: the router goes nowhere.
    await toggle.click();
    await navigation.getByRole('link', { name: 'Клієнти' }).click();
    await expect(navigation).toBeHidden();

    await toggle.click();
    await expect(navigation).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/clients\?q=/);
    await expect(navigation).toBeHidden();
  });
});

/** `index.html` draws it, so it is there before any script runs and any answer comes. */
test.describe('the loading sign', () => {
  const signOf = (page: Page) => page.getByTestId('panel-loading');

  /**
   * Holds scripts until the spec decides what becomes of them: all of them, or with `afterStart`
   * those asked for once the panel itself runs, the files of its pages among them.
   */
  async function holdScripts(page: Page, { afterStart = false } = {}) {
    let decide!: (fate: 'load' | 'fail') => void;
    let arrive!: () => void;
    const fate = new Promise<'load' | 'fail'>((resolve) => (decide = resolve));
    const requested = new Promise<void>((resolve) => (arrive = resolve));
    await page.route('**/*', async (route) => {
      const held =
        route.request().resourceType() === 'script' &&
        (!afterStart || (await page.locator('app-root > *').count()) > 0);
      if (held) {
        arrive();
        if ((await fate) === 'fail') {
          await route.abort('internetdisconnected');
          return;
        }
      }
      await route.fallback();
    });
    return { requested, decide };
  }

  test('stands until the backend has said who is signed in, and the page replaces it', async ({
    page,
    mockBackend,
  }) => {
    const check = holdResponse(ME);
    let checkIsSlow = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': () => (checkIsSlow ? check.respond() : ME),
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');

    checkIsSlow = true;
    await page.reload();
    await check.requested;
    await expect(signOf(page)).toBeVisible();
    await expect(signOf(page)).toHaveText(/BookMe\.\s*BookMe Admin/);
    await expect(signOf(page).locator('.panel-loading-spinner')).toBeVisible();

    await check.release();
    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
    await expect(signOf(page)).toHaveCount(0);
  });

  test('is there while the scripts load, and not in the first 0.3 s, so a quick start shows none', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {});
    const scripts = await holdScripts(page);
    await page.goto('/', { waitUntil: 'commit' });
    // Until its styles have come, the sign shows at once and has no clock to set.
    await expect.poll(() => signOf(page).evaluate((sign) => sign.getAnimations().length)).toBe(1);
    await expect(signOf(page)).toBeVisible();

    // The clock of the sign itself, set by hand: a busy machine does not change the answer.
    const visibilityAt = (time: number) =>
      signOf(page).evaluate((sign, at) => {
        const [appearing] = sign.getAnimations();
        appearing.pause();
        appearing.currentTime = at;
        return getComputedStyle(sign).visibility;
      }, time);
    expect(await visibilityAt(290)).toBe('hidden');
    expect(await visibilityAt(310)).toBe('visible');

    scripts.decide('load');
    await page.waitForLoadState('load');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect(signOf(page)).toHaveCount(0);
  });

  test('stays through the redirect to the sign-in form until the form is there', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {});
    const scripts = await holdScripts(page, { afterStart: true });
    await page.goto('/audit-log');
    await scripts.requested;
    await expect(signOf(page)).toBeVisible();

    scripts.decide('load');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Faudit-log$/);
    await expect(signOf(page)).toHaveCount(0);
  });

  test('goes when the file of the first page does not come', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {});
    const scripts = await holdScripts(page, { afterStart: true });
    await page.goto('/');
    await scripts.requested;
    await expect(signOf(page)).toBeVisible();

    scripts.decide('fail');
    await expect(signOf(page)).toHaveCount(0);
    await expect(page.getByTestId('login-email')).toHaveCount(0);
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('does not promise a panel that cannot come', async ({ page }) => {
      await page.goto('/');
      await expect(signOf(page)).toHaveCSS('display', 'none');
    });
  });
});

test.describe('language', () => {
  test('switches the interface and survives a reload', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);
    const salons = page.getByTestId('sidebar').getByRole('link').nth(1);
    await expect(salons).toHaveText('Салони');

    await page.getByTestId('language-switcher').click();
    await page.getByRole('option', { name: 'Română' }).click();
    await expect(salons).toHaveText('Saloane');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro');

    await page.reload();
    await expect(salons).toHaveText('Saloane');

    await page.getByTestId('language-switcher').click();
    await page.getByRole('option', { name: 'Русский' }).click();
    await expect(salons).toHaveText('Салоны');
  });
});

/** WCAG 2.4.2: browser tabs, history entries and bookmarks are told apart by it. */
test.describe('the title of the browser tab', () => {
  const NO_PROFILES = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });
  const NO_ENTRIES = apiOk({ items: [], nextCursor: null });

  test('names the sign-in form and every section', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/salons': NO_PROFILES,
      'GET /admin/masters': NO_PROFILES,
      'GET /admin/clients': NO_PROFILES,
      'GET /admin/appointments/day': apiOk({ run: null, result: null }),
      'GET /admin/reviews': NO_ENTRIES,
      'GET /admin/audit': NO_ENTRIES,
      'GET /admin/activity': NO_ENTRIES,
      'GET /admin/settings': apiOk({ ukrainianPhonesEnabled: false, updatedAt: null }),
    });
    await page.goto('/');
    await expect(page).toHaveTitle('Вхід для адміністратора · BookMe Admin');

    await signIn(page, ADMIN);
    await expect(page).toHaveTitle('Дашборд · BookMe Admin');

    for (const section of [
      'Салони',
      'Незалежні майстри',
      'Клієнти',
      'Записи',
      'Відгуки',
      'Журнал дій',
      'Журнал активності',
      'Налаштування',
      'Дашборд',
    ]) {
      await page.getByTestId('sidebar').getByRole('link', { name: section, exact: true }).click();
      await expect(page).toHaveTitle(`${section} · BookMe Admin`);
    }
  });

  test('follows a switch of the language without a navigation', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': NO_PROFILES });
    const languages = page.getByTestId('language-switcher');
    await page.goto('/clients');
    await expect(page).toHaveTitle('Вхід для адміністратора · BookMe Admin');
    await choose(languages, 'Русский');
    await expect(page).toHaveTitle('Вход для администратора · BookMe Admin');

    await signIn(page, ADMIN, '/clients');
    await expect(page).toHaveTitle('Клиенты · BookMe Admin');
    let navigations = 0;
    page.on('framenavigated', () => navigations++);

    await choose(languages, 'Română');
    await expect(page).toHaveTitle('Clienți · BookMe Admin');
    expect(navigations).toBe(0);
  });
});

test.describe('backend refusals', () => {
  test('a known error code is shown in the interface language', async ({
    page,
    mockBackend,
  }, info) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date('2026-09-23T09:00:00Z'));
    await mockBackend(ADMIN, {
      'GET /admin/me': apiError(500, 'INTERNAL_SERVER_ERROR', 'boom'),
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);

    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(page.getByTestId('toast')).not.toContainText('boom');
    await expect(page.getByRole('alert')).toHaveCSS('color', 'rgb(252, 165, 165)');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('toast-sign-in.png'), animations: 'disabled' });
  });

  test('an unknown error code is shown as it is', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': apiError(409, 'SOME_NEW_DOMAIN_LAW', 'english prose'),
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);

    await expect(page.getByTestId('toast')).toContainText('SOME_NEW_DOMAIN_LAW');
  });

  test('the header names the administrator after a profile check that failed', async ({
    page,
    mockBackend,
  }) => {
    let checkFails = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': () => (checkFails ? apiError(500, 'INTERNAL_SERVER_ERROR', 'boom') : ME),
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);

    checkFails = true;
    await page.reload();
    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');
    await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);

    // The backend is well again, but moving inside the shell does not ask it who is signed in.
    checkFails = false;
    await page.getByTestId('sidebar').getByRole('link', { name: 'Дашборд' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
  });
});

test.describe('the toast of a refusal', () => {
  for (const width of [1440, 1280]) {
    test(`leaves «Оновити» and «Вийти» free to press at ${width}px`, async ({
      page,
      mockBackend,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': NO_DETAILED_STATS,
      });
      await signIn(page, ADMIN);
      await expect(page.getByTestId('tile-salons-total')).toBeVisible();
      const refresh = page.getByTestId('dashboard-refresh').getByRole('button');
      const signOut = page.getByTestId('sign-out').getByRole('button');
      let refused = 0;
      await page.route('**/admin/stats/basic**', (route) => {
        refused++;
        return route.abort('internetdisconnected');
      });

      await refresh.click();
      await expect(page.getByTestId('toast')).toContainText('Немає зв’язку із сервером.');

      // Measured, not only pressed: a press waits for a toast in its way to go, and then lands.
      const toast = (await page.locator('.p-toast').boundingBox())!;
      for (const button of [refresh, signOut]) {
        const { y, height } = (await button.boundingBox())!;
        expect(y + height).toBeLessThan(toast.y);
      }
      await refresh.click();
      await expect.poll(() => refused).toBe(2);
      await signOut.click();
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  test('tells reads that fail for one reason once, and again after it has gone', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.install();
    const day = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/appointments/day': day.respond,
    });
    await signIn(page, ADMIN);
    await expect(page.getByTestId('tile-salons-total')).toBeVisible();
    let unanswered = 0;
    await page.route(/\/admin\/(salons|masters|clients)(\?|$)/, async (route) => {
      await route.abort('internetdisconnected');
      unanswered++;
    });
    const messages = page.locator('.p-toast-message');
    const noConnection = messages.filter({ hasText: 'Немає зв’язку із сервером.' });
    const sections = page.getByTestId('sidebar');

    // «Записи» asks for the day and for the three lists of its pickers at once. The day is refused
    // last: once the page says so, it has heard of the three lists too.
    await sections.getByRole('link', { name: 'Записи' }).click();
    await expect.poll(() => unanswered).toBe(3);
    await day.release();
    await expect(page.getByTestId('appointments-day-load-failed')).toBeVisible();
    await expect(messages.filter({ hasText: 'Помилка на сервері.' })).toHaveCount(1);
    await expect(noConnection).toHaveCount(1);

    await page.clock.fastForward(8_000);
    await expect(messages).toHaveCount(0);

    await sections.getByRole('link', { name: 'Клієнти' }).click();
    await expect(noConnection).toHaveCount(1);
  });
});

test.describe('session', () => {
  test('a session that cannot be renewed returns to the same address after signing in again', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    // A section that leaves a parameter it does not know alone: this is about the address the
    // shell returns to, not about the section.
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');

    // What an expired refresh token leaves behind: no usable tokens in the browser.
    await page.evaluate(() => {
      Object.keys(localStorage)
        .filter((key) => key.startsWith('CognitoIdentityServiceProvider.'))
        .forEach((key) => localStorage.removeItem(key));
    });
    await page.goto('/audit-log?city=Chisinau');

    await expect(page).toHaveURL(/\/login\?returnUrl=%2Faudit-log%3Fcity%3DChisinau/);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');

    await signIn(page, ADMIN, page.url());
    await expect(page).toHaveURL(/\/audit-log\?city=Chisinau$/);
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
  });
});
