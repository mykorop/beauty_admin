import type { Locator, Page } from '@playwright/test';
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

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

/** The one field drawn over the six boxes of the code. */
function codeField(page: Page): Locator {
  return page.getByTestId('login-totp').locator('input');
}

/** The codes the page sends to Cognito from here on, in order. */
function sentCodes(page: Page): string[] {
  const codes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().includes('cognito-idp')) return;
    const code = request.postDataJSON()?.ChallengeResponses?.SOFTWARE_TOKEN_MFA_CODE;
    if (code !== undefined) codes.push(code);
  });
  return codes;
}

/** Pastes `text` into the field. A made-up event pastes nothing by itself: the panel has to. */
async function paste(field: Locator, text: string): Promise<void> {
  const takenOver = await field.evaluate((input, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', data);
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    return !input.dispatchEvent(event);
  }, text);
  expect(takenOver, 'the panel takes the paste over from the browser').toBe(true);
}

test.describe('sign-in', () => {
  test('password, then TOTP, then the shell with the email from /admin/me', async ({
    page,
    mockBackend,
  }) => {
    const api = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);

    await submitPassword(page, ADMIN.email);
    await submitTotp(page, '123456');

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('admin-email')).toHaveText(ADMIN.email);
    await expect(page.getByTestId('environment-indicator')).toContainText('DEV');
    await expect(page.getByTestId('sidebar').getByRole('link')).toHaveText([
      'Дашборд',
      'Салони',
      'Незалежні майстри',
      'Клієнти',
      'Записи',
      'Відгуки',
      'Журнал дій',
      'Журнал активності',
      'Налаштування',
    ]);
    expect(api.authorizations[0]).toMatch(/^Bearer ey/);
  });

  test('a wrong password is called wrong', async ({ page, mockBackend }) => {
    await mockBackend({ ...ADMIN, refuses: 'wrongPassword' }, {});

    await page.goto('/');
    await submitPassword(page, ADMIN.email);

    await expect(page.getByTestId('login-error')).toHaveText('Невірний email або пароль.');
  });

  test('during the temporary lock-out the password is not called wrong', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend({ ...ADMIN, refuses: 'lockedOut' }, {});

    await page.goto('/');
    await submitPassword(page, ADMIN.email);

    await expect(page.getByTestId('login-error')).toHaveText('Забагато спроб. Спробуйте пізніше.');
  });

  test('a wrong TOTP code shows an error and does not let in', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await page.goto('/');
    await submitPassword(page, ADMIN.email);
    await submitTotp(page, '000000');

    await expect(page.getByTestId('login-error')).toContainText('Невірний код');
    await expect(page).toHaveURL(/\/login/);
    await expect(codeField(page)).toBeFocused();
    await expect(codeField(page)).toHaveValue('');
    await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');

    // The challenge is still open: the right code goes through without the password again.
    await page.keyboard.type('123456');
    await page.getByTestId('login-totp-submit').click();
    await expect(page.getByTestId('admin-email')).toBeVisible();
  });

  test('after a wrong code sent with Enter the next one is typed at once', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await page.goto('/login');
    await submitPassword(page, ADMIN.email);
    await expect(codeField(page)).toBeFocused();
    await expect(codeField(page)).toHaveAttribute('aria-invalid', 'false');

    await page.keyboard.type('000000');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('login-error')).toContainText('Невірний код');
    await expect(codeField(page)).toBeFocused();
    await expect(codeField(page)).toHaveValue('');

    await page.keyboard.type('123456');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('admin-email')).toBeVisible();
  });

  test('the whole sign-in works from the keyboard', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    const codes = sentCodes(page);
    const languages = page.getByTestId('language-switcher').getByRole('combobox');
    const confirm = page.getByRole('button', { name: 'Підтвердити', exact: true });
    const back = page.getByRole('button', { name: 'Назад', exact: true });

    await page.goto('/login');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(languages).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.type(ADMIN.email);
    await page.keyboard.press('Tab');
    await page.keyboard.type('correct-horse-battery');
    await expect(page.getByTestId('login-submit').locator('button')).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(codeField(page)).toBeFocused();

    // A code that is not full is not sent, and Tab skips «Підтвердити», disabled until it is.
    await page.keyboard.press('Enter');
    await page.keyboard.type('123');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(codeField(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(languages).toBeFocused();

    await page.keyboard.press('Tab');
    await page.keyboard.type('123456');
    await expect(confirm).toBeEnabled();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(codeField(page)).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('admin-email')).toBeVisible();
    expect(codes).toEqual(['123456']);
  });

  test('the code is edited at the caret, like any other field', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {});
    await page.goto('/login');
    await submitPassword(page, ADMIN.email);
    const code = codeField(page);
    await expect(code).toBeFocused();

    await page.keyboard.type('129');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('3');
    await expect(code).toHaveValue('123');

    await page.keyboard.type('459');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('6');
    await expect(code).toHaveValue('123456');

    // Full: one more digit changes nothing, at the end and in the middle.
    await page.keyboard.type('7');
    await expect(code).toHaveValue('123456');
    for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('7');
    await expect(code).toHaveValue('123456');

    await page.keyboard.press('Delete');
    await expect(code).toHaveValue('12356');
    // What is not a digit leaves both the digits and the caret where they are.
    await page.keyboard.type('x 4');
    await expect(code).toHaveValue('123456');
    await page.keyboard.press('Backspace');
    await expect(code).toHaveValue('12356');
  });

  test('an accent begun by mistake does not lock the code', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {});
    await page.goto('/login');
    await submitPassword(page, ADMIN.email);
    const code = codeField(page);
    await expect(code).toBeFocused();
    // What a dead key does: a character on trial, which the next key commits or takes back.
    const keyboard = await page.context().newCDPSession(page);
    const accent = (text: string) =>
      keyboard.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });

    await page.keyboard.type('12');
    await accent('´');
    await keyboard.send('Input.insertText', { text: '´' });
    await expect(code).toHaveValue('12');
    await page.keyboard.type('3');
    await accent('´');
    await accent('');
    await page.keyboard.type('459');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('6');
    await expect(code).toHaveValue('123456');
    await expect(page.getByTestId('login-totp-submit').locator('button')).toBeEnabled();
  });

  test('a pasted code lands whole, whatever it was copied with', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {});
    await page.goto('/login');
    await submitPassword(page, ADMIN.email);
    const code = codeField(page);
    const confirm = page.getByTestId('login-totp-submit').locator('button');

    for (const text of ['123456', '123 456', '123-456', ' 123456', '123456 ', '1234567']) {
      await paste(code, text);
      await expect(code, `pasted «${text}»`).toHaveValue('123456');
      await expect(confirm).toBeEnabled();
      // The next paste replaces a field that is full.
      await code.fill('999999');
    }

    await paste(code, 'код');
    await expect(code).toHaveValue('999999');
  });

  test('the code sent is the code on screen, also after a paste that was too long', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {});
    const codes = sentCodes(page);
    await page.goto('/login');
    await submitPassword(page, ADMIN.email);
    const code = codeField(page);

    await paste(code, '1234567');
    await expect(code).toHaveValue('123456');
    // A click on the last box: the caret goes after its digit, so every digit can be taken back.
    const boxes = (await page.getByTestId('login-totp').boundingBox())!;
    await page.mouse.click(boxes.x + boxes.width - 10, boxes.y + boxes.height / 2);
    for (let digit = 0; digit < 6; digit++) await page.keyboard.press('Backspace');
    await expect(code).toHaveValue('');

    await page.keyboard.type('112233');
    await expect(code).toHaveValue('112233');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('login-error')).toContainText('Невірний код');
    expect(codes).toEqual(['112233']);
  });

  for (const { language, name, hint } of [
    { language: 'uk', name: 'Код', hint: 'Введіть 6-значний код із застосунку-автентифікатора.' },
    { language: 'ru', name: 'Код', hint: 'Введите 6-значный код из приложения-аутентификатора.' },
    {
      language: 'ro',
      name: 'Cod',
      hint: 'Introduceți codul din 6 cifre din aplicația de autentificare.',
    },
  ]) {
    test(`the code is one text field with a name and a hint in ${language}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (code) => localStorage.setItem('bookme.admin.language', code),
        language,
      );
      await mockBackend(ADMIN, {});
      await page.goto('/login');
      await submitPassword(page, ADMIN.email);

      const field = page.getByRole('textbox');
      await expect(field).toHaveCount(1);
      await expect(field).toHaveAccessibleName(name);
      await expect(field).toHaveAccessibleDescription(hint);
    });
  }

  test('when the password is asked again, its field is empty and has the focus', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend({ ...ADMIN, refuses: 'lateCode' }, {});
    await page.goto('/login');
    const email = page.getByTestId('login-email');
    const password = page.getByTestId('login-password').locator('input');

    await submitPassword(page, ADMIN.email);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(password).toBeFocused();
    await expect(password).toHaveValue('');
    await expect(email).toHaveValue(ADMIN.email);

    await submitPassword(page, ADMIN.email);
    await submitTotp(page, '123456');
    await expect(page.getByTestId('login-error')).toContainText('Час на введення коду сплив');
    await expect(password).toBeFocused();
    await expect(password).toHaveValue('');
    await expect(email).toHaveValue(ADMIN.email);
  });

  for (const { language, show, hide } of [
    { language: 'uk', show: 'Показати пароль', hide: 'Сховати пароль' },
    { language: 'ru', show: 'Показать пароль', hide: 'Скрыть пароль' },
    { language: 'ro', show: 'Afișează parola', hide: 'Ascunde parola' },
  ]) {
    test(`the password is shown and hidden from the keyboard in ${language}`, async ({
      page,
      mockBackend,
    }) => {
      await page.addInitScript(
        (code) => localStorage.setItem('bookme.admin.language', code),
        language,
      );
      await mockBackend(ADMIN, {});
      await page.goto('/login');
      // A form ready to be sent: a key that submitted it would leave this step.
      await page.getByTestId('login-email').fill(ADMIN.email);
      const password = page.getByTestId('login-password').locator('input');
      await password.fill('correct-horse-battery');
      await expect(password).toHaveAttribute('type', 'password');

      await page.keyboard.press('Tab');
      const showButton = page.getByRole('button', { name: show, exact: true });
      const hideButton = page.getByRole('button', { name: hide, exact: true });
      await expect(showButton).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(password).toHaveAttribute('type', 'text');
      await expect(hideButton).toBeFocused();

      await page.keyboard.press('Space');
      await expect(password).toHaveAttribute('type', 'password');
      await expect(showButton).toBeFocused();

      await expect(password).toHaveValue('correct-horse-battery');
    });
  }

  test('«Назад» from the code hides a password that was shown', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {});
    await page.goto('/login');
    await page.getByRole('button', { name: 'Показати пароль', exact: true }).click();
    const password = page.getByTestId('login-password').locator('input');
    await expect(password).toHaveAttribute('type', 'text');

    await submitPassword(page, ADMIN.email);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();

    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Показати пароль', exact: true })).toBeVisible();
  });

  test('returns to the address that asked for the sign-in', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });

    // Not the landing screen, and one that leaves its address alone: this is about the address the
    // shell returns to, not about the section.
    await signIn(page, ADMIN, '/audit-log');

    await expect(page).toHaveURL(/\/audit-log$/);
    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
  });

  test('an account with another role is refused and signed out', async ({ page, mockBackend }) => {
    const api = await mockBackend({ email: 'owner@salon.md', role: 'salon' }, {});

    await signIn(page, { email: 'owner@salon.md', role: 'salon' });

    await expect(page.getByTestId('login-error')).toContainText('не має доступу');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId('login-password').locator('input')).toBeFocused();
    await expect(page.getByTestId('login-password').locator('input')).toHaveValue('');
    await expect(page.getByTestId('login-email')).toHaveValue('owner@salon.md');
    expect(api.authorizations).toEqual([]);

    // Signed out for real, not merely shown a message: the shell still asks for a sign-in.
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('an account with another role and no TOTP — every real non-admin — gets the same refusal', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend({ email: 'client@mail.md', role: 'client', totp: false }, {});

    await page.goto('/');
    await submitPassword(page, 'client@mail.md');

    await expect(page.getByTestId('login-error')).toContainText('не має доступу');
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('an admin token the backend refuses is signed out with the same refusal', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': apiError(403, 'FORBIDDEN') });

    await signIn(page, ADMIN);

    await expect(page.getByTestId('login-error')).toContainText('не має доступу');
    await expect(page).toHaveURL(/\/login/);
  });

  test('an account that gets in without TOTP is refused', async ({ page, mockBackend }) => {
    await mockBackend({ ...ADMIN, totp: false }, {});

    await page.goto('/');
    await submitPassword(page, ADMIN.email);

    await expect(page.getByTestId('login-error')).toContainText('TOTP');
    await expect(page).toHaveURL(/\/login/);
  });

  test('sign-out leaves the shell closed', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    await signIn(page, ADMIN);

    await page.getByTestId('sign-out').click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(24, 26, 29)');

    await page.goto('/salons');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fsalons/);
    await expect(page.getByTestId('login-email')).toHaveCSS('color-scheme', 'dark');
  });
});
