import type { Locator, Page, TestInfo } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { apiError, apiOk, installApiMock } from './fixtures/api-mock';
import { installCognitoMock } from './fixtures/cognito-mock';
import {
  ADMIN,
  EMPTY_STATS,
  expect,
  signIn,
  submitPassword,
  submitTotp,
  test,
} from './fixtures/app.fixture';
import { detailedStatsResult } from './fixtures/detailed-stats';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
test.use({ timezoneId: 'Europe/Chisinau' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-23T09:00:00Z'));
});

test.describe('initial document', () => {
  test.use({ javaScriptEnabled: false });
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the canvas is dark before Angular loads with a ${colorScheme} system preference`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/salons/s1/profile');
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
      await expect(page.locator('body')).toHaveCSS('color', 'rgb(245, 242, 235)');
    });
  }
});

test('native 200% browser zoom keeps sign-in, navigation and statistics usable', async ({
  playwright,
  baseURL,
}, info) => {
  // Chromium's tab zoom reflows and magnifies the page; CDP pinch zoom does not.
  // The extension and browser profile exist only in this test's output directory.
  const extension = info.outputPath('zoom-extension');
  await mkdir(extension, { recursive: true });
  await writeFile(
    `${extension}/manifest.json`,
    JSON.stringify({
      name: 'Local zoom verification',
      version: '1.0',
      manifest_version: 3,
      background: { service_worker: 'background.js' },
      permissions: ['tabs'],
    }),
  );
  await writeFile(
    `${extension}/background.js`,
    'chrome.runtime.onInstalled.addListener(() => {});',
  );
  const context = await playwright.chromium.launchPersistentContext(
    info.outputPath('zoom-profile'),
    {
      channel: 'chromium',
      headless: true,
      viewport: null,
      deviceScaleFactor: undefined,
      baseURL,
      timezoneId: 'Europe/Chisinau',
      reducedMotion: 'reduce',
      colorScheme: 'light',
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    },
  );
  try {
    await installCognitoMock(context, ADMIN);
    const api = await installApiMock(context, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': apiOk({ run: null, result: detailedStatsResult() }),
    });
    const page = context.pages()[0];
    const session = await context.newCDPSession(page);
    // A 1440 × 1000 page area, sized as such: `--window-size` sizes the whole window, frame
    // included, and Chromium draws a frame around a headless window too.
    const { windowId } = await session.send('Browser.getWindowForTarget');
    await session.send('Browser.setContentsSize', { windowId, width: 1440, height: 1000 });
    await page.clock.setFixedTime(new Date('2026-09-23T09:00:00Z'));
    await page.goto('/');
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const zoom = await worker.evaluate(`(async () => {
      const [tab] = await chrome.tabs.query({ active: true });
      await chrome.tabs.setZoom(tab.id, 2);
      return chrome.tabs.getZoom(tab.id);
    })()`);
    expect(zoom).toBe(2);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(720);
    await expect(page.getByTestId('login-email')).toBeVisible();
    await fitsViewport(page);
    await submitPassword(page, ADMIN.email);
    await submitTotp(page, '123456');
    await expect(page.getByTestId('detailed-stats-result')).toBeVisible();
    await fitsViewport(page);
    await page.getByTestId('chart-appointments-table-toggle').click();
    await expect(page.getByTestId('chart-appointments-table')).toBeVisible();
    await fitsViewport(page);
    await page.getByRole('button', { name: 'Навігація', exact: true }).click();
    await expect(page.getByTestId('sidebar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Навігація', exact: true })).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    // Capture the browser viewport directly: Playwright's CSS-pixel clip would crop it at tab zoom.
    const screenshot = await session.send('Page.captureScreenshot', {
      captureBeyondViewport: false,
    });
    await writeFile(info.outputPath('native-zoom-200.png'), Buffer.from(screenshot.data, 'base64'));
    expect(api.unmatched).toEqual([]);
  } finally {
    await context.close();
  }
});

const samples = [
  { width: 1440, height: 1000, language: 'uk' },
  { width: 1024, height: 900, language: 'ro' },
  { width: 768, height: 1000, language: 'ru' },
  { width: 390, height: 844, language: 'ro' },
  // A 1440 × 1000 desktop at 200% zoom has a 720 × 500 CSS-pixel layout viewport.
  { width: 720, height: 500, language: 'uk' },
];

async function capture(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: info.outputPath(`${name}.png`),
    fullPage: true,
    animations: 'disabled',
    style:
      '.admin-shell { height: auto; min-height: 100dvh; grid-template-rows: auto auto; } .shell-workspace { overflow: visible; }',
  });
}

async function fitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const main = page.locator('main');
  expect(await main.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
}

test('password, TOTP and refusal retain the brand and visible input states', async ({
  page,
  mockBackend,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(ADMIN, {});
  await page.goto('/login');
  // In the form: the loading sign shows the same name before it.
  const form = page.getByRole('main');
  await expect(form.getByText('BookMe Admin', { exact: true })).toBeVisible();
  await expect(form.locator('.bookme-brand')).toHaveCSS(
    'font-family',
    '"Instrument Serif", Georgia, serif',
  );
  await page.getByTestId('login-email').fill('wrong');
  await page.getByTestId('login-password').locator('input').focus();
  await expect(page.getByTestId('login-email')).toHaveAttribute('aria-invalid', 'true');
  await capture(page, info, 'login-password-invalid-390');
  await fitsViewport(page);
  await submitPassword(page, ADMIN.email);
  await expect(page.getByTestId('login-totp')).toBeVisible();
  await expect(page.getByTestId('login-totp').locator('input').first()).toHaveAccessibleName(/.+/);
  await capture(page, info, 'login-totp-390');
  await submitTotp(page, '000000');
  await expect(page.getByTestId('login-error')).toBeVisible();
  const boxes = page.getByTestId('login-totp').locator('[aria-hidden="true"] > *');
  await expect(boxes).toHaveCount(6);
  for (const box of await boxes.all()) {
    await expect(box).toHaveCSS('border', '1px solid rgb(252, 165, 165)');
  }
  await capture(page, info, 'login-error-390');
  await fitsViewport(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await capture(page, info, 'login-password-1440');
});

/**
 * How far the digit in each box of the code is from the middle of the box, in pixels. Read off a
 * screenshot, because the text of a field has no rectangle of its own; a box without a digit is NaN.
 */
async function digitsOffCentre(code: Locator): Promise<number[]> {
  const png = (await code.screenshot()).toString('base64');
  return code.evaluate(async (row, data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);

    const { left } = row.getBoundingClientRect();
    return Array.from(row.querySelectorAll('[aria-hidden="true"] > *'), (element) => {
      const box = element.getBoundingClientRect();
      const lit: number[] = [];
      // Well inside the border, which is as light as a digit.
      const inset = 6;
      for (let x = Math.ceil(box.left - left) + inset; x < box.right - left - inset; x++) {
        const column = context.getImageData(x, inset, 1, canvas.height - 2 * inset).data;
        if (column.some((value, index) => index % 4 === 0 && value > 128)) lit.push(x);
      }
      return (lit[0] + lit[lit.length - 1] + 1) / 2 - (box.left - left + box.width / 2);
    });
  }, png);
}

for (const language of ['uk', 'ru', 'ro']) {
  test(`the sign-in code sits in its six boxes in ${language}`, async ({
    page,
    mockBackend,
  }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(
      (code) => localStorage.setItem('bookme.admin.language', code),
      language,
    );
    await mockBackend(ADMIN, {});
    await page.goto('/login');
    await submitPassword(page, ADMIN.email);
    const code = page.getByTestId('login-totp');
    // «1» is the narrow digit of a font whose digits differ in width.
    await code.locator('input').fill('181118');

    for (const { box, ...size } of [
      { width: 1440, height: 1000, box: 44 },
      { width: 390, height: 844, box: 42.9 },
    ]) {
      await page.setViewportSize(size);
      await page.evaluate(() => document.fonts.ready);
      // Six boxes of one width with 8px between them.
      expect((await code.boundingBox())!.width).toBeCloseTo(6 * box + 5 * 8, 0);
      const offCentre = await digitsOffCentre(code);
      expect(offCentre).toHaveLength(6);
      for (const distance of offCentre) expect(Math.abs(distance)).toBeLessThan(3);
      await expect(code).toHaveCSS('outline', 'rgb(245, 158, 12) solid 3px');
      await fitsViewport(page);
      await capture(page, info, `login-totp-${language}-${size.width}`);
    }
  });
}

/** One 3px accent frame: around the whole control, not around its text part as well. */
async function hasOneFocusFrame(select: Locator) {
  await expect(select.getByRole('combobox')).toBeFocused();
  await expect(select).toHaveCSS('outline', 'rgb(245, 158, 12) solid 3px');
  await expect(select.getByRole('combobox')).toHaveCSS('outline-style', 'none');
}

test('a select reached by keyboard shows one focus frame around the whole control', async ({
  page,
  mockBackend,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/masters': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
  });
  await page.goto('/independent-masters?status=active');
  await expect(page.getByTestId('login-email')).toBeVisible();
  await page.keyboard.press('Tab');
  await hasOneFocusFrame(page.getByTestId('language-switcher'));

  await submitPassword(page, ADMIN.email);
  await submitTotp(page, '123456');
  // A chosen «Стан» also has the clear «×», which the second frame used to cut through.
  const state = page.getByTestId('masters-status-filter');
  await expect(state.getByRole('combobox')).toHaveText('Активний');
  await page.getByTestId('masters-search').focus();
  await page.keyboard.press('Tab');
  await hasOneFocusFrame(state);
});

test('a column heading reached by keyboard draws its focus frame inside itself', async ({
  page,
  mockBackend,
}) => {
  const list = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] });
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/salons': list,
    'GET /admin/masters': list,
    'GET /admin/clients': list,
  });
  await signIn(page, ADMIN, '/salons');
  for (const [path, count] of [
    ['/salons', 7],
    ['/independent-masters', 7],
    ['/clients', 5],
  ] as const) {
    if (path !== '/salons') await page.goto(path);
    const headings = page.getByRole('columnheader');
    await expect(headings).toHaveCount(count);
    await page.keyboard.press('Tab');
    await headings.first().focus();
    for (let index = 0; index < count; index += 1) {
      const heading = headings.nth(index);
      await expect(heading).toBeFocused();
      await expect(heading).toHaveCSS('outline', 'rgb(245, 158, 12) solid 3px');
      // The frame of the table cuts what is drawn around a heading.
      await expect(heading).toHaveCSS('outline-offset', '-3px');
      await page.keyboard.press('Tab');
    }
  }
});

for (const sample of samples) {
  test(`dashboard layout at ${sample.width}px in ${sample.language}`, async ({
    page,
    mockBackend,
  }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    await page.setViewportSize(sample);
    await page.addInitScript(
      (language) => localStorage.setItem('bookme.admin.language', language),
      sample.language,
    );
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': apiOk({ run: null, result: detailedStatsResult() }),
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await page.goto('/');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', sample.language);
    await fitsViewport(page);
    if ([1440, 768, 390].includes(sample.width)) {
      await capture(page, info, `login-${sample.language}-${sample.width}`);
    }
    await submitPassword(page, ADMIN.email);
    await expect(page.getByTestId('login-totp')).toBeVisible();
    await fitsViewport(page);
    await submitTotp(page, '123456');
    await expect(page.getByTestId('detailed-stats-result')).toBeVisible();
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
    await expect(page.getByTestId('detailed-stats-run').locator('button')).toHaveCSS(
      'background-color',
      'rgb(245, 158, 12)',
    );
    await expect(page.getByTestId('detailed-stats-run').locator('button')).toHaveCSS(
      'color',
      'rgb(24, 26, 29)',
    );
    await fitsViewport(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
    await capture(page, info, `dashboard-${sample.language}-${sample.width}`);
    if (sample.width === 1440) {
      await page.screenshot({
        path: info.outputPath('shell-overview.png'),
        animations: 'disabled',
      });
      await page.getByTestId('chart-appointments').locator('svg').focus();
      await page.keyboard.press('End');
      await expect(page.getByTestId('chart-appointments-tooltip')).toBeVisible();
      await page
        .getByTestId('detailed-stats-appointments')
        .screenshot({ path: info.outputPath('chart-tooltip.png'), animations: 'disabled' });
      await page.getByTestId('chart-appointments-table-toggle').click();
      await expect(page.getByTestId('chart-appointments-table')).toBeVisible();
      await page
        .getByTestId('detailed-stats-appointments')
        .screenshot({ path: info.outputPath('chart-table.png'), animations: 'disabled' });
    }
    if (sample.width < 1024) {
      await page.getByRole('button', { name: /Навігація|Навигация|Navigare/, exact: true }).click();
      await expect(page.getByTestId('sidebar')).toBeVisible();
      await fitsViewport(page);
      await page.screenshot({
        path: info.outputPath(`navigation-${sample.width}.png`),
        animations: 'disabled',
      });
    }
    // The audit log and its body-mounted controls keep the same theme after navigation.
    await page.getByTestId('sidebar').locator('a[href="/audit-log"]').click();
    await expect(page).toHaveURL(/\/audit-log$/);
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');
    await page.getByTestId('language-switcher').click();
    await expect(page.getByRole('listbox')).toHaveCSS('color', 'rgb(245, 242, 235)');
    await page.keyboard.press('Escape');
    await fitsViewport(page);
  });
}

test('failed computation preserves the previous result and the empty basic state is readable', async ({
  page,
  mockBackend,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockBackend(ADMIN, {
    'GET /admin/me': ME,
    'GET /admin/stats/basic': apiError(500, 'INTERNAL_SERVER_ERROR'),
    'GET /admin/stats/detailed': apiOk({
      run: { runId: 'failed', status: 'failed', errorCode: 'TIMED_OUT', scannedItems: 0 },
      result: detailedStatsResult(),
    }),
  });
  await signIn(page, ADMIN);
  await expect(page.getByTestId('detailed-stats-failed')).toBeVisible();
  await expect(page.getByTestId('dashboard-empty')).toBeVisible();
  await capture(page, info, 'dashboard-failure');
});
