import type { Page, Request } from '@playwright/test';
import { environment } from '../src/environments/environment.e2e';
import { apiError, apiOk, holdResponse, type MockResponse } from './fixtures/api-mock';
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
import { answerRenewal } from './fixtures/cognito-mock';
import { loseFiles } from './fixtures/lost-files';
import {
  exceptionOf,
  installSentryIngest,
  mechanismOf,
  SENTRY_E2E_URL,
  type SentryIngest,
} from './fixtures/sentry-ingest';
import { expireToken, forgetTokens } from './fixtures/stored-session';

/** The `sub` of the mocked pool's ID token, which `GET /admin/me` answers as `adminId` too. */
const ADMIN_SUB = 'e2e-user-sub';
const ME = apiOk({ adminId: ADMIN_SUB, email: ADMIN.email });
const SERVER_ERROR = apiError(500, 'INTERNAL_SERVER_ERROR', 'Internal server error');
const BASIC_STATS = `${environment.adminApiUrl}/admin/stats/basic**`;

/** Answers in turn, the last one for every call after. */
function inTurn(...responses: MockResponse[]): () => MockResponse {
  let call = 0;
  return () => responses[Math.min(call++, responses.length - 1)];
}

/** Every request the page sends, to read the trace headers it carried. */
function recordRequests(page: Page): Request[] {
  const requests: Request[] = [];
  page.on('request', (request) => requests.push(request));
  return requests;
}

const goesToAdminApi = (request: Request): boolean =>
  request.url().startsWith(`${environment.adminApiUrl}/`);
const goesToCognito = (request: Request): boolean =>
  new URL(request.url()).host.startsWith('cognito-idp.');
const isEnvelope = (request: Request): boolean => /\/api\/\d+\/envelope\//.test(request.url());

/** An error of the page itself: its event carries everything the admin did since the page loaded. */
async function throwInPage(page: Page, message: string): Promise<void> {
  await page.evaluate((text) => {
    setTimeout(() => {
      throw new Error(text);
    });
  }, message);
}

test.describe('without a DSN', () => {
  test('nothing is reported, and no trace goes out with a request', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': SERVER_ERROR,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    const requests = recordRequests(page);

    await signIn(page, ADMIN);
    await expect(page.getByTestId('toast')).toContainText('Помилка на сервері. Спробуйте пізніше.');

    const toAdminApi = requests.filter(goesToAdminApi);
    expect(toAdminApi.length).toBeGreaterThan(0);
    for (const request of toAdminApi) {
      expect(request.headers()['sentry-trace'], request.url()).toBeUndefined();
      expect(request.headers()['baggage'], request.url()).toBeUndefined();
    }
    expect(requests.filter(isEnvelope).map((request) => request.url())).toEqual([]);
  });
});

