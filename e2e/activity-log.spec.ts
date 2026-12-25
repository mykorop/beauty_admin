import type { Page } from '@playwright/test';
import { apiError, apiOk, holdResponse, type MockResponse } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { choose, expectSteadyFilter } from './fixtures/select';
import { answerSentryPages, SENTRY_ORG } from './fixtures/sentry-ingest';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const ACTIVITY = 'GET /admin/activity';

const entry = (overrides: Record<string, unknown> = {}) => ({
  activityId: 'act-1',
  createdAt: '2026-09-21T10:00:00.000Z',
  stage: 'dev',
  service: 'client-api',
  route: 'PATCH /client/appointments/{appointmentId}/cancel',
  pathParams: { appointmentId: 'appt-1' },
  actor: { id: 'client-sub-1', role: 'client', name: null },
  claimedActorId: null,
  salonId: null,
  masterId: null,
  place: null,
  outcome: 'ok',
  status: 200,
  error: null,
  durationMs: 87,
  requestBody: null,
  requestBodyTruncated: false,
  client: null,
  requestId: 'req-1',
  traceId: null,
  sentryEventId: null,
  ...overrides,
});

const ACCOUNT_ID = 'f3c4a8e2-00d1-7025-1b9f-8e2d4c6a0b13';
const PLACE_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

/** `searchedTo` left out is a page of an older admin-api, which does not name it. */
const pageOf = (
  items: unknown[],
  nextCursor: string | null = null,
  searchedTo?: string | null,
): MockResponse => apiOk({ items, nextCursor, searchedTo });

const PERIOD_TOO_LONG =
  'Без акаунта чи Місця журнал показує щонайбільше 31 день. Звузьте період або задайте акаунт чи Місце.';

/** Answers every period with one entry and records it in `seen`, as «from..to». */
const answeringPeriods =
  (seen: string[]) =>
  ({ searchParams }: URL): MockResponse => {
    seen.push(`${searchParams.get('from') ?? ''}..${searchParams.get('to') ?? ''}`);
    return pageOf([entry()]);
  };

/** Switches the interface; the list must be gone before the next switch opens it again. */
const chooseLanguage = async (page: Page, name: string): Promise<void> => {
  await page.getByTestId('language-switcher').click();
  await page.getByRole('option', { name }).click();
  await expect(page.getByRole('option')).toHaveCount(0);
};

