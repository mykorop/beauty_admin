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

    // The challenge is still open: the right code goes through without the password again.
    await submitTotp(page, '123456');
    await expect(page.getByTestId('admin-email')).toBeVisible();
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