test.describe('with a DSN', () => {
  test.use({ baseURL: SENTRY_E2E_URL });

  test('a 5xx and a request that got no answer are events of the admin; a 4xx is not', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': inTurn(apiError(404, 'NOT_FOUND', 'Not found'), SERVER_ERROR),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });
    const requests = recordRequests(page);

    await signIn(page, ADMIN);
    await expect(page.getByTestId('toast')).toContainText('Не знайдено.');
    await expect.poll(() => ingest.transactions).toContain('/login/');

    await page.getByTestId('dashboard-refresh').click();
    // The 404 came first: had it been reported, its event would stand here before the 500's.
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual(['ApiError: Internal server error']);
    const [serverError] = ingest.events;
    expect(serverError?.user?.id).toBe(ADMIN_SUB);
    expect(serverError?.environment).toBe('dev');
    expect(serverError?.tags).toEqual(
      expect.objectContaining({ 'http.status_code': '500', 'error.code': 'INTERNAL_SERVER_ERROR' }),
    );

    await page.route(BASIC_STATS, (route) => route.abort('internetdisconnected'));
    await page.getByTestId('dashboard-refresh').click();
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual(['ApiError: Internal server error', 'ApiError: Network error']);
    expect(ingest.events[1]?.tags).toEqual(
      expect.objectContaining({ 'http.status_code': '0', 'error.code': 'NETWORK_ERROR' }),
    );
    expect(ingest.events[1]?.user?.id).toBe(ADMIN_SUB);

    // The trace goes on into admin-api, whose CORS lets it through, and nowhere else.
    const toAdminApi = requests.filter(goesToAdminApi);
    expect(toAdminApi.length).toBeGreaterThan(0);
    for (const request of toAdminApi) {
      const trace = request.headers()['sentry-trace'];
      expect(trace, request.url()).toMatch(/^[0-9a-f]{32}-[0-9a-f]{16}/);
      expect(request.headers()['baggage'], request.url()).toContain('sentry-environment=dev');
    }
    const toCognito = requests.filter(goesToCognito);
    expect(toCognito.length).toBeGreaterThan(0);
    for (const request of toCognito) {
      expect(request.headers()['sentry-trace'], request.url()).toBeUndefined();
    }
  });

  test('a GET /admin/me that fails is reported as the admin’s all the same', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    const me = holdResponse(SERVER_ERROR);
    await mockBackend(ADMIN, {
      'GET /admin/me': me.respond,
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);
    await me.requested;
    await expect.poll(() => ingest.transactions).toContain('/login/');
    await me.release();

    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual(['ApiError: Internal server error']);
    expect(ingest.events[0]?.user?.id).toBe(ADMIN_SUB);
  });

  test('a panel opened while Cognito cannot be asked reports as the admin’s, also afterwards', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    let online = true;
    await answerRenewal(context, () => (online ? 'usual' : 'offline'));
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('audit-empty')).toBeVisible();

    await expireToken(page);
    online = false;
    await page.reload();
    // Of the two requests the list's is the last to give up: none is under way after it.
    await expect(page.getByTestId('audit-failed')).toBeVisible();
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toContain('ApiError: Session not renewed: NetworkError');
    expect(ingest.events[0].tags).toEqual(
      expect.objectContaining({ 'http.status_code': '0', 'error.code': 'NETWORK_ERROR' }),
    );

    // The guard runs once per entry, so nothing marks the tab anew when the line is back.
    online = true;
    await page.getByTestId('audit-refresh').click();
    await expect(page.getByTestId('audit-empty')).toBeVisible();
    await throwInPage(page, 'thrown after the outage');
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toContain('Error: thrown after the outage');
    expect(new Set(ingest.events.map(({ user }) => user?.id))).toEqual(new Set([ADMIN_SUB]));
  });

  test('an error a screen throws is the admin’s event; after signing out, nobody’s', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/stats/basic': inTurn(
        EMPTY_STATS,
        // A shape the dashboard cannot draw: reading `salons.total` throws inside the screen.
        apiOk({ ...(EMPTY_STATS.body as { data: object }).data, salons: null }),
      ),
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
    });

    await signIn(page, ADMIN);
    await expect(page.getByTestId('tile-salons-total')).toBeVisible();
    await expect.poll(() => ingest.transactions).toContain('/login/');
    expect(ingest.events).toEqual([]);

    await page.getByTestId('dashboard-refresh').click();
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual([expect.stringMatching(/^TypeError: .*'total'/)]);
    const [screenError] = ingest.events;
    expect(mechanismOf(screenError)).toBe('auto.function.angular.error_handler');
    expect(screenError?.user?.id).toBe(ADMIN_SUB);

    await page.getByTestId('sign-out').click();
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(() => ingest.transactions).toContain('/dashboard/');
    const seen = ingest.events.length;
    await throwInPage(page, 'thrown after signing out');

    await expect
      .poll(() => ingest.events.slice(seen).map(exceptionOf))
      .toEqual(['Error: thrown after signing out']);
    expect(ingest.events[seen]?.user?.id).toBeUndefined();
  });

  test('a page whose file does not load is reported once, also after an accepted code', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    const notLoaded = expect.stringMatching(/^TypeError: /);
    await page.goto('/audit-log');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect.poll(() => ingest.transactions).toContain('/login/');
    const files = await loseFiles(page, { after: 'app-root > *' });

    await submitPassword(page, ADMIN.email);
    await submitTotp(page, '123456');

    // The second is of the full load that follows, whose first page does not come either.
    await expect
      .poll(() => ingest.events.map(exceptionOf), 'after an accepted code')
      .toEqual([notLoaded, notLoaded]);
    expect(ingest.events.map(({ request }) => request?.url)).toEqual([
      `${SENTRY_E2E_URL}/login`,
      `${SENTRY_E2E_URL}/audit-log`,
    ]);
    expect(ingest.events.map(({ user }) => user?.id)).toEqual([ADMIN_SUB, ADMIN_SUB]);

    files.giveBack();
    await page.reload();
    await expect(page.getByTestId('audit-empty')).toBeVisible();
    await expect.poll(() => ingest.transactions).toContain('/audit-log/');
    const seen = ingest.events.length;
    await loseFiles(page, { after: 'app-shell' });
    await page.getByTestId('sidebar').getByRole('link', { name: 'Налаштування' }).click();
    await expect(page.getByTestId('toast')).toContainText('Сторінку не вдалося відкрити.');
    // Reported twice, it would stand here twice before the next error.
    await throwInPage(page, 'thrown after the click');
    await expect
      .poll(() => ingest.events.slice(seen).map(exceptionOf), 'after a click')
      .toEqual([notLoaded, 'Error: thrown after the click']);
    expect(mechanismOf(ingest.events[seen])).toBe('auto.function.angular.error_handler');
  });
});