test.describe('activity log screen', () => {
  // The log runs on the platform's clock, wherever the browser is.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('opens on today’s entries, newest first as served, every column on the platform’s clock', async ({
    page,
    mockBackend,
  }) => {
    const seen: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.search);
        return pageOf([
          entry(),
          entry({
            activityId: 'act-2',
            createdAt: '2026-09-21T09:15:00.000Z',
            service: 'salon-api',
            route: 'POST /salon/appointments',
            pathParams: {},
            actor: { id: 'owner-sub-1', role: 'salon', name: null },
            outcome: 'rejected',
            status: 409,
            error: { code: 'SLOT_UNAVAILABLE', message: 'Slot is taken' },
            durationMs: 1240,
          }),
          entry({
            activityId: 'act-3',
            createdAt: '2026-09-21T08:30:00.000Z',
            service: 'master-api',
            route: 'POST /master/brand-new-thing',
            pathParams: {},
            actor: null,
            outcome: 'failed',
            status: 500,
            error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' },
            durationMs: 3012,
          }),
        ]);
      },
    });

    await signIn(page, ADMIN, '/activity-log');

    await expect(page.getByTestId('section-title')).toHaveText('Журнал активності');
    // Nothing asked: the backend serves today on the platform's clock.
    await expect(page.getByTestId('activity-period-today')).toBeVisible();
    const rows = page.getByTestId('activity-row');
    await expect(rows).toHaveCount(3);
    expect(seen).toEqual(['']);

    const first = rows.nth(0);
    // 10:00Z is 13:00 in Chișinău in September.
    await expect(first.getByTestId('activity-time')).toContainText('13:00');
    await expect(first.getByTestId('activity-actor')).toContainText('client-sub-1');
    await expect(first.getByTestId('activity-actor')).toContainText('Клієнт');
    await expect(first.getByTestId('activity-action')).toHaveText('Скасування Запису Клієнтом');
    await expect(first.getByTestId('activity-outcome')).toContainText('Успіх');
    await expect(first.getByTestId('activity-outcome')).toContainText('200');
    await expect(first.getByTestId('activity-outcome')).toHaveClass(/p-tag-success/);
    await expect(first.getByTestId('activity-duration')).toHaveText('87 мс');

    const second = rows.nth(1);
    await expect(second.getByTestId('activity-time')).toContainText('12:15');
    await expect(second.getByTestId('activity-actor')).toContainText('owner-sub-1');
    await expect(second.getByTestId('activity-actor')).toContainText('Власник');
    await expect(second.getByTestId('activity-action')).toHaveText('Створення Запису Салоном');
    await expect(second.getByTestId('activity-outcome')).toContainText('Відмова');
    await expect(second.getByTestId('activity-outcome')).toContainText('409');
    await expect(second.getByTestId('activity-outcome')).toContainText('SLOT_UNAVAILABLE');
    await expect(second.getByTestId('activity-outcome')).toHaveClass(/p-tag-warn/);
    await expect(second.getByTestId('activity-duration')).toHaveText('1240 мс');

    const third = rows.nth(2);
    await expect(third.getByTestId('activity-actor')).toHaveText('Без входу');
    // A route the dictionaries do not word yet is shown as it is.
    await expect(third.getByTestId('activity-action')).toHaveText('POST /master/brand-new-thing');
    await expect(third.getByTestId('activity-outcome')).toContainText('Збій');
    await expect(third.getByTestId('activity-outcome')).toContainText('500');
    await expect(third.getByTestId('activity-outcome')).toContainText('INTERNAL_SERVER_ERROR');
    await expect(third.getByTestId('activity-outcome')).toHaveClass(/p-tag-danger/);

    await expect(page.getByTestId('activity-more')).toHaveCount(0);
  });

  test('names who acted and where, each linked to its card where it has one, and a claimed actor as unverified', async ({
    page,
    mockBackend,
  }) => {
    const studio = { type: 'salon', id: 'salon-2', name: 'Studio Botanica' };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          actor: { id: 'client-sub-1', role: 'client', name: 'Ana Rusu' },
          salonId: 'salon-2',
          masterId: 'iryna',
          place: studio,
        }),
        entry({
          activityId: 'act-2',
          actor: { id: 'owner-1', role: 'salon', name: 'Ion Popa' },
          salonId: 'salon-2',
          place: studio,
        }),
        entry({
          activityId: 'act-3',
          actor: { id: 'olena', role: 'salon_admin', name: 'Olena Rotaru' },
          salonId: 'salon-2',
          place: studio,
        }),
        entry({
          activityId: 'act-4',
          actor: { id: 'nina', role: 'master', name: 'Nina Lupu' },
          masterId: 'nina',
          place: { type: 'master', id: 'nina', name: 'Nina Lupu' },
        }),
        entry({
          activityId: 'act-5',
          actor: { id: 'admin-sub', role: 'admin', name: ADMIN.email },
          salonId: 'salon-404',
          place: { type: 'salon', id: 'salon-404', name: null },
        }),
        entry({
          activityId: 'act-6',
          actor: null,
          claimedActorId: 'client-sub-9',
          outcome: 'rejected',
          status: 401,
          error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' },
        }),
      ]),
    });

    await signIn(page, ADMIN, '/activity-log');

    const rows = page.getByTestId('activity-row');
    await expect(rows).toHaveCount(6);
    const actorLink = (row: number) => rows.nth(row).getByTestId('activity-actor-link');
    const place = (row: number) => rows.nth(row).getByTestId('activity-place');
    const placeLink = (row: number) => place(row).getByRole('link');

    // A Клієнт, by name, to his card; the Салон he booked into, to its card.
    await expect(actorLink(0)).toHaveText('Ana Rusu');
    await expect(actorLink(0)).toHaveAttribute('href', '/clients/client-sub-1');
    await expect(rows.nth(0).getByTestId('activity-actor')).toContainText('Клієнт');
    await expect(placeLink(0)).toHaveText('Studio Botanica');
    await expect(placeLink(0)).toHaveAttribute('href', '/salons/salon-2');
    await expect(place(0)).toContainText('Салон');

    // A Власник, to the card of his Основний салон — its id is his.
    await expect(actorLink(1)).toHaveText('Ion Popa');
    await expect(actorLink(1)).toHaveAttribute('href', '/salons/owner-1');

    // An Адміністратор has no card of his own: his name, not a link.
    await expect(rows.nth(2).getByTestId('activity-actor')).toContainText('Olena Rotaru');
    await expect(actorLink(2)).toHaveCount(0);

    // A Незалежний майстер is his own Місце; his card opens either way.
    await expect(actorLink(3)).toHaveAttribute('href', '/independent-masters/nina');
    await expect(placeLink(3)).toHaveText('Nina Lupu');
    await expect(placeLink(3)).toHaveAttribute('href', '/independent-masters/nina');
    await expect(place(3)).toContainText('Майстер');

    // An Адміністратор платформи has no card: the email stands there, not a link and not the id.
    await expect(rows.nth(4).getByTestId('activity-actor')).toHaveText(
      new RegExp(`^\\s*${ADMIN.email}\\s*Адміністратор платформи\\s*$`),
    );
    await expect(actorLink(4)).toHaveCount(0);
    // A Місце whose profile is gone: the id stands in, and still leads to its card.
    await expect(placeLink(4)).toHaveText('salon-404');
    await expect(placeLink(4)).toHaveAttribute('href', '/salons/salon-404');

    // A refused token: nobody signed in, and whom it claimed, unverified.
    const claimed = rows.nth(5).getByTestId('activity-actor');
    await expect(claimed).toContainText('Без входу');
    await expect(claimed.getByTestId('activity-claimed-actor')).toContainText('client-sub-9');
    await expect(claimed.getByTestId('activity-claimed-actor')).toContainText('неперевірено');
    await expect(place(5)).toHaveText('—');
  });

  test('links whoever acted before his registration ended, as the actor and as the recipient of the code, to the card of the profile he has now, under the role recorded then', async ({
    page,
    mockBackend,
  }) => {
    // Until a registration ends the token says «client», and the SMS with the code is addressed so.
    const codeSent = (activityId: string, id: string, actor: Record<string, unknown>) =>
      entry({
        activityId,
        route: 'POST /auth/phone/send-code',
        pathParams: {},
        actor: { id, role: 'client', ...actor },
        effects: [{ kind: 'sms', recipient: { id, role: 'client' }, result: 'sent' }],
      });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        codeSent('act-1', 'nina', { name: 'Nina Lupu', profile: 'master' }),
        codeSent('act-2', 'owner-1', { name: 'Ion Popa', profile: 'salon' }),
        codeSent('act-3', 'olena', { name: 'Olena Rotaru', profile: 'salon_admin' }),
        // A registration never finished: no profile, so no card.
        codeSent('act-4', 'unfinished', { name: null, profile: null }),
        // A Видалений Клієнт keeps his card, though his profile names nobody.
        codeSent('act-5', 'deleted', { name: null, profile: 'client' }),
        // An admin-api that does not say the profile, or could not read it.
        codeSent('act-6', 'unread', { name: null }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    const actor = (row: number) =>
      page.getByTestId('activity-row').nth(row).getByTestId('activity-actor');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);
    const recipient = page.getByTestId('activity-effect-recipient');

    for (const [row, { id, name, card }] of [
      { id: 'nina', name: 'Nina Lupu', card: '/independent-masters/nina' },
      { id: 'owner-1', name: 'Ion Popa', card: '/salons/owner-1' },
      { id: 'olena', name: 'Olena Rotaru', card: null },
      { id: 'unfinished', name: 'unfinished', card: null },
      { id: 'deleted', name: 'deleted', card: '/clients/deleted' },
      { id: 'unread', name: 'unread', card: '/clients/unread' },
    ].entries()) {
      await toggle(row).click();

      // The role stays the one recorded, by which the filter «Роль» finds the entry.
      await expect(actor(row)).toHaveText(new RegExp(`^\\s*${name}\\s*Клієнт\\s*$`));
      await expect(recipient).toHaveText(new RegExp(`^\\s*Клієнт\\s*${id}\\s*$`));
      for (const shown of [actor(row), recipient]) {
        if (card) {
          await expect(shown.getByRole('link')).toHaveAttribute('href', card);
        } else {
          await expect(shown.getByRole('link')).toHaveCount(0);
        }
      }

      await toggle(row).click();
      await expect(recipient).toHaveCount(0);
    }
  });

  test('words the action in the language of the interface', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry(),
        // What every app sends on a sign-out.
        entry({
          activityId: 'act-2',
          route: 'POST /client/notifications/devices/unregister',
          pathParams: {},
        }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    const action = page.getByTestId('activity-action');
    await expect(action).toHaveText([
      'Скасування Запису Клієнтом',
      'Скасування реєстрації пристрою Клієнта для push',
    ]);

    await chooseLanguage(page, 'Română');

    await expect(action).toHaveText([
      'Anularea Programării de către Client',
      'Anularea înregistrării dispozitivului Clientului pentru push',
    ]);
    await expect(page.getByTestId('activity-actor').first()).toContainText('Client');
    await expect(page.getByTestId('activity-outcome').first()).toContainText('Succes');

    await chooseLanguage(page, 'Русский');

    await expect(action).toHaveText([
      'Отмена Записи Клиентом',
      'Отмена регистрации устройства Клиента для push',
    ]);
  });

  test('words an account’s sign-up and a code Cognito sent, with what Cognito sent it for and the address’s domain', async ({
    page,
    mockBackend,
  }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        return pageOf([
          entry({
            service: 'cognito',
            route: 'auth.code-sent',
            triggerSource: 'CustomMessage_ForgotPassword',
            emailDomain: 'example.com',
            pathParams: {},
          }),
          entry({
            activityId: 'act-2',
            service: 'cognito',
            route: 'auth.sign-up',
            triggerSource: 'PreSignUp_SignUp',
            emailDomain: 'gmail.com',
            pathParams: {},
            actor: null,
            outcome: 'rejected',
            status: 409,
            error: {
              code: 'ACCOUNT_EMAIL_ALREADY_LINKED',
              message: 'An account already exists with this email. Use a different email.',
              details: { field: 'email' },
            },
          }),
          // A trigger source the panel does not word is shown as Cognito names it.
          entry({
            activityId: 'act-3',
            service: 'cognito',
            route: 'auth.code-sent',
            triggerSource: 'CustomMessage_AdminCreateUser',
            emailDomain: null,
            pathParams: {},
          }),
          entry({ activityId: 'act-4' }),
        ]);
      },
    });
    await signIn(page, ADMIN, '/activity-log');
    const action = (row: number) => page.getByTestId('activity-action').nth(row);
    const trigger = (row: number) => action(row).getByTestId('activity-trigger');

    await expect(action(0)).toContainText('Надсилання коду на пошту');
    await expect(trigger(0)).toHaveText('Скидання пароля');
    await expect(action(1)).toContainText('Реєстрація акаунта');
    await expect(trigger(1)).toHaveText('Реєстрація з паролем');
    await expect(trigger(2)).toHaveText('CustomMessage_AdminCreateUser');
    // A request has no trigger.
    await expect(action(3)).toHaveText('Скасування Запису Клієнтом');
    await expect(trigger(3)).toHaveCount(0);

    const details = page.getByTestId('activity-details');
    await page.getByTestId('activity-row-toggle').nth(0).click();
    await expect(details.getByTestId('activity-trigger-source')).toContainText('Скидання пароля');
    await expect(details.getByTestId('activity-trigger-source')).toContainText('CustomMessage_ForgotPassword');
    await expect(details.getByTestId('activity-email-domain')).toHaveText('example.com');
    await page.getByTestId('activity-row-toggle').nth(0).click();
    await page.getByTestId('activity-row-toggle').nth(2).click();
    await expect(details.getByTestId('activity-trigger-source')).toContainText('CustomMessage_AdminCreateUser');
    await expect(details.getByTestId('activity-email-domain')).toHaveCount(0);

    await page.getByTestId('activity-filter-service').click();
    await page.getByRole('option', { name: 'Реєстрація й коди' }).click();
    await page.getByTestId('activity-filter-route').click();
    await page.getByRole('option', { name: 'Реєстрація акаунта' }).click();
    await expect.poll(() => Object.fromEntries(seen.at(-1)!)).toEqual({ service: 'cognito', route: 'auth.sign-up' });

    await chooseLanguage(page, 'Română');
    await expect(action(0)).toContainText('Trimiterea codului pe email');
    await expect(trigger(0)).toHaveText('Resetarea parolei');
    await expect(action(1)).toContainText('Înregistrarea contului');
    await expect(page.getByTestId('activity-filter-service')).toContainText('Înregistrare și coduri');

    await chooseLanguage(page, 'Русский');
    await expect(action(0)).toContainText('Отправка кода на почту');
    await expect(trigger(0)).toHaveText('Сброс пароля');
    await expect(action(1)).toContainText('Регистрация аккаунта');
    await expect(trigger(1)).toHaveText('Регистрация с паролем');
  });

  test('keeps the period in the address and sends it as whole days on the platform’s clock', async ({
    page,
    mockBackend,
  }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        return pageOf(url.searchParams.has('from') ? [entry()] : []);
      },
    });
    await signIn(page, ADMIN, '/activity-log');
    await expect(page.getByTestId('activity-empty')).toBeVisible();

    await page.getByTestId('activity-filter-from').fill('2026-09-01');
    await page.getByTestId('activity-filter-to').fill('2026-09-21');

    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page).toHaveURL(/from=2026-09-01/);
    await expect(page).toHaveURL(/to=2026-09-21/);
    await expect(page.getByTestId('activity-period-today')).toHaveCount(0);
    // Whole days on Chișinău's clock, the last one included — not on the browser's.
    await expect.poll(() => Object.fromEntries(seen.at(-1)!)).toEqual({
      from: '2026-08-31T21:00:00.000Z',
      to: '2026-09-21T21:00:00.000Z',
    });

    // An end typed before the start wins; the address never holds a period that reads as none.
    await page.getByTestId('activity-filter-to').fill('2026-08-15');

    await expect(page).toHaveURL(/\/activity-log\?to=2026-08-15$/);
    await expect(page.getByTestId('activity-filter-from')).toHaveValue('');
    await expect(page.getByTestId('activity-filter-to')).toHaveValue('2026-08-15');
    await expect(page.getByTestId('activity-empty')).toBeVisible();
    expect(Object.fromEntries(seen.at(-1)!)).toEqual({ to: '2026-08-15T21:00:00.000Z' });

    await page.getByTestId('activity-filter-reset').click();

    await expect(page).toHaveURL(/\/activity-log$/);
    // The list was empty before the reset too: wait for the question rather than for the screen.
    await expect.poll(() => [...seen.at(-1)!.keys()]).toEqual([]);
    await expect(page.getByTestId('activity-empty')).toBeVisible();
  });

  test('reopens a copied link with the same period', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        return pageOf([entry()]);
      },
    });

    await signIn(page, ADMIN, '/activity-log?from=2026-09-21&to=2026-09-21');

    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-filter-from')).toHaveValue('2026-09-21');
    await expect(page.getByTestId('activity-filter-to')).toHaveValue('2026-09-21');
    expect(Object.fromEntries(seen.at(-1)!)).toEqual({
      from: '2026-09-20T21:00:00.000Z',
      to: '2026-09-21T21:00:00.000Z',
    });
  });

  test('reads a period the address got wrong as no period', async ({ page, mockBackend }) => {
    const seen: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.search);
        return pageOf([entry()]);
      },
    });

    await signIn(page, ADMIN, '/activity-log?from=2026-09-21&to=2026-09-01');

    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-filter-from')).toHaveValue('');
    await expect(page.getByTestId('activity-filter-to')).toHaveValue('');
    await expect(page.getByTestId('activity-period-today')).toBeVisible();
    expect(seen).toEqual(['']);
  });

  test('narrows by account, Місце, role, outcome, service and action, each kept in the address and sent as the backend names it', async ({
    page,
    mockBackend,
  }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        return pageOf([entry()]);
      },
    });
    await signIn(page, ADMIN, '/activity-log');
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-filter-reset')).toHaveCount(0);
    const asked = () => Object.fromEntries(seen.at(-1)!);

    // An email is looked up by the backend; the address keeps what was typed, trimmed.
    await page.getByTestId('activity-filter-account').fill('  ana@example.com ');
    await page.getByTestId('activity-filter-account').press('Enter');

    await expect(page).toHaveURL(/account=ana@example\.com/);
    await expect(page.getByTestId('activity-filter-account')).toHaveValue('ana@example.com');
    await expect.poll(asked).toEqual({ account: 'ana@example.com' });
    // An account's log is read whole, not today's.
    await expect(page.getByTestId('activity-period-kept')).toBeVisible();
    await expect(page.getByTestId('activity-period-today')).toHaveCount(0);
    await expect(page.getByTestId('activity-filter-reset')).toBeVisible();

    // An id is asked for as one.
    await page.getByTestId('activity-filter-account').fill(ACCOUNT_ID);
    await page.getByTestId('activity-filter-account').press('Enter');
    await expect.poll(asked).toEqual({ actorId: ACCOUNT_ID });

    await page.getByTestId('activity-filter-place').fill(PLACE_ID);
    await page.getByTestId('activity-filter-place').press('Enter');
    await expect.poll(asked).toEqual({ actorId: ACCOUNT_ID, placeId: PLACE_ID });

    await page.getByTestId('activity-filter-role').click();
    await page.getByRole('option', { name: 'Без входу' }).click();
    await page.getByTestId('activity-filter-outcome').click();
    await page.getByRole('option', { name: 'Збій' }).click();
    await page.getByTestId('activity-filter-service').click();
    await page.getByRole('option', { name: 'Адмінка' }).click();
    await page.getByTestId('activity-filter-route').click();
    await page.getByRole('option', { name: 'Скасування Запису Клієнтом' }).click();

    await expect.poll(asked).toEqual({
      actorId: ACCOUNT_ID,
      placeId: PLACE_ID,
      role: 'anonymous',
      outcome: 'failed',
      service: 'admin-api',
      route: 'PATCH /client/appointments/{appointmentId}/cancel',
    });
    await expect(page).toHaveURL(new RegExp(`account=${ACCOUNT_ID}`));
    await expect(page).toHaveURL(new RegExp(`place=${PLACE_ID}`));
    await expect(page).toHaveURL(/role=anonymous/);
    await expect(page).toHaveURL(/outcome=failed/);
    await expect(page).toHaveURL(/service=admin-api/);
    await expect(page).toHaveURL(/route=PATCH/);

    // A select cleared on its own leaves the address; the rest stay.
    await page.getByTestId('activity-filter-outcome').locator('.p-select-clear-icon').click();
    await expect.poll(asked).toEqual({
      actorId: ACCOUNT_ID,
      placeId: PLACE_ID,
      role: 'anonymous',
      service: 'admin-api',
      route: 'PATCH /client/appointments/{appointmentId}/cancel',
    });
    await expect(page).not.toHaveURL(/outcome=/);

    await page.getByTestId('activity-filter-reset').click();

    await expect(page).toHaveURL(/\/activity-log$/);
    await expect.poll(() => [...seen.at(-1)!.keys()]).toEqual([]);
    await expect(page.getByTestId('activity-filter-account')).toHaveValue('');
    await expect(page.getByTestId('activity-filter-place')).toHaveValue('');
    await expect(page.getByTestId('activity-period-today')).toBeVisible();
    await expect(page.getByTestId('activity-filter-reset')).toHaveCount(0);
  });

  for (const { field, applied, asked, refused, hint, id, askedById } of [
    {
      field: 'account',
      applied: 'ana@example.com',
      asked: { account: 'ana@example.com' },
      refused: ['Мілана Шостак', 'Шостак', 'Popescu'],
      hint: 'Не застосовано: тут потрібен id або email. За ім’ям шукайте в «Клієнтах» чи «Незалежних майстрах», Власника й Майстра салону — через його Салон: у картці є «Активність».',
      id: ACCOUNT_ID,
      askedById: { actorId: ACCOUNT_ID },
    },
    {
      field: 'place',
      applied: 'salon-2',
      asked: { placeId: 'salon-2' },
      refused: ['Мілана Шостак', 'Шостак', 'Popescu', 'ana@example.com'],
      hint: 'Не застосовано: тут потрібен id. За назвою чи ім’ям шукайте в «Салонах» або «Незалежних майстрах»: у картці є «Активність».',
      id: PLACE_ID,
      askedById: { placeId: PLACE_ID },
    },
  ]) {
    test(`leaves a name typed into the ${field} filter where it is, says what the field takes, and asks for nothing`, async ({
      page,
      mockBackend,
    }) => {
      const seen: Record<string, string>[] = [];
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [ACTIVITY]: (url) => {
          seen.push(Object.fromEntries(url.searchParams));
          return pageOf([entry()]);
        },
      });
      await signIn(page, ADMIN, `/activity-log?${field}=${applied}`);
      await expect(page.getByTestId('activity-row')).toHaveCount(1);
      const input = page.getByTestId(`activity-filter-${field}`);
      const said = page.getByTestId('activity-refused');
      await expect(said).toHaveText('');

      for (const typed of refused) {
        await input.fill(typed);
        await input.press('Tab');

        await expect(input).toHaveValue(typed);
        await expect(said).toHaveText(hint);
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        await expect(input).toHaveAccessibleDescription(hint);
        // The filter applied before stays, in the address and in what is shown.
        await expect(page).toHaveURL(new RegExp(`\\?${field}=${applied}$`));
        await expect(page.getByTestId('activity-row')).toHaveCount(1);
      }

      await input.fill(`  ${id} `);
      await input.press('Enter');

      await expect(page).toHaveURL(new RegExp(`\\?${field}=${id}$`));
      await expect(input).toHaveValue(id);
      await expect(input).toHaveAttribute('aria-invalid', 'false');
      await expect(said).toHaveText('');
      await expect.poll(() => seen).toEqual([asked, askedById]);

      await input.fill(refused[0]);
      await input.press('Enter');
      await expect(said).toHaveText(hint);
      await input.fill('');
      await input.press('Enter');

      await expect(page).toHaveURL(/\/activity-log$/);
      await expect(input).toHaveValue('');
      await expect(said).toHaveText('');
      await expect.poll(() => seen).toEqual([asked, askedById, {}]);
    });
  }

  for (const { code } of LANGUAGES) {
    test(`shows the whole of what an empty account or Місце filter takes, in ${code}`, async ({
      page,
      mockBackend,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript((it) => localStorage.setItem('bookme.admin.language', it), code);
      await mockBackend(ADMIN, { 'GET /admin/me': ME, [ACTIVITY]: pageOf([entry()]) });
      await signIn(page, ADMIN, '/activity-log');
      await expect(page.getByTestId('activity-row')).toHaveCount(1);

      for (const field of ['account', 'place']) {
        const { needed, room } = await page
          .getByTestId(`activity-filter-${field}`)
          .evaluate(async (input: HTMLInputElement) => {
            await document.fonts.ready;
            const { font, paddingLeft, paddingRight } = getComputedStyle(input);
            const context = document.createElement('canvas').getContext('2d')!;
            context.font = font;
            return {
              needed: context.measureText(input.placeholder).width,
              room: input.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight),
            };
          });
        expect(needed).toBeGreaterThan(0);
        expect(room, field).toBeGreaterThanOrEqual(needed);
      }
    });
  }

  test('a refused name outlasts another filter, and goes with «Скинути фільтри», with Back and with the menu', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, [ACTIVITY]: pageOf([entry()]) });
    await signIn(page, ADMIN, `/activity-log?place=${PLACE_ID}`);
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    const account = page.getByTestId('activity-filter-account');
    const place = page.getByTestId('activity-filter-place');
    const hints = page.getByTestId('activity-refused').locator('app-field-error');

    await account.fill('Мілана Шостак');
    await account.press('Enter');
    await place.fill('Beauty Lab');
    await place.press('Enter');
    await expect(hints).toHaveCount(2);

    await choose(page.getByTestId('activity-filter-role'), 'Клієнт');
    await expect(page).toHaveURL(/role=client/);
    await expect(account).toHaveValue('Мілана Шостак');
    await expect(place).toHaveValue('Beauty Lab');
    await expect(hints).toHaveCount(2);

    // Back brings the filters of before, and each field shows its own.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`\\?place=${PLACE_ID}$`));
    await expect(hints).toHaveCount(0);
    await expect(account).toHaveValue('');
    await expect(place).toHaveValue(PLACE_ID);

    // The press that leaves the field brings the hint, which must not move the button from under it.
    await account.fill('Шостак');
    await page.getByTestId('activity-filter-reset').hover();
    await page.mouse.down();
    await expect(hints).toHaveCount(1);
    await page.mouse.up();
    await expect(page).toHaveURL(/\/activity-log$/);
    await expect(account).toHaveValue('');
    await expect(place).toHaveValue('');
    await expect(hints).toHaveCount(0);

    await choose(page.getByTestId('activity-filter-role'), 'Клієнт');
    await expect(page).toHaveURL(/role=client/);
    await account.fill('Шостак');
    await account.press('Enter');
    await expect(hints).toHaveCount(1);
    await page.getByTestId('sidebar').getByRole('link', { name: 'Журнал активності' }).click();
    await expect(page).toHaveURL(/\/activity-log$/);
    await expect(account).toHaveValue('');
    await expect(hints).toHaveCount(0);
  });

  test('reopens a copied link with every filter, an action the dictionaries do not word included', async ({
    page,
    mockBackend,
  }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        return pageOf([entry()]);
      },
    });

    await signIn(
      page,
      ADMIN,
      '/activity-log?from=2026-09-21&to=2026-09-21&account=ana%40example.com&place=nina&role=master&outcome=rejected&service=master-api&route=POST%20%2Fmaster%2Fbrand-new-thing',
    );

    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-filter-account')).toHaveValue('ana@example.com');
    await expect(page.getByTestId('activity-filter-place')).toHaveValue('nina');
    await expect(page.getByTestId('activity-filter-role')).toContainText('Майстер');
    await expect(page.getByTestId('activity-filter-outcome')).toContainText('Відмова');
    await expect(page.getByTestId('activity-filter-service')).toContainText('Бізнес-застосунок: Майстер');
    await expect(page.getByTestId('activity-filter-route')).toContainText('POST /master/brand-new-thing');
    expect(Object.fromEntries(seen.at(-1)!)).toEqual({
      from: '2026-09-20T21:00:00.000Z',
      to: '2026-09-21T21:00:00.000Z',
      account: 'ana@example.com',
      placeId: 'nina',
      role: 'master',
      outcome: 'rejected',
      service: 'master-api',
      route: 'POST /master/brand-new-thing',
    });
  });

  test('offers an action the dictionaries do not word yet once a row shows it', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        return pageOf([entry({ route: 'POST /master/brand-new-thing', pathParams: {} })]);
      },
    });
    await signIn(page, ADMIN, '/activity-log');
    await expect(page.getByTestId('activity-action')).toHaveText('POST /master/brand-new-thing');

    await page.getByTestId('activity-filter-route').click();
    await page.getByRole('option', { name: 'POST /master/brand-new-thing' }).click();

    await expect(page).toHaveURL(/route=POST/);
    await expect.poll(() => Object.fromEntries(seen.at(-1)!)).toEqual({ route: 'POST /master/brand-new-thing' });
  });

  test('reads filter values the address got wrong as not set', async ({ page, mockBackend }) => {
    const seen: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.search);
        return pageOf([entry()]);
      },
    });

    await signIn(
      page,
      ADMIN,
      '/activity-log?account=two%20words&place=&role=owner&outcome=denied&service=search-api&route=cancel%20everything',
    );

    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    expect(seen).toEqual(['']);
    await expect(page.getByTestId('activity-filter-account')).toHaveValue('');
    await expect(page.getByTestId('activity-filter-reset')).toHaveCount(0);
    await expect(page.getByTestId('activity-period-today')).toBeVisible();
  });

  test('says in place of the table that a period is too long for the whole platform, and asks for it once it is not', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime('2026-12-24T10:00:00.000Z');
    const seen: string[] = [];
    await mockBackend(ADMIN, { 'GET /admin/me': ME, [ACTIVITY]: answeringPeriods(seen) });
    const today = '..';
    const week = '2026-10-31T22:00:00.000Z..2026-11-07T22:00:00.000Z';
    const [from, to] = [
      page.getByTestId('activity-filter-from'),
      page.getByTestId('activity-filter-to'),
    ];
    const rows = page.getByTestId('activity-row');
    const tooLong = page.getByTestId('activity-period-too-long');

    // A link with a lone start: nothing is asked, by «Оновити» either.
    await signIn(page, ADMIN, '/activity-log?from=2026-01-01');
    await expect(tooLong).toHaveText(PERIOD_TOO_LONG);
    await expect(page.locator('app-activity-table')).toHaveCount(0);
    await page.getByTestId('activity-refresh').click();

    // A week older than a month, its start set first.
    await page.getByTestId('activity-filter-reset').click();
    await expect(rows).toHaveCount(1);
    await from.fill('2026-11-01');
    await expect(tooLong).toBeVisible();
    await expect(rows).toHaveCount(0);
    await to.fill('2026-11-07');
    await expect(rows).toHaveCount(1);
    await expect(tooLong).toHaveCount(0);

    // Both ends set, and too far apart.
    await to.fill('2026-12-20');
    await expect(tooLong).toBeVisible();
    await expect(rows).toHaveCount(0);

    // The same week, its end set first.
    await page.getByTestId('activity-filter-reset').click();
    await expect(page.getByTestId('activity-period-today')).toBeVisible();
    await expect(rows).toHaveCount(1);
    await to.fill('2026-11-07');
    await expect(tooLong).toBeVisible();
    await from.fill('2026-11-01');
    await expect(rows).toHaveCount(1);
    await expect(tooLong).toHaveCount(0);

    await expect.poll(() => seen).toEqual([today, week, today, week]);
  });

  test('reads any period of an account or a Місце, and says it is too long once neither is set', async ({
    page,
    mockBackend,
  }) => {
    await page.clock.setFixedTime('2026-12-24T10:00:00.000Z');
    const seen: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams.get('actorId') ?? url.searchParams.get('placeId') ?? 'nobody');
        return pageOf([entry()]);
      },
    });
    const rows = page.getByTestId('activity-row');
    const tooLong = page.getByTestId('activity-period-too-long');
    await signIn(page, ADMIN, '/activity-log?from=2026-01-01&account=client-sub-1');
    await expect(rows).toHaveCount(1);

    const account = page.getByTestId('activity-filter-account');
    await account.fill('');
    await account.blur();
    await expect(tooLong).toBeVisible();
    await expect(rows).toHaveCount(0);

    const place = page.getByTestId('activity-filter-place');
    await place.fill(PLACE_ID);
    await place.blur();
    await expect(rows).toHaveCount(1);
    await expect(tooLong).toHaveCount(0);
    await expect.poll(() => seen).toEqual(['client-sub-1', PLACE_ID]);
  });

  test('counts a period with no end up to the today of the platform’s clock, anew for «Оновити»', async ({
    page,
    mockBackend,
  }) => {
    // Half an hour before the midnight of Chișinău: 24.11–24.12 is 31 days.
    await page.clock.setFixedTime('2026-12-24T21:30:00.000Z');
    const seen: string[] = [];
    await mockBackend(ADMIN, { 'GET /admin/me': ME, [ACTIVITY]: answeringPeriods(seen) });
    const rows = page.getByTestId('activity-row');
    const tooLong = page.getByTestId('activity-period-too-long');
    await signIn(page, ADMIN, '/activity-log?from=2026-11-24');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('activity-refresh').click();
    await expect.poll(() => seen).toHaveLength(2);
    await expect(rows).toHaveCount(1);

    // A quarter past it the same period is 32 days, though the browser's own day is still the 24th.
    await page.clock.setFixedTime('2026-12-24T22:15:00.000Z');
    await page.getByTestId('activity-refresh').click();
    await expect(tooLong).toBeVisible();
    await expect(rows).toHaveCount(0);

    await page.getByTestId('activity-filter-from').fill('2026-11-25');
    await expect(rows).toHaveCount(1);
    await expect
      .poll(() => seen)
      .toEqual([
        '2026-11-23T22:00:00.000Z..',
        '2026-11-23T22:00:00.000Z..',
        '2026-11-24T22:00:00.000Z..',
      ]);
  });

  test('words a refusal of the period by the backend all the same', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) =>
        url.searchParams.has('from') ? apiError(400, 'ACTIVITY_PERIOD_TOO_LONG') : pageOf([entry()]),
    });
    // One day is short enough for the panel, as it would be if the backend's limit had changed.
    await signIn(page, ADMIN, '/activity-log?from=2026-09-21&to=2026-09-21');

    await expect(page.getByTestId('toast')).toContainText(PERIOD_TOO_LONG);
    await expect(page.getByTestId('activity-failed')).toBeVisible();
    await expect(page.getByTestId('activity-period-too-long')).toHaveCount(0);
  });

  test('loads older entries on demand under the same period, and «Оновити» starts over once it is answered', async ({
    page,
    mockBackend,
  }) => {
    const seen: URLSearchParams[] = [];
    let refuse = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        seen.push(url.searchParams);
        if (refuse) {
          return apiError(503, 'SERVICE_UNAVAILABLE');
        }
        return url.searchParams.get('cursor') === 'next-1'
          ? pageOf([entry({ activityId: 'act-2', requestId: 'req-2' })])
          : pageOf([entry()], 'next-1');
      },
    });
    await signIn(page, ADMIN, '/activity-log?from=2026-09-20&to=2026-09-24');
    const rows = page.getByTestId('activity-row');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('activity-more').click();

    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('activity-more')).toHaveCount(0);
    const period = { from: '2026-09-19T21:00:00.000Z', to: '2026-09-24T21:00:00.000Z' };
    await expect
      .poll(() => Object.fromEntries(seen.at(-1)!))
      .toEqual({ ...period, cursor: 'next-1' });

    // A refused one leaves the rows as they are, an opened one open.
    await rows.nth(1).getByTestId('activity-row-toggle').click();
    refuse = true;
    await page.getByTestId('activity-refresh').click();
    await expect(page.getByTestId('toast')).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('activity-details')).toHaveCount(1);
    await expect.poll(() => Object.fromEntries(seen.at(-1)!)).toEqual(period);

    refuse = false;
    await page.getByTestId('activity-refresh').click();

    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('activity-details')).toHaveCount(0);
    await expect(page.getByTestId('activity-more')).toBeVisible();
    await expect.poll(() => seen).toHaveLength(4);
    expect(Object.fromEntries(seen.at(-1)!)).toEqual(period);
  });

  test('says back to which moment a search has looked, further with every empty page, until nothing is left', async ({
    page,
    mockBackend,
  }) => {
    const failure = (activityId: string, createdAt: string) =>
      entry({ activityId, createdAt, outcome: 'failed', status: 500 });
    const pages: Record<string, MockResponse> = {
      first: pageOf([], 'second', '2026-12-21T22:30:00.000Z'),
      second: pageOf([], 'third', '2026-12-16T00:49:10.000Z'),
      // The last row is as far as the search went, as on a full page.
      third: pageOf(
        [
          failure('act-1', '2026-12-12T08:00:00.000Z'),
          failure('act-2', '2026-12-11T15:20:00.000Z'),
        ],
        'fourth',
        '2026-12-11T15:20:00.000Z',
      ),
      fourth: pageOf(
        [failure('act-3', '2026-12-08T09:00:00.000Z')],
        'fifth',
        '2026-12-04T06:05:00.000Z',
      ),
      fifth: pageOf([], null, null),
    };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => pages[url.searchParams.get('cursor') ?? 'first'],
    });
    await signIn(page, ADMIN, '/activity-log?from=2026-12-01&to=2026-12-22&outcome=failed');
    const rows = page.getByTestId('activity-row');
    const more = page.getByTestId('activity-more');
    const searchedTo = page.getByTestId('activity-searched-to');

    await expect(page.getByTestId('activity-empty')).toHaveText(
      'На цій сторінці журналу збігів немає — перегляньте давніші.',
    );
    await expect(searchedTo).toHaveText('Переглянуто все від 22 груд. 2026 р., 00:30.');

    await more.click();
    await expect(searchedTo).toHaveText('Переглянуто все від 16 груд. 2026 р., 02:49.');
    await expect(rows).toHaveCount(0);

    await more.click();
    await expect(rows).toHaveCount(2);
    await expect(more).toBeVisible();
    await expect(searchedTo).toHaveCount(0);

    await more.click();
    await expect(rows).toHaveCount(3);
    await expect(searchedTo).toHaveText('Переглянуто все від 4 груд. 2026 р., 08:05.');
    await switchLanguage(page, 'Русский');
    await expect(searchedTo).toHaveText('Просмотрено всё начиная с 4 дек. 2026 г., 08:05.');
    await switchLanguage(page, 'Română');
    await expect(searchedTo).toHaveText('Verificat tot începând cu 4 dec. 2026, 08:05.');

    await more.click();
    await expect(more).toHaveCount(0);
    await expect(searchedTo).toHaveCount(0);
    await expect(rows).toHaveCount(3);
  });

  test('says of an empty page only that older ones are left when admin-api does not name the moment', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, [ACTIVITY]: pageOf([], 'next-1') });
    await signIn(page, ADMIN, '/activity-log');

    await expect(page.getByTestId('activity-empty')).toHaveText(
      'На цій сторінці журналу збігів немає — перегляньте давніші.',
    );
    await expect(page.getByTestId('activity-more')).toBeVisible();
    await expect(page.getByTestId('activity-searched-to')).toHaveCount(0);
  });

  test('a page asked under the old period never lands under the new one', async ({ page, mockBackend }) => {
    // The start alone is a period up to today, and it must be short enough to be asked for.
    await page.clock.setFixedTime('2026-09-21T10:00:00.000Z');
    const late = holdResponse(pageOf([entry({ activityId: 'late', route: 'POST /client/late-route' })]));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: (url) => {
        const filtered = url.searchParams.has('from');
        const cursor = url.searchParams.get('cursor');
        if (!filtered) {
          return cursor === null ? pageOf([entry()], 'next-1') : late.respond();
        }
        return cursor === null
          ? pageOf([entry({ activityId: 'f1', route: 'POST /client/first-route' })], 'next-f')
          : pageOf([entry({ activityId: 'f2', route: 'POST /client/second-route' })]);
      },
    });
    await signIn(page, ADMIN, '/activity-log');
    const rows = page.getByTestId('activity-row');
    await expect(rows).toHaveCount(1);

    await page.getByTestId('activity-more').click();
    await late.requested;
    await page.getByTestId('activity-filter-from').fill('2026-09-01');
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).toContainText('POST /client/first-route');

    await late.release();
    // The new list read further: by the time its page is drawn, the late one has had its chance.
    await page.getByTestId('activity-more').click();

    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('POST /client/second-route');
    await expect(page.getByTestId('activity-table')).not.toContainText('POST /client/late-route');
  });

  test('expands a row into its error, the fields that failed the check and its requestId', async ({
    page,
    mockBackend,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          route: 'POST /client/appointments',
          pathParams: {},
          outcome: 'rejected',
          status: 422,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            details: {
              body: { startTime: ['Invalid time'], 'services.0.serviceId': ['Required'] },
              query: { _root: ['Expected object'] },
            },
          },
          requestId: 'req-validation',
        }),
        entry({
          activityId: 'act-2',
          outcome: 'rejected',
          status: 409,
          error: { code: 'CONFLICT', message: 'Appointment is already cancelled', details: { status: 'CANCELLED' } },
          requestId: 'req-conflict',
        }),
        entry({ activityId: 'act-3', requestId: 'req-ok' }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    await expect(page.getByTestId('activity-details')).toHaveCount(0);

    await page.getByTestId('activity-row').nth(0).click();

    const details = page.getByTestId('activity-details');
    await expect(details).toHaveCount(1);
    await expect(details.getByTestId('activity-error-code')).toHaveText('VALIDATION_ERROR');
    await expect(details.getByTestId('activity-error-message')).toHaveText('Validation failed');
    const fields = details.getByTestId('activity-validation-field');
    await expect(fields).toHaveCount(3);
    await expect(fields.nth(0)).toContainText('body · startTime');
    await expect(fields.nth(0)).toContainText('Invalid time');
    await expect(fields.nth(1)).toContainText('body · services.0.serviceId');
    await expect(fields.nth(1)).toContainText('Required');
    await expect(fields.nth(2)).toContainText('query');
    await expect(fields.nth(2)).toContainText('Expected object');
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-validation');

    await details.getByTestId('activity-copy-request-id').click();

    await expect(page.getByTestId('toast')).toContainText('requestId скопійовано');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('req-validation');

    // Collapsing one row and opening another.
    await page.getByTestId('activity-row').nth(0).click();
    await expect(page.getByTestId('activity-details')).toHaveCount(0);
    await page.getByTestId('activity-row-toggle').nth(1).click();

    await expect(details.getByTestId('activity-error-code')).toHaveText('CONFLICT');
    await expect(details.getByTestId('activity-error-message')).toHaveText('Appointment is already cancelled');
    await expect(details.getByTestId('activity-validation-field')).toHaveCount(0);
    // Details that are not a failed check are shown as they came.
    await expect(details.getByTestId('activity-error-details')).toContainText('CANCELLED');
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-conflict');

    // A success has no error to show — only its requestId.
    await page.getByTestId('activity-row-toggle').nth(1).click();
    await page.getByTestId('activity-row-toggle').nth(2).click();
    await expect(details.getByTestId('activity-error-code')).toHaveCount(0);
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-ok');
  });

  test('expands a row into the body the app sent and the ids of its address, each leading to its screen where the panel has one', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          service: 'salon-api',
          route: 'PATCH /salon/masters/{masterId}/services/{serviceId}',
          pathParams: { masterId: 'iryna', serviceId: 'svc-cut' },
          actor: { id: 'owner-1', role: 'salon', name: 'Ion Popa' },
          salonId: 'salon-2',
          masterId: 'iryna',
          place: { type: 'salon', id: 'salon-2', name: 'Studio Botanica' },
          requestBody: { price: 450, durationMinutes: 60, phone: '[REDACTED]', note: 'Нова ціна' },
        }),
        entry({
          activityId: 'act-2',
          outcome: 'rejected',
          status: 409,
          error: { code: 'CONFLICT', message: 'Appointment is already cancelled' },
          requestBody: '{"reason":"Не зможу прийти, перенесіть, будь ласка, на',
          requestBodyTruncated: true,
        }),
        entry({
          activityId: 'act-3',
          route: 'PATCH /client/notifications/{notificationId}/read',
          pathParams: { notificationId: 'n-1' },
        }),
        entry({ activityId: 'act-4', route: 'POST /client/appointments', pathParams: {} }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    const details = page.getByTestId('activity-details');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);

    await toggle(0).click();

    // The ids of the address, worded: a Майстер to his card inside the Салон, a service to the
    // Копії it is one of.
    const ids = details.getByTestId('activity-path-id');
    await expect(ids).toHaveCount(2);
    await expect(ids.nth(0)).toContainText('Майстер');
    await expect(ids.nth(0).getByRole('link')).toHaveText('iryna');
    await expect(ids.nth(0).getByRole('link')).toHaveAttribute(
      'href',
      '/salons/salon-2/masters/iryna',
    );
    await expect(ids.nth(1)).toContainText('Послуга');
    await expect(ids.nth(1).getByRole('link')).toHaveText('svc-cut');
    await expect(ids.nth(1).getByRole('link')).toHaveAttribute(
      'href',
      '/salons/salon-2/masters/iryna/services',
    );
    // The body, readable — one field a line — with what the backend redacted shown as redacted.
    const body = details.getByTestId('activity-request-body');
    await expect(body).toContainText('"price": 450');
    await expect(body).toContainText('"phone": "[REDACTED]"');
    await expect(body).toContainText('"note": "Нова ціна"');
    expect((await body.textContent())?.split('\n').length).toBeGreaterThan(4);
    await expect(details.getByTestId('activity-request-body-truncated')).toHaveCount(0);

    // A body cut at 4 KB: the text it was cut to, marked so; a Запис has no screen to lead to.
    await toggle(0).click();
    await toggle(1).click();
    await expect(details.getByTestId('activity-request-body')).toHaveText(
      '{"reason":"Не зможу прийти, перенесіть, будь ласка, на',
    );
    await expect(details.getByTestId('activity-request-body-truncated')).toHaveText('обрізано');
    await expect(ids).toHaveCount(1);
    await expect(ids.nth(0)).toContainText('Запис');
    await expect(ids.nth(0)).toContainText('appt-1');
    await expect(ids.nth(0).getByRole('link')).toHaveCount(0);

    // An id the panel does not word is shown by the name the address gave it; no body, no body shown.
    await toggle(1).click();
    await toggle(2).click();
    await expect(ids).toHaveCount(1);
    await expect(ids.nth(0)).toContainText('notificationId');
    await expect(ids.nth(0)).toContainText('n-1');
    await expect(ids.nth(0).getByRole('link')).toHaveCount(0);
    await expect(details.getByTestId('activity-request-body')).toHaveCount(0);

    // An address without ids names none.
    await toggle(2).click();
    await toggle(3).click();
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-1');
    await expect(details.getByTestId('activity-path-ids')).toHaveCount(0);
  });

  test('leads the id of a Власник-майстер to his card inside the Салон, and one refused with 404 to the card of a Незалежний майстер', async ({
    page,
    mockBackend,
  }) => {
    // One id for the Власник and his Основний салон; he has no card of a Незалежний майстер.
    const OWNER = '8364e8b2-e081-7036-9846-f43abbcad043';
    const STRANGER = '5b1f0c9e-2d47-4c1a-8f36-7e90a2d4c611';
    const hoursOf = (masterId: string, overrides: Record<string, unknown> = {}) =>
      entry({
        service: 'salon-api',
        route: 'PUT /salon/masters/{masterId}/hours',
        pathParams: { masterId },
        actor: { id: OWNER, role: 'salon', name: 'Ana Rusu' },
        salonId: OWNER,
        masterId,
        place: { type: 'salon', id: OWNER, name: 'Beauty Lab' },
        ...overrides,
      });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        hoursOf(OWNER),
        hoursOf(STRANGER, {
          activityId: 'act-2',
          outcome: 'rejected',
          status: 404,
          error: { code: 'NOT_FOUND', message: 'Master not found' },
        }),
      ]),
      [`GET /admin/masters/${OWNER}`]: apiError(404, 'NOT_FOUND'),
      [`GET /admin/salons/${OWNER}`]: apiOk({
        salonId: OWNER,
        name: 'Beauty Lab',
        owner: { ownerId: OWNER, name: 'Ana Rusu', email: 'ana@beautylab.md' },
        timezone: 'Europe/Chisinau',
        status: 'active',
        shortLinks: { random: null, handle: null },
        createdAt: '2026-01-10T22:30:00.000Z',
        updatedAt: '2026-05-02T11:30:00.000Z',
      }),
      [`GET /admin/salons/${OWNER}/masters/${OWNER}`]: apiOk({
        masterId: OWNER,
        isOwner: true,
        masterName: 'Ana Rusu',
        masterAvatar: '',
        email: 'ana@beautylab.md',
        specialization: 'barber',
        status: 'ACTIVE',
        commissionPercent: 0,
        bookingForwardDays: 30,
        rating: 0,
        reviewCount: 0,
        joinedAt: '2026-01-10T22:30:00.000Z',
        updatedAt: null,
      }),
    });
    await signIn(page, ADMIN, '/activity-log');
    const id = page.getByTestId('activity-details').getByTestId('activity-path-id');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);

    await toggle(1).click();
    await expect(id).toHaveCount(1);
    await expect(id.getByRole('link')).toHaveAttribute('href', `/independent-masters/${STRANGER}`);

    await toggle(1).click();
    await toggle(0).click();
    await expect(id.getByRole('link')).toHaveText(OWNER);
    await id.getByRole('link').click();

    await expect(page).toHaveURL(new RegExp(`/salons/${OWNER}/masters/${OWNER}/profile$`));
    await expect(page.getByTestId('card-title')).toHaveText('Ana Rusu');
  });

  test('names the Майстер an entry in a Салон is about: under its Місце, and beside his id, with the Салон, in its details', async ({
    page,
    mockBackend,
  }) => {
    const SALON = '8364e8b2-e081-7036-9846-f43abbcad043';
    const MASTER = 'd3d4f862-c061-7080-4b9f-eb67d4fbe19b';
    /** The Адміністратор платформи changed a Майстер салону; whom, the entry names as it is told to. */
    const changeOf = (
      masterId: string,
      activityId: string,
      targetName: { name?: string | null },
      overrides: Record<string, unknown>,
    ) =>
      entry({
        activityId,
        service: 'admin-api',
        route: 'PATCH /admin/salons/{salonId}/masters/{masterId}',
        pathParams: { masterId, salonId: SALON },
        actor: { id: 'admin-sub', role: 'admin', name: ADMIN.email },
        salonId: SALON,
        masterId,
        place: { type: 'salon', id: SALON, name: 'Beauty Lab' },
        effects: [
          {
            kind: 'audit',
            auditId: `audit-${activityId}`,
            target: { type: 'master', id: masterId, ...targetName },
            salonId: SALON,
            action: 'salon.master.update',
          },
        ],
        ...overrides,
      });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        changeOf(
          MASTER,
          'act-1',
          { name: 'Ion Popa' },
          { master: { id: MASTER, name: 'Ion Popa' } },
        ),
        // A Власник-майстер and his Основний салон: one id, two names.
        changeOf(SALON, 'act-2', { name: 'Ana Rusu' }, { master: { id: SALON, name: 'Ana Rusu' } }),
        // Nothing names them any more.
        changeOf(
          MASTER,
          'act-3',
          { name: null },
          {
            master: { id: MASTER, name: null },
            place: { type: 'salon', id: SALON, name: null },
          },
        ),
        // An admin-api from before the Майстер was named.
        changeOf(MASTER, 'act-4', {}, {}),
        // A Незалежний майстер is his own Місце.
        entry({
          activityId: 'act-5',
          service: 'master-api',
          route: 'PUT /master/{masterId}/hours',
          pathParams: { masterId: MASTER },
          masterId: MASTER,
          place: { type: 'master', id: MASTER, name: 'Nina Lupu' },
          master: null,
        }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    const place = (row: number) =>
      page.getByTestId('activity-row').nth(row).getByTestId('activity-place');
    const details = page.getByTestId('activity-details');
    const id = (kind: string) => details.getByTestId('activity-path-id').filter({ hasText: kind });
    const effect = details.getByTestId('activity-effect');
    /** Opens a row; its details are the only ones open. */
    const open = async (row: number) => {
      await page.getByTestId('activity-row-toggle').nth(row).click();
      await expect(details).toHaveCount(1);
    };
    const close = async (row: number) => {
      await page.getByTestId('activity-row-toggle').nth(row).click();
      await expect(details).toHaveCount(0);
    };

    // The closed rows tell the майстри of one Салон apart.
    await expect(place(0)).toHaveText(/^\s*Beauty Lab\s*Салон · Ion Popa\s*$/);
    await expect(place(1)).toHaveText(/^\s*Beauty Lab\s*Салон · Ana Rusu\s*$/);
    await expect(place(2)).toHaveText(new RegExp(`^\\s*${SALON}\\s*Салон\\s*$`));
    await expect(place(3)).toHaveText(/^\s*Beauty Lab\s*Салон\s*$/);
    await expect(place(4)).toHaveText(/^\s*Nina Lupu\s*Майстер\s*$/);

    await open(0);
    const masterCard = `/salons/${SALON}/masters/${MASTER}`;
    await expect(id('Майстер').getByRole('link')).toHaveText('Ion Popa');
    await expect(id('Майстер').getByRole('link')).toHaveAttribute('href', masterCard);
    await expect(id('Майстер').getByTestId('activity-id')).toHaveText(MASTER);
    await expect(id('Салон').getByRole('link')).toHaveText('Beauty Lab');
    await expect(id('Салон').getByRole('link')).toHaveAttribute('href', `/salons/${SALON}`);
    await expect(id('Салон').getByTestId('activity-id')).toHaveText(SALON);
    await expect(effect.getByTestId('activity-effect-target')).toHaveText('Ion Popa');
    await expect(effect.getByTestId('activity-effect-target')).toHaveAttribute('href', masterCard);
    await expect(effect.getByTestId('activity-id')).toHaveText(MASTER);
    await expect(effect.getByTestId('activity-effect-history')).toHaveAttribute(
      'href',
      `${masterCard}/history?entry=audit-act-1`,
    );
    // The id can be selected, to be copied: it is text beside the link, not the link.
    for (const shown of [id('Майстер'), effect]) {
      await shown.getByTestId('activity-id').selectText();
      expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe(MASTER);
    }
    await close(0);

    await open(1);
    await expect(id('Майстер').getByRole('link')).toHaveText('Ana Rusu');
    await expect(id('Майстер').getByTestId('activity-id')).toHaveText(SALON);
    await expect(id('Салон').getByRole('link')).toHaveText('Beauty Lab');
    await expect(id('Салон').getByTestId('activity-id')).toHaveText(SALON);
    await expect(effect.getByTestId('activity-effect-target')).toHaveText('Ana Rusu');
    await close(1);

    // Without a name the id is all there is, and leads where the name would.
    await open(2);
    await expect(id('Майстер').getByRole('link')).toHaveText(MASTER);
    await expect(id('Майстер').getByRole('link')).toHaveAttribute('href', masterCard);
    await expect(id('Салон').getByRole('link')).toHaveText(SALON);
    await expect(effect).toContainText(MASTER);
    await expect(effect.getByRole('link')).toHaveText('Відкрити «Історію»');
    await expect(details.getByTestId('activity-id')).toHaveCount(0);
    await close(2);

    await open(3);
    await expect(id('Майстер').getByRole('link')).toHaveText(MASTER);
    await expect(id('Салон').getByRole('link')).toHaveText('Beauty Lab');
    await expect(effect).toContainText(MASTER);
    await expect(effect.getByRole('link')).toHaveText('Відкрити «Історію»');
    await close(3);

    await open(4);
    await expect(id('Майстер').getByRole('link')).toHaveText('Nina Lupu');
    await expect(id('Майстер').getByRole('link')).toHaveAttribute(
      'href',
      `/independent-masters/${MASTER}`,
    );
    await expect(id('Майстер').getByTestId('activity-id')).toHaveText(MASTER);
  });

  test('expands a row into the app, version and platform the request came from, and names none the app did not name', async ({
    page,
    mockBackend,
  }) => {
    const api = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({ client: { app: 'client', version: '1.3.0', platform: 'ios' } }),
        entry({
          activityId: 'act-2',
          service: 'salon-api',
          client: { app: 'salon', version: '1.2.0', platform: 'android' },
        }),
        entry({
          activityId: 'act-3',
          service: 'admin-api',
          client: { app: 'admin', version: '0.4.0', platform: 'web' },
        }),
        entry({ activityId: 'act-4' }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    const details = page.getByTestId('activity-details');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);

    await toggle(0).click();
    await expect(details.getByTestId('activity-client-app')).toHaveText('Клієнтський застосунок');
    await expect(details.getByTestId('activity-client-version')).toHaveText('1.3.0');
    await expect(details.getByTestId('activity-client-platform')).toHaveText('iOS');

    await toggle(0).click();
    await toggle(1).click();
    await expect(details.getByTestId('activity-client-app')).toHaveText('Бізнес-застосунок');
    await expect(details.getByTestId('activity-client-version')).toHaveText('1.2.0');
    await expect(details.getByTestId('activity-client-platform')).toHaveText('Android');

    await toggle(1).click();
    await toggle(2).click();
    await expect(details.getByTestId('activity-client-app')).toHaveText('Адмінка');
    await expect(details.getByTestId('activity-client-version')).toHaveText('0.4.0');
    await expect(details.getByTestId('activity-client-platform')).toHaveText('веб');

    // An older build — or no BookMe app at all — named none: the details say nothing of one.
    await toggle(2).click();
    await toggle(3).click();
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-1');
    await expect(details.getByTestId('activity-client')).toHaveCount(0);

    // And the panel names itself on every call to admin-api, as the backend keeps it.
    expect(api.clientHeaders.length).toBeGreaterThan(0);
    for (const header of api.clientHeaders) {
      expect(header).toMatch(/^admin\/\d+\.\d+\.\d+\S* \(web\)$/);
    }
  });

  test('expands a row into the service and the stage that wrote it, in words and by their own names, and as they came once unknown', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          service: 'salon-api',
          stage: 'staging',
          route: 'POST /salon/appointments',
          pathParams: {},
        }),
        entry({ activityId: 'act-2', service: 'client-api', stage: 'dev' }),
        entry({
          activityId: 'act-3',
          service: 'cognito',
          stage: 'staging',
          route: 'auth.code-sent',
          triggerSource: 'CustomMessage_ForgotPassword',
          emailDomain: 'example.com',
          pathParams: {},
        }),
        // Neither the service nor the stage is one the panel knows.
        entry({ activityId: 'act-4', service: 'partner-api', stage: 'preview' }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    const details = page.getByTestId('activity-details');
    const service = details.getByTestId('activity-service');
    const label = details.locator('dt:has(+ [data-testid="activity-service"])');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);

    await toggle(0).click();
    await expect(label).toHaveText('Сервіс');
    await expect(service).toHaveText('Бізнес-застосунок: Салон salon-api · staging');

    await toggle(0).click();
    await toggle(1).click();
    await expect(service).toHaveText('Клієнтський застосунок client-api · dev');

    await toggle(1).click();
    await toggle(2).click();
    await expect(service).toHaveText('Реєстрація й коди cognito · staging');

    await toggle(2).click();
    await toggle(3).click();
    await expect(service).toHaveText('partner-api · preview');

    // In Romanian the filter's «Serviciu» is also the word for a послуга: here it says which.
    for (const { code, name, words } of [
      { code: 'ru', name: 'Сервис', words: 'Бизнес-приложение: Салон' },
      { code: 'ro', name: 'Serviciu tehnic', words: 'Aplicația business: Salon' },
    ]) {
      await page.evaluate((it) => localStorage.setItem('bookme.admin.language', it), code);
      await page.reload();
      await toggle(0).click();
      await expect(label).toHaveText(name);
      await expect(service).toHaveText(`${words} salon-api · staging`);
    }
  });

  test('expands a row into what the request caused: each push, SMS and email, whom it went to and whether it did, and the Журнал дій row it wrote', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          route: 'POST /client/appointments',
          pathParams: {},
          status: 201,
          effects: [
            { kind: 'push', recipient: { id: 'owner-1', role: 'salon' }, result: 'sent' },
            {
              kind: 'push',
              recipient: { id: 'owner-1', role: 'salon' },
              result: 'invalid-token',
              code: 'UNREGISTERED',
            },
            { kind: 'sms', recipient: null, result: 'failed', code: 'rate-limited' },
            { kind: 'email', recipient: { id: 'iryna', role: 'master' }, result: 'sent' },
          ],
          effectsOmitted: 3,
        }),
        entry({
          activityId: 'act-2',
          // 00:30 on 22 September in Chișinău — the 21st in UTC.
          createdAt: '2026-09-21T21:30:00.000Z',
          service: 'admin-api',
          route: 'POST /admin/salons/{salonId}/block',
          pathParams: { salonId: 'salon-1' },
          actor: { id: 'admin-sub', role: 'admin', name: ADMIN.email },
          effects: [
            {
              kind: 'audit',
              auditId: 'audit-1',
              target: { type: 'salon', id: 'salon-1' },
              salonId: 'salon-1',
              action: 'salon.block',
            },
            { kind: 'push', recipient: { id: 'salon-1', role: 'salon' }, result: 'sent' },
          ],
        }),
        entry({
          activityId: 'act-3',
          createdAt: '2026-09-21T21:30:00.000Z',
          service: 'admin-api',
          route: 'PATCH /admin/salons/{salonId}/masters/{masterId}',
          pathParams: { salonId: 'salon-1', masterId: 'iryna' },
          actor: { id: 'admin-sub', role: 'admin', name: ADMIN.email },
          effects: [
            {
              kind: 'audit',
              auditId: 'audit-2',
              target: { type: 'master', id: 'iryna' },
              salonId: 'salon-1',
              action: 'salon.master.update',
            },
          ],
        }),
        entry({
          activityId: 'act-4',
          createdAt: '2026-09-21T21:30:00.000Z',
          service: 'admin-api',
          route: 'PUT /admin/settings/ukrainian-phones',
          pathParams: {},
          actor: { id: 'admin-sub', role: 'admin', name: ADMIN.email },
          effects: [
            {
              kind: 'audit',
              auditId: 'audit-3',
              target: { type: 'platform', id: 'settings' },
              salonId: null,
              action: 'platform.ukrainian_phones.update',
            },
          ],
        }),
        // An entry from before effects were kept, as an older admin-api serves it.
        entry({ activityId: 'act-5' }),
      ]),
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/activity-log');
    const details = page.getByTestId('activity-details');
    const effects = details.getByTestId('activity-effect');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);

    await toggle(0).click();

    // One line a try: the channel, the account told — linked to its card — and how it ended.
    await expect(effects).toHaveCount(4);
    await expect(effects.nth(0).getByTestId('activity-effect-kind')).toHaveText('Push');
    await expect(effects.nth(0).getByTestId('activity-effect-recipient')).toContainText('Власник салону');
    await expect(effects.nth(0).getByRole('link')).toHaveText('owner-1');
    await expect(effects.nth(0).getByRole('link')).toHaveAttribute('href', '/salons/owner-1');
    await expect(effects.nth(0).getByTestId('activity-effect-result')).toHaveText('Надіслано');
    await expect(effects.nth(0).getByTestId('activity-effect-code')).toHaveCount(0);
    // A token FCM no longer knows, apart from a push that went.
    await expect(effects.nth(1).getByTestId('activity-effect-result')).toHaveText('Недійсний токен');
    await expect(effects.nth(1).getByTestId('activity-effect-code')).toHaveText('UNREGISTERED');
    // An SMS to a number no account holds, and why it did not go.
    await expect(effects.nth(2).getByTestId('activity-effect-kind')).toHaveText('SMS');
    await expect(effects.nth(2).getByTestId('activity-effect-recipient')).toHaveText('без акаунта');
    await expect(effects.nth(2).getByTestId('activity-effect-result')).toHaveText('Не надіслано');
    await expect(effects.nth(2).getByTestId('activity-effect-code')).toHaveText('rate-limited');
    await expect(effects.nth(3).getByTestId('activity-effect-kind')).toHaveText('Email');
    await expect(effects.nth(3).getByRole('link')).toHaveAttribute('href', '/independent-masters/iryna');
    // What the entry counts rather than lists.
    await expect(details.getByTestId('activity-effects-omitted')).toContainText('3');

    // An action of the Адміністратор платформи: its Журнал дій row, leading to the «Історія» of its card.
    await toggle(0).click();
    await toggle(1).click();
    await expect(effects).toHaveCount(2);
    await expect(effects.nth(0).getByTestId('activity-effect-kind')).toHaveText('Журнал дій');
    await expect(effects.nth(0)).toContainText('Блокування Салону');
    const history = effects.nth(0).getByTestId('activity-effect-history');
    await expect(history).toHaveText('Відкрити «Історію»');
    await expect(history).toHaveAttribute('href', '/salons/salon-1/history?entry=audit-1');
    await expect(details.getByTestId('activity-effects-omitted')).toHaveCount(0);

    // A Майстер салону's is on his card inside the Салон.
    await toggle(1).click();
    await toggle(2).click();
    await expect(effects).toHaveCount(1);
    await expect(history).toHaveText('Відкрити «Історію»');
    await expect(history).toHaveAttribute(
      'href',
      '/salons/salon-1/masters/iryna/history?entry=audit-2',
    );

    // The platform's settings have no card: the row is found in the Журнал дій instead.
    await toggle(2).click();
    await toggle(3).click();
    await expect(history).toHaveText('Відкрити в Журналі дій');
    await history.click();
    await expect(page).toHaveURL(
      /\/audit-log\?from=2026-09-22&to=2026-09-23&targetType=platform&action=platform\.ukrainian_phones\.update&entry=audit-3$/,
    );

    await page.goBack();
    await toggle(4).click();
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-1');
    await expect(details.getByTestId('activity-effects')).toHaveCount(0);
  });

  test('words a push not sent to a deleted account, and why, in the language of the interface', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          effects: [
            {
              kind: 'push',
              recipient: { id: 'client-1', role: 'client' },
              result: 'skipped',
              code: 'recipient-deleted',
            },
            {
              kind: 'push',
              recipient: { id: 'owner-1', role: 'salon' },
              result: 'invalid-token',
              code: 'UNREGISTERED',
            },
          ],
        }),
      ]),
    });
    await signIn(page, ADMIN, '/activity-log');
    await page.getByTestId('activity-row-toggle').click();
    const result = page.getByTestId('activity-effect-result');
    const code = page.getByTestId('activity-effect-code');

    await expect(result).toHaveText(['Пропущено', 'Недійсний токен']);
    await expect(code).toHaveText(['акаунт видалено', 'UNREGISTERED']);
    // Words stand in the ordinary type; what FCM, the SMS gateway or SES said, in the code's.
    await expect(code.nth(0)).not.toHaveClass(/font-mono/);
    await expect(code.nth(1)).toHaveClass(/font-mono/);

    await chooseLanguage(page, 'Русский');
    await expect(result.nth(0)).toHaveText('Пропущено');
    await expect(code).toHaveText(['аккаунт удалён', 'UNREGISTERED']);

    await chooseLanguage(page, 'Română');
    await expect(result.nth(0)).toHaveText('Omis');
    await expect(code).toHaveText(['cont șters', 'UNREGISTERED']);
  });

  test('expands a row into its trace and its event in Sentry, each where the entry has one, opening in a new tab', async ({
    page,
    context,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: pageOf([
        entry({
          outcome: 'failed',
          status: 500,
          error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' },
          traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
          sentryEventId: 'd3b07384d113edec49eaa6238ad5ff00',
        }),
        entry({ activityId: 'act-2', traceId: '0af7651916cd43dd8448eb211c80319c' }),
        entry({
          activityId: 'act-3',
          outcome: 'failed',
          status: 500,
          error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' },
          sentryEventId: '9e107d9d372bb6826bd81d3542a419d6',
        }),
        entry({ activityId: 'act-4' }),
      ]),
    });
    await answerSentryPages(context);
    await signIn(page, ADMIN, '/activity-log');
    const details = page.getByTestId('activity-details');
    const toggle = (row: number) => page.getByTestId('activity-row-toggle').nth(row);
    const trace = details.getByTestId('activity-sentry-trace');
    const event = details.getByTestId('activity-sentry-event');

    // A failure: the issues of its trace, and its own event — across every project, over 90 days.
    await toggle(0).click();
    await expect(trace).toHaveText('Траса в Sentry');
    await expect(trace).toHaveAttribute(
      'href',
      `${SENTRY_ORG}/issues/?project=-1&statsPeriod=90d&query=trace%3A4bf92f3577b34da6a3ce929d0e0e4736`,
    );
    await expect(event).toHaveText('Подія в Sentry');
    await expect(event).toHaveAttribute(
      'href',
      `${SENTRY_ORG}/issues/?project=-1&statsPeriod=90d&query=d3b07384d113edec49eaa6238ad5ff00`,
    );
    for (const link of [trace, event]) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
    }

    const [sentryTab] = await Promise.all([context.waitForEvent('page'), event.click()]);
    await expect(sentryTab).toHaveURL(
      `${SENTRY_ORG}/issues/?project=-1&statsPeriod=90d&query=d3b07384d113edec49eaa6238ad5ff00`,
    );
    await sentryTab.close();
    await expect(page).toHaveURL(/\/activity-log$/);

    // A request that did not fail has a trace, but no event.
    await toggle(0).click();
    await toggle(1).click();
    await expect(trace).toHaveAttribute(
      'href',
      `${SENTRY_ORG}/issues/?project=-1&statsPeriod=90d&query=trace%3A0af7651916cd43dd8448eb211c80319c`,
    );
    await expect(event).toHaveCount(0);

    // A failure of a request that came with no trace has its event alone.
    await toggle(1).click();
    await toggle(2).click();
    await expect(event).toHaveAttribute(
      'href',
      `${SENTRY_ORG}/issues/?project=-1&statsPeriod=90d&query=9e107d9d372bb6826bd81d3542a419d6`,
    );
    await expect(trace).toHaveCount(0);

    // Neither a trace nor a failure: nowhere into Sentry to lead.
    await toggle(2).click();
    await toggle(3).click();
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-1');
    await expect(details.getByTestId('activity-sentry')).toHaveCount(0);
  });

  test('says when it is loading, when it could not load, and when there is nothing', async ({
    page,
    mockBackend,
  }) => {
    let refuse = true;
    const first = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    let calls = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [ACTIVITY]: () => {
        calls += 1;
        if (calls === 1) {
          return first.respond();
        }
        return refuse ? apiError(500, 'INTERNAL_SERVER_ERROR') : pageOf([]);
      },
    });
    await signIn(page, ADMIN, '/activity-log');

    await first.requested;
    await expect(page.getByTestId('activity-loading')).toBeVisible();
    await first.release();

    await expect(page.getByTestId('activity-failed')).toBeVisible();
    await expect(page.getByTestId('activity-loading')).toHaveCount(0);

    refuse = false;
    await page.getByTestId('activity-refresh').click();

    await expect(page.getByTestId('activity-empty')).toBeVisible();
    await expect(page.getByTestId('activity-failed')).toHaveCount(0);
  });
});

for (const { code } of LANGUAGES) {
  test(`no «Дія» moves the Журнал активності under its filters, in ${code}`, async ({
    page,
    mockBackend,
  }) => {
    await page.addInitScript((it) => localStorage.setItem('bookme.admin.language', it), code);
    await mockBackend(ADMIN, { 'GET /admin/me': ME, [ACTIVITY]: pageOf([entry()]) });
    await signIn(page, ADMIN, '/activity-log');
    await expect(page.getByTestId('activity-row')).toHaveCount(1);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/activity-log');
      await expect(page.getByTestId('activity-row')).toHaveCount(1);
      await expectSteadyFilter(
        page.getByTestId('activity-filter-route'),
        page.locator('.content-filters').last(),
      );
    }
  });
}
