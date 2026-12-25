import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  type HeldResponse,
  holdResponse,
  type MockResponse,
} from './fixtures/api-mock';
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
import {
  answerRenewal,
  answerRevokeToken,
  RENEWAL_REFUSED,
  VALID_TOTP,
} from './fixtures/cognito-mock';
import { choose } from './fixtures/select';
import { MARIA_ROUTES } from './fixtures/client';
import { holdNextLoad, watch } from './fixtures/full-load';
import { showAgain } from './fixtures/show-again';
import {
  changeStoredRole,
  expireToken,
  forgetTokens,
  storedSession,
} from './fixtures/stored-session';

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

/** WCAG 2.4.1: a way past what every page repeats. Below 1024px the menu is folded. */
for (const size of [
  { width: 1440, height: 900 },
  { width: 1023, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`the first Tab at ${size.width}px offers the way past the menu to the content`, async ({
    page,
    mockBackend,
  }) => {
    await page.setViewportSize(size);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    const ADDRESS = '/audit-log?targetType=salon';
    const skip = page.getByRole('link', { name: 'Перейти до вмісту' });
    /** Nothing covers it or cuts it off: a point outside the window belongs to no element. */
    const isWholeOnTop = () =>
      skip.evaluate((link) => {
        const { left, right, top, bottom } = link.getBoundingClientRect();
        return [left + 4, right - 4].every((x) =>
          [top + 4, bottom - 4].every((y) => document.elementFromPoint(x, y) === link),
        );
      });
    const content = page.locator('main');
    const refresh = page.getByTestId('audit-refresh').getByRole('button');

    for (const { way, open } of [
      { way: 'in place of the sign-in form', open: () => signIn(page, ADMIN, ADDRESS) },
      { way: 'after a reload', open: () => page.reload() },
    ]) {
      await test.step(way, async () => {
        await open();
        await expect(page.getByTestId('audit-empty')).toBeVisible();
        await expect(refresh).toBeEnabled();
        expect(await isWholeOnTop()).toBe(false);

        await page.keyboard.press('Tab');
        await expect(skip).toBeFocused();
        expect(await isWholeOnTop()).toBe(true);

        await page.keyboard.press('Enter');
        await expect(content).toBeFocused();
        // The window would cut a frame drawn around it.
        await expect(content).toHaveCSS('outline', 'rgb(245, 158, 12) solid 3px');
        await expect(content).toHaveCSS('outline-offset', '-3px');
        await expect(page).toHaveURL(ADDRESS);
        expect(await isWholeOnTop()).toBe(false);

        await page.keyboard.press('Tab');
        await expect(refresh).toBeFocused();
      });
    }
  });
}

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
  const NO_ENTRIES = apiOk({ items: [], nextCursor: null });
  const EXPIRED = 'Сесія спливла. Увійдіть ще раз, щоб повернутися на ту саму сторінку.';
  const UNDONE =
    'Сесія спливла, і останню дію не виконано. Увійдіть ще раз, щоб повернутися на ту саму сторінку й повторити дію.';
  const NO_CONNECTION = 'Немає зв’язку із сервером. Перевірте з’єднання.';
  const SERVER_FAILED = 'Помилка на сервері. Спробуйте пізніше.';
  /** Ways a renewal gets no say from Cognito, and what the panel says of each. */
  const OUTAGES = [
    { outage: 'offline', answer: 'offline', message: NO_CONNECTION },
    {
      outage: 'a 500 of Cognito',
      answer: { status: 500, body: { __type: 'InternalErrorException' } },
      message: SERVER_FAILED,
    },
    {
      outage: 'too many requests',
      answer: { status: 400, body: { __type: 'TooManyRequestsException' } },
      message: SERVER_FAILED,
    },
  ] as const;

  const salon = (overrides: Record<string, unknown> = {}): MockResponse =>
    apiOk({
      salonId: 's1',
      name: 'Beauty Lab',
      ownerName: 'Ana Rusu',
      description: 'Hair and nails',
      addressStreet: 'Strada Pușkin',
      addressHouseNumber: '22',
      addressCityCode: '0100000',
      addressCity: 'Chișinău',
      addressState: 'Chișinău',
      addressZipCode: 'MD-2012',
      addressCountry: 'MD',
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
      updatedAt: '2026-05-02T11:30:00.000Z',
      ...overrides,
    });
  const BLOCK = 'POST /admin/salons/s1/block';
  const PATCH = 'PATCH /admin/salons/s1/profile';
  const SALON_CARD = {
    'GET /admin/me': ME,
    'GET /admin/salons/s1': salon(),
    'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    [BLOCK]: salon({
      status: 'blocked',
      blockedAt: '2026-09-22T08:00:00.000Z',
      blockedReason: 'Fraud reports',
    }),
  };

  const section = (page: Page, name: string) =>
    page.getByTestId('sidebar').getByRole('link', { name });

  test('a browser without a session returns to the same address after signing in, and names no session', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/audit': NO_ENTRIES });
    // A section that leaves a parameter it does not know alone: this is about the address the
    // shell returns to, not about the section.
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');

    // What «Вийти» in another tab leaves behind.
    await forgetTokens(page);
    await page.goto('/audit-log?city=Chisinau');

    await expect(page).toHaveURL(/\/login\?returnUrl=%2Faudit-log%3Fcity%3DChisinau$/);
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect(page.locator('p-message')).toHaveCount(0);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');

    await signIn(page, ADMIN, page.url());
    await expect(page).toHaveURL(/\/audit-log\?city=Chisinau$/);
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
  });

  test('a click in an open panel that finds no session any more is told why it did nothing', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/audit': NO_ENTRIES });
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('audit-empty')).toBeVisible();

    // In this very tab, so that it hears of it only from the click.
    await forgetTokens(page);
    await page.getByTestId('audit-refresh').click();

    await expect(page).toHaveURL(/\/login\?returnUrl=%2Faudit-log&reason=sessionExpired$/);
    await expect(page.getByTestId('login-info')).toHaveText(EXPIRED);
  });

  /** The tabs of a test all count as shown, so these stand for two windows side by side too. */
  test.describe('that leaves the browser takes its other tabs along', () => {
    const PANEL = {
      ...SALON_CARD,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      ...MARIA_ROUTES,
    };

    /** Signs in on the dashboard of `page` and opens `path` in a second tab. */
    async function openTwoTabs(page: Page, path: string, shows: string): Promise<Page> {
      await signIn(page, ADMIN);
      await expect(page.getByTestId('tile-salons-total')).toBeVisible();
      const otherTab = await page.context().newPage();
      await otherTab.goto(path);
      await expect(otherTab.getByTestId(shows)).toBeVisible();
      return otherTab;
    }

    async function signOut(page: Page): Promise<void> {
      await page.getByTestId('sign-out').click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByTestId('login-email')).toBeVisible();
    }

    for (const { path, shows } of [
      { path: '/clients', shows: 'client-name' },
      { path: '/clients/c1/profile', shows: 'card-title' },
      { path: '/dashboard', shows: 'tile-salons-total' },
    ]) {
      test(`«Вийти» puts the sign-in form in place of ${path}`, async ({ page, mockBackend }) => {
        await mockBackend(ADMIN, PANEL);
        const otherTab = await openTwoTabs(page, path, shows);

        await signOut(page);

        await expect(otherTab).toHaveURL(`/login?returnUrl=${encodeURIComponent(path)}`);
        await expect(otherTab.getByTestId('login-email')).toBeVisible();
        await expect(otherTab.getByTestId(shows)).toHaveCount(0);
        await expect(otherTab.locator('p-message')).toHaveCount(0);
      });
    }

    test('a tab that still waits to hear who is signed in ends on the form too', async ({
      page,
      context,
      mockBackend,
    }) => {
      const check = holdResponse(ME);
      let checkIsSlow = false;
      await mockBackend(ADMIN, {
        ...PANEL,
        'GET /admin/me': () => (checkIsSlow ? check.respond() : ME),
      });
      await signIn(page, ADMIN);
      await expect(page.getByTestId('tile-salons-total')).toBeVisible();
      checkIsSlow = true;
      const otherTab = await context.newPage();
      await otherTab.goto('/clients');
      await check.requested;

      await signOut(page);
      await check.release();

      await expect(otherTab.getByTestId('login-email')).toBeVisible();
      // Without a reason: the shell has looked for itself, no refused request has led here.
      await expect(otherTab).toHaveURL('/login?returnUrl=%2Fclients');
      await expect(otherTab.getByTestId('client-name')).toHaveCount(0);
    });

    test('people’s data is off the screen before the panel’s server answers', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, PANEL);
      const otherTab = await openTwoTabs(page, '/clients', 'client-name');
      const panelShown = await watch(
        otherTab,
        () => document.querySelector('app-shell')?.checkVisibility() ?? false,
      );
      await expect.poll(panelShown).toBe(true);
      const load = await holdNextLoad(otherTab);

      await signOut(page);

      await load.asked;
      await expect.poll(panelShown).toBe(false);
      load.letGo();
      await expect(otherTab.getByTestId('login-email')).toBeVisible();
    });

    test('a renewal under way in another tab does not bring the session back', async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, PANEL);
      let answer!: () => void;
      const answered = new Promise<void>((resolve) => (answer = resolve));
      const renewals = await answerRenewal(context, () => answered.then(() => 'usual' as const));
      const otherTab = await openTwoTabs(page, '/dashboard', 'tile-salons-total');
      const asked = () => mock.bodies['GET /admin/stats/basic'].length;
      const askedBefore = asked();
      await expireToken(page);
      await otherTab.getByTestId('dashboard-refresh').click();
      await expect.poll(() => renewals.length).toBe(1);
      const load = await holdNextLoad(otherTab);

      await signOut(page);
      await load.asked;
      answer();
      // Chromium lets the page work on until the new one comes, so the request that waited for the
      // token leaves. By then the answer has been stored, and taken out again.
      await expect.poll(asked).toBeGreaterThan(askedBefore);
      expect(await storedSession(page)).toEqual({});

      load.letGo();
      await expect(otherTab).toHaveURL('/login?returnUrl=%2Fdashboard');
      await expect(otherTab.getByTestId('login-email')).toBeVisible();
      expect(await storedSession(page)).toEqual({});
    });

    test('nor does the renewal another tab begins with', async ({ page, context, mockBackend }) => {
      await mockBackend(ADMIN, PANEL);
      let answer!: () => void;
      const answered = new Promise<void>((resolve) => (answer = resolve));
      const renewals = await answerRenewal(context, () => answered.then(() => 'usual' as const));
      await signIn(page, ADMIN);
      await expect(page.getByTestId('tile-salons-total')).toBeVisible();
      await expireToken(page);
      const otherTab = await context.newPage();
      await otherTab.goto('/clients');
      await expect.poll(() => renewals.length).toBe(1);

      await signOut(page);
      answer();

      await expect(otherTab.getByTestId('login-email')).toBeVisible();
      expect(await storedSession(page)).toEqual({});
    });

    for (const { title, rotates } of [
      { title: 'a renewed token', rotates: false },
      { title: 'a renewal that brings a new refresh token', rotates: true },
    ]) {
      test(`but ${title} leaves a typed form and an open dialog alone`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend({ ...ADMIN, rotates }, PANEL);
        const otherTab = await openTwoTabs(page, '/salons/s1/profile', 'card-title');
        await otherTab.getByTestId('profile-edit').click();
        await otherTab.getByTestId('edit-name').fill('Beauty Lab 2');
        await otherTab.getByTestId('block-open').click();
        await otherTab.getByTestId('reason-input').fill('Fraud reports');
        await expireToken(page);
        const before = await storedSession(page);
        // What this tab hears of the other one.
        const heard: string[] = [];
        await otherTab.exposeFunction('hear', (name: string) => void heard.push(name));
        await otherTab.evaluate(
          `addEventListener('storage', ({ key }) => hear(key.split('.').pop()))`,
        );

        await page.getByTestId('dashboard-refresh').click();

        // From the first key of a renewal that tells of it to the last one it writes.
        await expect.poll(() => heard.join()).toMatch(/accessToken.*clockDrift/);
        const after = await storedSession(page);
        const refreshToken = Object.keys(before).find((key) => key.endsWith('.refreshToken'))!;
        expect(after[refreshToken] !== before[refreshToken]).toBe(rotates);
        await expect(otherTab.getByTestId('reason-input')).toHaveValue('Fraud reports');
        await expect(otherTab.getByTestId('edit-name')).toHaveValue('Beauty Lab 2');
        await expect(otherTab).toHaveURL(/\/salons\/s1\/profile$/);
      });
    }

    test.describe('and another administrator who signs in', () => {
      const NEXT_ADMIN = { email: 'next@bookme.md', sub: 'next-admin-sub' };

      /** `account` is the one the mock answers for: from here on it is the next administrator. */
      async function signInNext(page: Page, account: typeof ADMIN): Promise<void> {
        Object.assign(account, NEXT_ADMIN);
        await submitPassword(page, account.email);
        await submitTotp(page, VALID_TOTP);
        await expect(page.getByTestId('admin-email')).toHaveText(NEXT_ADMIN.email);
        await expect(page.getByTestId('tile-salons-total')).toBeVisible();
      }

      test('finds the page of the other tab open once it is shown, and stays signed in', async ({
        page,
        mockBackend,
      }) => {
        const account = { ...ADMIN };
        await mockBackend(account, {
          ...PANEL,
          'GET /admin/me': () => apiOk({ adminId: 'any', email: account.email }),
        });
        const otherTab = await openTwoTabs(page, '/clients/c1/profile', 'card-title');
        await signOut(page);
        await expect(otherTab.getByTestId('login-email')).toBeVisible();
        await signInNext(page, account);
        const session = await storedSession(page);
        await showAgain(otherTab, 'visibilitychange');

        await expect(otherTab).toHaveURL(/\/clients\/c1\/profile$/);
        await expect(otherTab.getByTestId('admin-email')).toHaveText(NEXT_ADMIN.email);
        const refreshed = page.waitForResponse('**/admin/stats/basic**');
        await page.getByTestId('dashboard-refresh').click();
        await refreshed;
        await expect(page).toHaveURL(/\/dashboard$/);
        expect(await storedSession(page)).toEqual(session);
      });

      test('sees a tab that slept through it all open anew, and not ask for anything before', async ({
        page,
        context,
        mockBackend,
      }) => {
        const account = { ...ADMIN };
        await mockBackend(account, {
          ...PANEL,
          'GET /admin/me': () => apiOk({ adminId: 'any', email: account.email }),
        });
        await signIn(page, ADMIN);
        await expect(page.getByTestId('tile-salons-total')).toBeVisible();
        const otherTab = await context.newPage();
        await otherTab.addInitScript(() =>
          addEventListener('storage', (event) => event.stopImmediatePropagation()),
        );
        await otherTab.goto('/clients/c1/profile');
        await expect(otherTab.getByTestId('admin-email')).toHaveText(ADMIN.email);
        await expect(otherTab.getByTestId('card-title')).toHaveText('Maria Rusu');
        const asked: string[] = [];
        otherTab.on('request', (request) => {
          const { pathname } = new URL(request.url());
          if (pathname.startsWith('/admin/')) asked.push(pathname);
        });

        await signOut(page);
        await signInNext(page, account);
        await expect(otherTab.getByTestId('admin-email')).toHaveText(ADMIN.email);
        await showAgain(otherTab, 'visibilitychange');

        await expect(otherTab.getByTestId('admin-email')).toHaveText(NEXT_ADMIN.email);
        // All that the tab has asked since: the guard of the page opened anew, then the card.
        await expect.poll(() => asked).toEqual(['/admin/me', '/admin/clients/c1']);
      });
    });
  });

  for (const { way, open, returnsTo } of [
    { way: 'a reload', open: (page: Page) => page.reload(), returnsTo: '/audit-log?type=salon' },
    { way: 'a bookmark', open: (page: Page) => page.goto('/clients'), returnsTo: '/clients' },
    { way: 'the bare address', open: (page: Page) => page.goto('/'), returnsTo: '/dashboard' },
    {
      way: 'a click inside the panel',
      open: (page: Page) => section(page, 'Клієнти').click(),
      returnsTo: '/clients',
    },
  ]) {
    test(`a session Cognito refuses to renew ends at once and is named after ${way}`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/audit': NO_ENTRIES,
        'GET /admin/clients': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': NO_DETAILED_STATS,
      });
      let refused = true;
      const renewals = await answerRenewal(context, () => (refused ? RENEWAL_REFUSED : 'usual'));
      await signIn(page, ADMIN, '/audit-log?type=salon');
      await expect(page.getByTestId('audit-empty')).toBeVisible();
      const answered = mock.authorizations.length;
      await expireToken(page);

      await open(page);

      await expect(page.getByTestId('login-info')).toHaveText(EXPIRED);
      const { pathname, searchParams } = new URL(page.url());
      expect(pathname).toBe('/login');
      expect(Object.fromEntries(searchParams)).toEqual({
        returnUrl: returnsTo,
        reason: 'sessionExpired',
      });
      expect(await storedSession(page)).toEqual({});
      expect(renewals, 'Cognito is asked once').toHaveLength(1);
      expect(mock.authorizations, 'and admin-api not at all').toHaveLength(answered);

      refused = false;
      await signIn(page, ADMIN, page.url());
      await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
      await expect.poll(() => new URL(page.url()).pathname).toBe(returnsTo.split('?')[0]);
    });
  }

  for (const { action, key, press } of [
    {
      action: '«Заблокувати»',
      key: BLOCK,
      press: async (page: Page) => {
        await page.getByTestId('block-open').click();
        await page.getByTestId('reason-input').fill('Fraud reports');
        await expireToken(page);
        await page.getByTestId('reason-confirm').click();
      },
    },
    {
      action: '«Зберегти»',
      key: PATCH,
      press: async (page: Page) => {
        await page.getByTestId('profile-edit').click();
        await page.getByTestId('edit-name').fill('Beauty Lab 2');
        await expireToken(page);
        await page.getByTestId('edit-save').click();
      },
    },
  ]) {
    test(`a session that ends on ${action} says that it was not done, and only that once`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, SALON_CARD);
      let refused = false;
      await answerRenewal(context, () => (refused ? RENEWAL_REFUSED : 'usual'));
      await signIn(page, ADMIN, '/salons/s1/profile');

      refused = true;
      await press(page);

      await expect(page.getByTestId('login-info')).toHaveText(UNDONE);
      await expect(page.locator('p-message')).toHaveCount(1);
      await expect(page.locator('.p-toast-message')).toHaveCount(0);
      const { pathname, searchParams } = new URL(page.url());
      expect(pathname).toBe('/login');
      expect(Object.fromEntries(searchParams)).toEqual({
        returnUrl: '/salons/s1/profile',
        reason: 'sessionExpiredUndone',
      });
      expect(await storedSession(page)).toEqual({});

      refused = false;
      await signIn(page, ADMIN, page.url());
      await expect(page).toHaveURL(/\/salons\/s1\/profile$/);
      await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
      await expect(page.getByTestId('card-status')).toHaveText('Активний');
      expect(mock.bodies[key], 'nothing was sent').toBeUndefined();

      // The next session ends on a read: a tab that opens.
      await expireToken(page);
      refused = true;
      await page.getByTestId('card-tab').filter({ hasText: 'Години роботи' }).click();
      await expect(page.getByTestId('login-info')).toHaveText(EXPIRED);
      await expect(page).toHaveURL(
        /\/login\?returnUrl=%2Fsalons%2Fs1%2Fhours&reason=sessionExpired$/,
      );
    });
  }

  for (const first of ['read', 'action'] as const) {
    test(`an action and a read refused together say it too: the ${first} first`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const unauthorized = apiError(401, 'UNAUTHORIZED');
      // The dialog asks how many Записи are ahead, and is confirmed before it hears.
      const read = holdResponse(unauthorized);
      const action = holdResponse(unauthorized);
      await mockBackend(ADMIN, {
        ...SALON_CARD,
        'GET /admin/salons/s1/appointments/upcoming-count': read.respond,
        [BLOCK]: action.respond,
      });
      const renewal = holdResponse(RENEWAL_REFUSED);
      const renewals = await answerRenewal(context, renewal.respond);
      await signIn(page, ADMIN, '/salons/s1/profile');
      await page.getByTestId('block-open').click();
      await read.requested;
      await page.getByTestId('reason-input').fill('Fraud reports');
      await page.getByTestId('reason-confirm').click();
      await action.requested;

      const [one, other] = first === 'read' ? [read, action] : [action, read];
      await one.release();
      await renewal.requested;
      await other.release();
      await renewal.release();

      await expect(page.getByTestId('login-info')).toHaveText(UNDONE);
      await expect(page.locator('p-message')).toHaveCount(1);
      await expect(page.locator('.p-toast-message')).toHaveCount(0);
      await expect(page).toHaveURL(
        /\/login\?returnUrl=%2Fsalons%2Fs1%2Fprofile&reason=sessionExpiredUndone$/,
      );
      expect(renewals, 'Cognito is asked once').toHaveLength(1);
    });
  }

  test.describe('an action refused after its page was left', () => {
    const PUT_HOURS = 'PUT /admin/salons/s1/hours';
    const days = [{ dayOfWeek: 1, isOpen: true, slots: [{ start: '09:00', end: '18:00' }] }];
    const undoneUrl = /\/login\?returnUrl=%2Faudit-log&reason=sessionExpiredUndone$/;

    /** «Зберегти» over the hours of a Салон outlives its tab; the page opened next is refused. */
    const leaveAfterSaving = async (page: Page, save: HeldResponse) => {
      await signIn(page, ADMIN, '/salons/s1/hours');
      await page.getByTestId('hours-edit').click();
      await page.getByTestId('hours-edit-day').first().getByTestId('hours-end').fill('17:00');
      await page.getByTestId('hours-save').click();
      await save.requested;
      await section(page, 'Журнал дій').click();
      await expect(page.getByTestId('login-info')).toHaveText(EXPIRED);
    };

    test('is told in place of the first message', async ({ page, context, mockBackend }) => {
      const save = holdResponse(apiError(401, 'UNAUTHORIZED'));
      await mockBackend(ADMIN, {
        ...SALON_CARD,
        'GET /admin/salons/s1/hours': apiOk({ days }),
        [PUT_HOURS]: save.respond,
        'GET /admin/audit': apiError(401, 'UNAUTHORIZED'),
      });
      await answerRenewal(context, () => RENEWAL_REFUSED);
      await leaveAfterSaving(page, save);
      await page.getByTestId('login-email').fill(ADMIN.email);

      await save.release();

      await expect(page.getByTestId('login-info')).toHaveText(UNDONE);
      await expect(page.locator('p-message')).toHaveCount(1);
      await expect(page.getByTestId('login-email')).toHaveValue(ADMIN.email);
      await expect(page).toHaveURL(undoneUrl);
    });

    test('leaves a sign-in under way alone', async ({ page, context, mockBackend }) => {
      const save = holdResponse(apiError(401, 'UNAUTHORIZED'));
      let over = true;
      await mockBackend(ADMIN, {
        ...SALON_CARD,
        'GET /admin/salons/s1/hours': apiOk({ days }),
        [PUT_HOURS]: save.respond,
        'GET /admin/audit': () => (over ? apiError(401, 'UNAUTHORIZED') : NO_ENTRIES),
      });
      await answerRenewal(context, () => RENEWAL_REFUSED);
      await leaveAfterSaving(page, save);
      await submitPassword(page, ADMIN.email);
      await expect(page.getByTestId('login-totp')).toBeVisible();

      await save.release();

      await expect(page).toHaveURL(undoneUrl);
      await expect(page.getByTestId('login-totp')).toBeVisible();
      await expect(page.locator('p-message')).toHaveCount(0);
      over = false;
      await submitTotp(page, VALID_TOTP);
      await expect(page.getByTestId('audit-empty')).toBeVisible();
      await expect(page).toHaveURL(/\/audit-log$/);
    });
  });

  for (const { outage, answer, message } of OUTAGES) {
    test(`an edit form outlives a token that cannot be renewed: ${outage}`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...SALON_CARD,
        [PATCH]: salon({ name: 'Beauty Lab 2' }),
      });
      const revoked = await answerRevokeToken(context, () => 'usual');
      let down = false;
      const renewals = await answerRenewal(context, () => (down ? answer : 'usual'));
      await signIn(page, ADMIN, '/salons/s1/profile');
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-name').fill('Beauty Lab 2');
      await expireToken(page);
      const session = await storedSession(page);

      down = true;
      await page.getByTestId('edit-save').click();
      await expect(page.getByTestId('toast')).toContainText(message);
      await expect(page.getByTestId('edit-name')).toHaveValue('Beauty Lab 2');
      expect(renewals, 'Amplify’s own tries, and no more').toHaveLength(3);
      expect(mock.bodies[PATCH]).toBeUndefined();
      expect(await storedSession(page)).toEqual(session);
      expect(revoked).toEqual([]);

      down = false;
      await page.getByTestId('edit-save').click();
      await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab 2');
      expect(mock.bodies[PATCH]).toHaveLength(1);
      expect(renewals).toHaveLength(4);
    });

    test(`so does a dialog, and another tab with the same session: ${outage}`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...SALON_CARD,
        'GET /admin/stats/basic': EMPTY_STATS,
        'GET /admin/stats/detailed': NO_DETAILED_STATS,
      });
      const revoked = await answerRevokeToken(context, () => 'usual');
      let down = false;
      await answerRenewal(context, () => (down ? answer : 'usual'));
      await signIn(page, ADMIN, '/salons/s1/profile');
      await expect(page.getByTestId('card-title')).toHaveText('Beauty Lab');
      const otherTab = await context.newPage();
      await otherTab.goto('/dashboard');
      await expect(otherTab.getByTestId('tile-salons-total')).toBeVisible();
      await page.getByTestId('block-open').click();
      await page.getByTestId('reason-input').fill('Fraud reports');
      await expireToken(page);
      const session = await storedSession(page);

      down = true;
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('toast')).toContainText(message);
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await expect(page.getByTestId('reason-input')).toHaveValue('Fraud reports');
      await otherTab.getByTestId('dashboard-refresh').click();
      await expect(otherTab.getByTestId('toast')).toContainText(message);
      await expect(otherTab).toHaveURL(/\/dashboard$/);
      expect(mock.bodies[BLOCK]).toBeUndefined();
      expect(await storedSession(page)).toEqual(session);

      down = false;
      const refreshed = otherTab.waitForResponse('**/admin/stats/basic**');
      await otherTab.getByTestId('dashboard-refresh').click();
      await refreshed;
      await expect(otherTab.getByTestId('tile-salons-total')).toBeVisible();

      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
      expect(mock.bodies[BLOCK]).toEqual([{ reason: 'Fraud reports' }]);
      expect(revoked).toEqual([]);
    });

    test(`a reload that cannot renew the token opens the frame and says so: ${outage}`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/audit': NO_ENTRIES,
      });
      const revoked = await answerRevokeToken(context, () => 'usual');
      let down = false;
      await answerRenewal(context, () => (down ? answer : 'usual'));
      await signIn(page, ADMIN, '/audit-log');
      await expect(page.getByTestId('audit-empty')).toBeVisible();
      await expireToken(page);
      const session = await storedSession(page);
      const answered = mock.authorizations.length;

      down = true;
      await page.reload();
      await expect(page.getByTestId('toast')).toContainText(message);
      await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
      await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
      await expect(page).toHaveURL(/\/audit-log$/);
      expect(await storedSession(page)).toEqual(session);
      expect(mock.authorizations).toHaveLength(answered);

      down = false;
      await page.reload();
      await expect(page.getByTestId('audit-empty')).toBeVisible();
      await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
      expect(revoked).toEqual([]);
    });
  }

  for (const { title, renewal, stays } of [
    { title: 'cannot be asked, and nothing is lost', renewal: 'offline', stays: true },
    { title: 'refuses, and the session is over', renewal: RENEWAL_REFUSED, stays: false },
  ] as const) {
    test(`after a 401 Cognito ${title}`, async ({ page, context, mockBackend }) => {
      const mock = await mockBackend(ADMIN, {
        ...SALON_CARD,
        [BLOCK]: apiError(401, 'UNAUTHORIZED'),
      });
      const renewals = await answerRenewal(context, () => renewal);
      await signIn(page, ADMIN, '/salons/s1/profile');
      await page.getByTestId('block-open').click();
      await page.getByTestId('reason-input').fill('Fraud reports');
      const session = await storedSession(page);
      await page.getByTestId('reason-confirm').click();

      if (stays) {
        await expect(page.getByTestId('toast')).toContainText(NO_CONNECTION);
        await expect(page.getByTestId('reason-input')).toHaveValue('Fraud reports');
        await expect(page).toHaveURL(/\/salons\/s1\/profile$/);
        expect(await storedSession(page)).toEqual(session);
        expect(renewals).toHaveLength(3);
      } else {
        await expect(page).toHaveURL(
          /\/login\?returnUrl=%2Fsalons%2Fs1%2Fprofile&reason=sessionExpiredUndone$/,
        );
        await expect(page.getByTestId('login-info')).toHaveText(UNDONE);
        expect(await storedSession(page)).toEqual({});
        expect(renewals).toHaveLength(1);
      }
      expect(mock.bodies[BLOCK], 'the request has left once').toHaveLength(1);
    });
  }

  for (const { title, renewal } of [
    { title: 'cannot be asked', renewal: 'offline' },
    { title: 'refuses', renewal: RENEWAL_REFUSED },
  ] as const) {
    test(`a kept session of a Клієнт gets the plain sign-in form when Cognito ${title}`, async ({
      page,
      context,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/audit': NO_ENTRIES,
      });
      const renewals = await answerRenewal(context, () => renewal);
      await signIn(page, ADMIN, '/audit-log');
      await expect(page.getByTestId('audit-empty')).toBeVisible();
      const answered = mock.authorizations.length;
      await changeStoredRole(page, 'client');
      await expireToken(page);

      await page.reload();

      await expect(page.getByTestId('login-email')).toBeVisible();
      await expect(page).toHaveURL(/\/login\?returnUrl=%2Faudit-log$/);
      await expect(page.locator('p-message')).toHaveCount(0);
      expect(renewals.length).toBeGreaterThan(0);
      expect(mock.authorizations).toHaveLength(answered);
    });
  }
});