/** A Клієнт an administrator looks for. */
const PERSON = { name: 'Maria Rusu', email: 'maria.rusu@example.com', phone: '+37360024008' };
const CLIENTS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [
    { clientId: 'c1', ...PERSON, status: 'active', createdAt: '2026-01-01T00:00:00.000Z' },
    {
      clientId: 'c2',
      name: 'Ion Popa',
      email: 'ion@example.com',
      phone: '+37369555000',
      status: 'active',
      createdAt: '2026-01-02T00:00:00.000Z',
    },
  ],
});

/**
 * Where the bodies name `PERSON`, with the text around it. It looks for the runs of letters and
 * digits in the name, the email and the phone: they read the same however an address encodes them.
 */
function mentionsOfPerson(ingest: SentryIngest): string[] {
  const { name, email, phone } = PERSON;
  const parts = `${name} ${email.split('@')[0]} ${phone}`.match(/[a-z0-9]+/gi) ?? [];
  const mention = new RegExp(`.{0,80}(?:${parts.join('|')}).{0,40}`, 'gi');
  return ingest.bodies.flatMap((body) => body.match(mention) ?? []);
}

test.describe('what the admin looks for', () => {
  test.use({ baseURL: SENTRY_E2E_URL });

  test('a phone, a name and an email in the address reach no event and no trace', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    // API Gateway's own 503 has no envelope, so its error is worded with the whole address.
    const gatewayError: MockResponse = { status: 503, body: { message: 'Service Unavailable' } };
    let gatewayDown = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients': CLIENTS,
      'GET /admin/activity': () =>
        gatewayDown ? gatewayError : apiOk({ items: [], nextCursor: null }),
    });

    await signIn(page, ADMIN, '/clients');
    await expect(page.getByTestId('client-name')).toHaveText(['Ion Popa', PERSON.name]);
    await expect.poll(() => ingest.transactions).toContain('/login/');

    await page.getByTestId('clients-search').fill(PERSON.phone);
    await expect(page).toHaveURL(/\/clients\?q=%2B37360024008$/);
    await page.getByTestId('clients-search').fill('Rusu');
    await expect(page).toHaveURL(/\/clients\?q=Rusu$/);
    await expect(page.getByTestId('client-name')).toHaveText([PERSON.name]);

    await page.getByTestId('sidebar').getByRole('link', { name: 'Журнал активності' }).click();
    const byEmail = page.waitForRequest((request) => /\?account=maria\.rusu/.test(request.url()));
    await page.getByTestId('activity-filter-account').fill(PERSON.email);
    await page.getByTestId('activity-filter-account').press('Enter');
    await byEmail;
    await expect(page).toHaveURL(/\/activity-log\?account=maria\.rusu@example\.com$/);
    await expect.poll(() => ingest.transactions).toContain('/activity-log/');

    gatewayDown = true;
    await page.getByTestId('activity-refresh').getByRole('button').click();
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual([
        `ApiError: Http failure response for ${environment.adminApiUrl}/admin/activity: 503 Service Unavailable`,
      ]);
    // The event still says which screen, which request, which status and whose session it was.
    const [failure] = ingest.events;
    expect(failure.transaction).toMatch(/^\/activity-log\/?$/);
    expect(failure.request?.url).toBe(`${SENTRY_E2E_URL}/activity-log`);
    expect(failure.contexts?.http).toEqual({
      method: 'GET',
      url: `${environment.adminApiUrl}/admin/activity`,
    });
    expect(failure.tags).toEqual(
      expect.objectContaining({ 'http.method': 'GET', 'http.status_code': '503' }),
    );
    expect(failure.user?.id).toBe(ADMIN_SUB);
    // So do the steps that led to it, the searches among them.
    expect(failure.breadcrumbs?.map(({ data }) => data)).toEqual(
      expect.arrayContaining([
        { from: '/clients', to: '/clients' },
        { from: '/activity-log', to: '/activity-log' },
        expect.objectContaining({ url: `${environment.adminApiUrl}/admin/activity` }),
      ]),
    );

    expect(mentionsOfPerson(ingest)).toEqual([]);
  });

  test('nor does a search the login page keeps to return to once the session expired', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });
    await signIn(page, ADMIN, '/clients');
    await page.getByTestId('clients-search').fill(PERSON.email);
    await expect(page).toHaveURL(/\/clients\?q=maria\.rusu@example\.com$/);
    await expect.poll(() => ingest.transactions).toContain('/login/');

    await forgetTokens(page);
    const beforeExpiry = ingest.transactions.length;
    // Followed as a link rather than typed, so the page left, search included, is the referrer.
    await page.evaluate(() => location.assign('/clients?q=Rusu'));
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fclients%3Fq%3DRusu/);
    expect(await page.evaluate(() => document.referrer)).toContain('?q=maria.rusu');
    await expect.poll(() => ingest.transactions.slice(beforeExpiry)).toContain('/login/');
    await throwInPage(page, 'thrown on the login page');
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual(['Error: thrown on the login page']);
    expect(ingest.events[0].request?.url).toBe(`${SENTRY_E2E_URL}/login`);

    expect(mentionsOfPerson(ingest)).toEqual([]);
  });

  test('a Клієнт chosen in the picker of Записи is named by no click and no interaction', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
      'GET /admin/masters': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
      'GET /admin/clients': CLIENTS,
      'GET /admin/appointments/day': apiOk({ run: null, result: null }),
      'GET /admin/appointments': apiOk({ items: [] }),
    });

    await signIn(page, ADMIN, '/appointments');
    await expect(page.getByTestId('appointments-day-never')).toBeVisible();
    await expect.poll(() => ingest.transactions).toContain('/login/');
    // The SDK reports the slowest interaction of a page. Holding the click on an option for a second
    // makes it that one, however busy the machine was while signing in.
    await page.evaluate(() =>
      addEventListener(
        'click',
        ({ target }) => {
          if ((target as Element).closest('[role="option"]')) {
            const until = performance.now() + 1_000;
            while (performance.now() < until);
          }
        },
        { capture: true },
      ),
    );

    const beforeChoice = ingest.transactions.length;
    const picker = page.getByTestId('appointments-scope-client');
    const option = page.getByRole('option', { name: PERSON.email });
    await expect(async () => {
      await picker.click({ timeout: 2_000 });
      // Beside the text: the click is then the option's own, and the option is labelled.
      await option.click({ position: { x: 3, y: 3 }, timeout: 5_000 });
      // The closed field alone: the open list has the name too.
      await expect(picker.getByRole('combobox')).toContainText(PERSON.name, { timeout: 2_000 });
    }).toPass();
    await expect(page).toHaveURL(/clientId=c1/);
    await expect.poll(() => ingest.transactions.length).toBeGreaterThan(beforeChoice);

    const optionClicked = /li[^ ]*\.p-select-option[^ ]*\[aria-label\]$/;
    await throwInPage(page, 'thrown after the choice');
    await expect
      .poll(() => ingest.events.map(exceptionOf))
      .toEqual(['Error: thrown after the choice']);
    const clicks = ingest.events[0].breadcrumbs?.filter(({ category }) => category === 'ui.click');
    expect(clicks?.map(({ message }) => message)).toContainEqual(
      expect.stringMatching(optionClicked),
    );

    // Interactions are reported once the tab is hidden, which a headless one never is.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });
    await expect.poll(() => ingest.spans).toContainEqual(expect.stringMatching(optionClicked));

    expect(mentionsOfPerson(ingest)).toEqual([]);
  });
});

