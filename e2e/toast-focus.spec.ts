import type { Page } from '@playwright/test';
import { apiError, apiOk } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';

const toast = (page: Page) => page.locator('.p-toast-message');
const checkbox = (page: Page) => page.getByTestId('ukrainian-phones').locator('input');

/**
 * A toast tells something and takes nothing: the keyboard stays where it was. Safari's engine used
 * to give the focus to the «×» of the first toast after a load, out of an open dialog too. The suite
 * runs in Chromium, which did not: how to run this file in WebKit is in README.md, «Conventions».
 */
test.beforeEach(async ({ page, mockBackend }) => {
  await mockBackend(ADMIN, {
    'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
    'GET /admin/settings': apiOk({ ukrainianPhonesEnabled: true, updatedAt: null }),
    'PUT /admin/settings/ukrainian-phones': apiError(500, 'INTERNAL_SERVER_ERROR'),
  });
  // Every element that is given `autofocus`, also if it is taken from it again.
  await page.addInitScript(() => {
    const given: Element[] = [];
    Object.assign(window, { given });
    const { setAttribute } = Element.prototype;
    Element.prototype.setAttribute = function (name, value) {
      if (name === 'autofocus') given.push(this);
      setAttribute.call(this, name, value);
    };
  });
  await signIn(page, ADMIN, '/settings');
  // With the keyboard: Safari does not focus a checkbox that is clicked, so none would get it back.
  await checkbox(page).press('Space');
  await page.getByTestId('reason-input').fill('Too expensive');
  await page.getByTestId('reason-confirm').click();
  await expect(toast(page)).toBeVisible();
});

test('an error toast leaves the keyboard in the open dialog, and Escape closes the dialog', async ({
  page,
}) => {
  await expect(page.getByTestId('reason-confirm')).toBeEnabled();
  await expect(page.getByTestId('reason-input')).toBeFocused();
  await page.keyboard.press('Escape');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(checkbox(page)).toBeFocused();
  await expect(toast(page)).toBeVisible();
});

// What WebKit goes by, so that Chromium too tells when a toast is about to take the focus there.
test('nothing in a toast comes into the page with `autofocus`', async ({ page }) => {
  const inToast = await page.evaluate(() =>
    (window as unknown as { given: Element[] }).given
      .filter((element) => element.closest('.p-toast'))
      .map((element) => element.className),
  );
  expect(inToast).toEqual([]);
});

for (const [how, close] of [
  ['a click', (page: Page) => toast(page).getByRole('button', { name: 'Закрити' }).click()],
  ['Enter', (page: Page) => toast(page).getByRole('button', { name: 'Закрити' }).press('Enter')],
] as const) {
  test(`${how} on its «×» closes a toast, and the dialog under it stays`, async ({ page }) => {
    await close(page);

    await expect(toast(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}