test.describe('without the Sentry organisation’s address', () => {
  // The `e2e-sentry` build has a DSN and no address: links into Sentry need the address alone.
  test.use({ baseURL: SENTRY_E2E_URL });

  test('an entry and a card lead nowhere into Sentry, and read as they did', async ({
    page,
    context,
    mockBackend,
  }) => {
    const ingest = await installSentryIngest(context);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/activity': apiOk({
        items: [
          {
            activityId: 'act-1',
            createdAt: '2026-09-21T10:00:00.000Z',
            stage: 'dev',
            service: 'client-api',
            route: 'PATCH /client/appointments/{appointmentId}/cancel',
            pathParams: { appointmentId: 'appt-1' },
            actor: { id: 'c1', role: 'client', name: 'Maria Rusu' },
            claimedActorId: null,
            salonId: null,
            masterId: null,
            place: null,
            outcome: 'failed',
            status: 500,
            error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' },
            durationMs: 87,
            requestBody: null,
            requestBodyTruncated: false,
            client: null,
            requestId: 'req-1',
            traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
            sentryEventId: 'd3b07384d113edec49eaa6238ad5ff00',
          },
        ],
        nextCursor: null,
      }),
      'GET /admin/clients/c1': apiOk({
        clientId: 'c1',
        name: 'Maria Rusu',
        firstName: 'Maria',
        lastName: 'Rusu',
        email: 'maria@bookme.md',
        phone: '+37360000001',
        avatarUrl: '',
        language: 'uk',
        status: 'active',
        deletedAt: null,
        blockedAt: null,
        blockedReason: null,
        createdAt: '2026-01-10T22:30:00.000Z',
        updatedAt: null,
      }),
    });

    await signIn(page, ADMIN, '/activity-log');
    await page.getByTestId('activity-row-toggle').first().click();

    const details = page.getByTestId('activity-details');
    await expect(details.getByTestId('activity-error-code')).toHaveText('INTERNAL_SERVER_ERROR');
    await expect(details.getByTestId('activity-request-id')).toHaveText('req-1');
    await expect(details.getByTestId('activity-sentry')).toHaveCount(0);

    await page.goto('/clients/c1/activity');
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-tab-open-log')).toBeVisible();
    await expect(page.getByTestId('activity-tab-sentry-errors')).toHaveCount(0);
    // Nor did the screen or the card throw over the missing address.
    expect(ingest.events.map(exceptionOf)).toEqual([]);
  });
});
