import type { Page } from '@playwright/test';
import { apiError, apiOk, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { expectEveryAction, expectOnlyCancellation } from './fixtures/appointment-offers';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const BLOCKED = { blockedAt: '2026-09-22T08:00:00.000Z', blockedReason: 'Repeated no-shows' };

/** What admin-api answers of a Видалений Клієнт: words in place of the name, and no contacts. */
const ERASED = { name: 'Видалений клієнт', email: '', phone: '' };

/** What the panel calls one, and enough of it to find him by. */
const DELETED_NAMES = {
  uk: { name: 'Видалений клієнт', query: 'видалений' },
  ru: { name: 'Удалённый клиент', query: 'удаленный' },
  ro: { name: 'Client șters', query: 'sters' },
};

const listItem = (clientId: string, overrides: Record<string, unknown> = {}) => ({
  clientId,
  name: clientId,
  email: `${clientId}@bookme.md`,
  phone: '+37360000000',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const ITEMS = [
  listItem('c1', { name: 'Maria Rusu', createdAt: '2026-03-01T00:00:00.000Z' }),
  listItem('c2', { name: 'Ion Popa', phone: '+37369555000' }),
  listItem('c3', { name: 'Vasile Ciobanu', status: 'blocked', createdAt: '2026-02-01T00:00:00.000Z' }),
  listItem('c4', { ...ERASED, status: 'deleted' }),
];

const CLIENTS = apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: ITEMS });

const client = (overrides: Record<string, unknown> = {}) => ({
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
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

const appointment = (overrides: Record<string, unknown> = {}) => ({
  appointmentId: 'a1',
  startTime: '2026-10-05T07:00:00.000Z',
  endTime: '2026-10-05T07:45:00.000Z',
  status: 'BOOKED',
  clientName: 'Maria Rusu',
  masterId: 'm1',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  venueName: 'Beauty Lab',
  timezone: 'Europe/Chisinau',
  ...overrides,
});

/** The card of a Запис as it opens under its row — the Місце it was made in may be changed. */
const details = (row: ReturnType<typeof appointment>, overrides: Record<string, unknown> = {}) => ({
  ...row,
  updatedAt: '2026-09-20T10:00:00.000Z',
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: row.salonId ? row.venueName : null,
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  ...overrides,
});

const review = (overrides: Record<string, unknown> = {}) => ({
  reviewId: 'r1',
  appointmentId: 'a1',
  clientId: 'c1',
  clientName: 'Maria Rusu',
  masterId: 'm1',
  salonId: 's1',
  masterRating: 5,
  salonRating: 4,
  comment: 'Дуже добре',
  createdAt: '2026-09-01T10:00:00.000Z',
  hiddenAt: null,
  hiddenReason: null,
  ...overrides,
});

const rowNames = (page: Page) => page.getByTestId('client-name');

/** Picks an option of a PrimeNG select and waits for its overlay to leave. */
async function pick(page: Page, selectTestId: string, option: string): Promise<void> {
  await page.getByTestId(selectTestId).click();
  await page.getByRole('option', { name: option }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
}

/** Picks a status of his Записи, again if the list closed under the click before it took. */
async function pickStatus(page: Page, status: string): Promise<void> {
  const filter = page.getByTestId('appointments-filter-status');
  await expect(async () => {
    await filter.click({ timeout: 2_000 });
    await page.getByRole('option', { name: status }).click({ timeout: 2_000 });
    await expect(filter).toContainText(status, { timeout: 2_000 });
  }).toPass();
  await expect(page.getByRole('listbox')).toBeHidden();
}

test.describe('clients list', () => {
  test('shows every client except Deleted ones, newest first', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });

    await signIn(page, ADMIN, '/clients');

    await expect(page.getByTestId('section-title')).toHaveText('Клієнти');
    await expect(rowNames(page)).toHaveText(['Maria Rusu', 'Vasile Ciobanu', 'Ion Popa']);
    await expect(page.getByTestId('client-row').nth(1).getByTestId('client-status')).toHaveText('Заблокований');
    await expect(page.getByTestId('clients-built-at')).toHaveText(/^Оновлено \d/);
  });

  test('one named with spaces only shows «—» in the list and on his card, by a link that can be pressed', async ({
    page,
    mockBackend,
  }) => {
    const nameless = { name: '   ', email: 'nameless@bookme.md' };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients': apiOk({
        builtAt: '2026-09-20T10:00:00.000Z',
        items: [listItem('c1', nameless)],
      }),
      'GET /admin/clients/c1': apiOk(client(nameless)),
    });
    await signIn(page, ADMIN, '/clients');

    await page.getByRole('link', { name: '—', exact: true }).click();

    await expect(page.getByTestId('card-title')).toHaveText('—');
    await expect(page.getByTestId('field-name')).toHaveText('—');
    // The dialogs call him by his email, as they call one without a name.
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('nameless@bookme.md');
  });

  test('searches by name, email and phone, keeping the query in the address', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });
    await signIn(page, ADMIN, '/clients');

    await page.getByTestId('clients-search').fill('maria');
    await expect(rowNames(page)).toHaveText(['Maria Rusu']);
    await expect(page).toHaveURL(/\/clients\?q=maria$/);

    await page.getByTestId('clients-search').fill('c3@bookme');
    await expect(rowNames(page)).toHaveText(['Vasile Ciobanu']);

    await page.getByTestId('clients-search').fill('69 555');
    await expect(rowNames(page)).toHaveText(['Ion Popa']);

    await page.getByTestId('clients-search').fill('');
    await expect(rowNames(page)).toHaveCount(3);
  });

  test('filters by state; Deleted clients appear only on request, clearly marked', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });
    await signIn(page, ADMIN, '/clients');

    await pick(page, 'clients-status-filter', 'Видалений');
    await expect(rowNames(page)).toHaveText(['Видалений клієнт']);
    await expect(page.getByTestId('client-row')).toHaveAttribute('data-status', 'deleted');
    await expect(page).toHaveURL(/status=deleted/);

    await pick(page, 'clients-status-filter', 'Заблокований');
    await expect(rowNames(page)).toHaveText(['Vasile Ciobanu']);
  });

  test('in Romanian the state filter offers an «all» that fits Clienți', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });
    await signIn(page, ADMIN, '/clients');
    await expect(rowNames(page)).toHaveCount(3);

    await page.getByTestId('language-switcher').click();
    await page.getByRole('option', { name: 'Română' }).click();
    await expect(page.getByRole('listbox')).toBeHidden();

    // «Toate» are the states: the same words serve Saloane, Maeștri and Clienți.
    await pick(page, 'clients-status-filter', 'Toate, inclusiv starea „Șters”');

    await expect(rowNames(page)).toHaveCount(4);
  });

  test('names a Видалений Клієнт in the language of the panel, and sorts and finds him by that name', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });
    await signIn(page, ADMIN, '/clients?status=all&sort=name&dir=asc');
    const living = ['Ion Popa', 'Maria Rusu', 'Vasile Ciobanu'];
    await expect(rowNames(page)).toHaveCount(4);

    // Each right after the one before, on the list as it stands.
    for (const { code, name } of [...LANGUAGES].reverse()) {
      const deleted = DELETED_NAMES[code];
      await switchLanguage(page, name);
      // In Romanian by the Latin C; in Ukrainian and Russian the Cyrillic letters go first.
      await expect(rowNames(page)).toHaveText([deleted.name, ...living]);

      await page.getByTestId('clients-search').fill(deleted.query);
      await expect(rowNames(page)).toHaveText([deleted.name]);
      await expect(page.getByTestId('client-row')).toHaveAttribute('data-status', 'deleted');
      await page.getByTestId('clients-search').fill('');
      await expect(rowNames(page)).toHaveCount(4);
    }

    // The words of admin-api are on the screen in Ukrainian alone, so only there do they find him.
    await page.getByTestId('clients-search').fill(DELETED_NAMES.uk.query);
    await expect(rowNames(page)).toHaveText([DELETED_NAMES.uk.name]);
    await switchLanguage(page, 'Română');
    await expect(page.getByTestId('clients-empty')).toBeVisible();
  });

  test('ignores a ?city= it draws no control for, instead of emptying itself', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, { 'GET /admin/me': ME, 'GET /admin/clients': CLIENTS });

    // A person has no locality, so this table has no city column and no city filter — a stale or
    // hand-typed address must not leave a table nobody can un-filter from the screen.
    await signIn(page, ADMIN, '/clients?city=0100000');

    await expect(rowNames(page)).toHaveText(['Maria Rusu', 'Vasile Ciobanu', 'Ion Popa']);
    await expect(page.getByTestId('clients-city-filter')).toHaveCount(0);
    // …and the parameter leaves the address on the next navigation rather than lingering.
    await page.getByTestId('clients-search').fill('ion');
    await expect(page).toHaveURL(/\/clients\?q=ion$/);
  });

  test('opens a card from a row and restores the sort from a link', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients': CLIENTS,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/appointments': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/clients?sort=name&dir=asc');

    await expect(rowNames(page)).toHaveText(['Ion Popa', 'Maria Rusu', 'Vasile Ciobanu']);

    await page.getByTestId('client-name').filter({ hasText: 'Maria Rusu' }).click();
    await expect(page).toHaveURL(/\/clients\/c1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Maria Rusu');
  });
});

test.describe('client card', () => {
  // Far from the platform's zone on purpose: every date of the card is the platform's, not here.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('shows the profile read-only, with no way to edit it', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
    });
    await signIn(page, ADMIN, '/clients/c1/profile');

    await expect(page.getByTestId('field-name')).toHaveText('Maria Rusu');
    await expect(page.getByTestId('field-email')).toHaveText('maria@bookme.md');
    await expect(page.getByTestId('field-phone')).toHaveText('+37360000001');
    // 22:30 UTC on the 10th is already the 11th in Chișinău; Los Angeles would say the 10th.
    await expect(page.getByTestId('field-createdAt')).toContainText('11');
    await expect(page.getByTestId('client-readonly')).toBeVisible();
    // The card that edits a Салон has this button; a person's card never does.
    await expect(page.getByTestId('profile-edit')).toHaveCount(0);
  });

  test('calls a Видалений Клієнт by its own words for one, in each language', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c4': apiOk(
        client({
          ...ERASED,
          clientId: 'c4',
          firstName: '',
          lastName: '',
          language: '',
          status: 'deleted',
          deletedAt: '2026-08-01T09:00:00.000Z',
        }),
      ),
    });
    await signIn(page, ADMIN, '/clients/c4/profile');

    for (const { code, name } of [...LANGUAGES].reverse()) {
      await switchLanguage(page, name);
      await expect(page.getByTestId('card-title')).toHaveText(DELETED_NAMES[code].name);
      await expect(page.getByTestId('field-name')).toHaveText(DELETED_NAMES[code].name);
    }
  });

  test('names the language of the app in its own words, and «—» when none was chosen', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client({ language: 'en' })),
      'GET /admin/clients/c2': apiOk(client({ clientId: 'c2', language: '' })),
    });
    await signIn(page, ADMIN, '/clients/c1/profile');
    await expect(page.getByTestId('field-language')).toHaveText('English');

    await page.goto('/clients/c2/profile');
    await expect(page.getByTestId('field-language')).toHaveText('—');
  });

  test('lists his Записи across venues, each on the clock it was booked under', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/appointments': (url) =>
        apiOk({
          items: url.searchParams.get('status')
            ? [appointment({ appointmentId: 'a2', status: 'CANCELLED' })]
            : [
                appointment(),
                appointment({
                  appointmentId: 'a3',
                  salonId: null,
                  venueName: 'Ion Popa',
                  timezone: 'Europe/Bucharest',
                }),
              ],
          nextCursor: null,
        }),
    });
    await signIn(page, ADMIN, '/clients/c1/appointments');

    await expect(page.getByTestId('appointment-row')).toHaveCount(2);
    await expect(page.getByTestId('appointment-row-venue').first()).toHaveText('Beauty Lab');
    // No Салон behind it: the name is the Незалежний майстер's own, and the row says so.
    await expect(page.getByTestId('appointment-row-venue').nth(1)).toHaveText(
      'Ion Popa Незалежний майстер',
    );
    await expect(page.getByTestId('appointment-row-timezone').first()).toHaveText('Europe/Chisinau');
    await expect(page.getByTestId('appointment-row-timezone').nth(1)).toHaveText('Europe/Bucharest');
    // 07:00 UTC is 10:00 in Chișinău, and Los Angeles is ten hours behind it.
    await expect(page.getByTestId('appointment-row-when').first()).toContainText('10:00');

    await pick(page, 'appointments-filter-status', 'Скасовано');
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    const asked = mock.bodies['GET /admin/clients/c1/appointments'];
    expect(asked).toHaveLength(2);
  });

  test('keeps the status of his Записи in the address, through a reload and Back', async ({
    page,
    mockBackend,
  }) => {
    const asked: (string | null)[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/appointments': (url) => {
        const status = url.searchParams.get('status');
        asked.push(status);
        return apiOk({
          items: status
            ? [appointment({ status })]
            : [appointment(), appointment({ appointmentId: 'a2', status: 'CANCELLED' })],
          nextCursor: null,
        });
      },
      'GET /admin/clients/c1/reviews': apiOk({ items: [], nextCursor: null }),
    });
    const filter = page.getByTestId('appointments-filter-status');
    const statuses = page.getByTestId('appointment-row-status');

    // A copied link opens the narrowed list, and never the whole one first.
    await signIn(page, ADMIN, '/clients/c1/appointments?status=CANCELLED');
    await expect(statuses).toHaveText(['Скасовано']);
    await expect(filter).toContainText('Скасовано');
    expect(asked).toEqual(['CANCELLED']);

    await page.reload();
    await expect(statuses).toHaveText(['Скасовано']);
    await expect(filter).toContainText('Скасовано');
    expect(asked).toEqual(['CANCELLED', 'CANCELLED']);

    await pickStatus(page, 'Не з’явився');
    await expect(page).toHaveURL(/\/clients\/c1\/appointments\?status=NO_SHOW$/);
    await expect(statuses).toHaveText(['Не з’явився']);

    await page.getByTestId('card-tab').filter({ hasText: 'Відгуки' }).click();
    await expect(page).toHaveURL(/\/clients\/c1\/reviews$/);
    await expect(page.getByTestId('reviews-empty')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/clients\/c1\/appointments\?status=NO_SHOW$/);
    await expect(filter).toContainText('Не з’явився');
    await expect(statuses).toHaveText(['Не з’явився']);
    expect(asked).toEqual(['CANCELLED', 'CANCELLED', 'NO_SHOW', 'NO_SHOW']);
  });

  test('says his Записи are loading until the answer comes, for another status as well', async ({
    page,
    mockBackend,
  }) => {
    const opening = holdResponse(apiOk({ items: [appointment()], nextCursor: null }));
    const filtered = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/appointments': (url) =>
        (url.searchParams.has('status') ? filtered : opening).respond(),
    });
    const loading = page.getByTestId('appointments-loading');

    await signIn(page, ADMIN, '/clients/c1/appointments');
    await opening.requested;
    await expect(loading).toHaveText('Завантаження…');
    await opening.release();
    await expect(page.getByTestId('appointment-row')).toHaveCount(1);
    await expect(loading).toHaveCount(0);

    await pickStatus(page, 'Скасовано');
    await filtered.requested;
    await expect(loading).toHaveText('Завантаження…');
    await filtered.release();
    await expect(page.getByTestId('appointments-failed')).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  test('reads a ?status= that names no status as no filter, and drops a cleared one', async ({
    page,
    mockBackend,
  }) => {
    const asked: (string | null)[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/appointments': (url) => {
        const status = url.searchParams.get('status');
        asked.push(status);
        return apiOk({ items: [appointment(status ? { status } : {})], nextCursor: null });
      },
    });
    const filter = page.getByTestId('appointments-filter-status');
    const statuses = page.getByTestId('appointment-row-status');

    await signIn(page, ADMIN, '/clients/c1/appointments?status=ARRIVED');
    await expect(statuses).toHaveText(['Заброньовано']);
    await expect(filter).toContainText('Статус');
    expect(asked).toEqual([null]);

    await pickStatus(page, 'Завершено');
    await expect(page).toHaveURL(/\?status=COMPLETED$/);
    await expect(statuses).toHaveText(['Завершено']);

    await filter.locator('.p-select-clear-icon').click();
    await expect(page).toHaveURL(/\/clients\/c1\/appointments$/);
    await expect(filter).toContainText('Статус');
    await expect(statuses).toHaveText(['Заброньовано']);
    expect(asked).toEqual([null, 'COMPLETED', null]);
  });

  test('offers over each Запис what its own Місце allows — not what his own state does', async ({
    page,
    mockBackend,
  }) => {
    const own = {
      appointmentId: 'a2',
      masterId: 'm9',
      masterName: 'Ana Rusu',
      salonId: null,
      venueName: 'Ana Rusu',
    };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      // His card only reads, yet what may be done over his Записи is their venues' to say.
      'GET /admin/clients/c1': apiOk(
        client({ status: 'deleted', deletedAt: '2026-08-01T09:00:00.000Z' }),
      ),
      'GET /admin/clients/c1/appointments': apiOk({
        items: [appointment(), appointment(own)],
        nextCursor: null,
      }),
      'GET /admin/appointments/a1': apiOk(details(appointment(), { venueStatus: 'deleted' })),
      'GET /admin/appointments/a2': apiOk(details(appointment(own))),
    });
    await signIn(page, ADMIN, '/clients/c1/appointments');

    await page.getByTestId('appointment-row').first().click();
    await expectOnlyCancellation(page);

    await page.getByTestId('appointment-row').nth(1).click();
    await expectEveryAction(page);
  });

  test('lists the відгуки he wrote, hidden ones included, and can hide one', async ({ page, mockBackend }) => {
    const names = { salonName: 'Beauty Lab', masterName: 'Ion Popa' };
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/reviews': apiOk({ items: [review(names)], nextCursor: null }),
      'POST /admin/reviews/r1/hide': apiOk(
        review({ ...names, hiddenAt: '2026-09-22T08:00:00.000Z', hiddenReason: 'Abusive' }),
      ),
    });
    await signIn(page, ADMIN, '/clients/c1/reviews');
    const salon = page.getByTestId('review-salon');
    const master = page.getByTestId('review-master');

    await expect(page.getByTestId('review-comment')).toHaveText('Дуже добре');
    // They span venues, and nothing else on the card says whom the two scores are for.
    await expect(salon).toHaveText('Салон: Beauty Lab');
    await expect(salon.getByRole('link')).toHaveAttribute('href', '/salons/s1');
    await expect(master).toHaveText('Майстер: Ion Popa');
    await expect(master.getByRole('link')).toHaveAttribute('href', '/salons/s1/masters/m1');
    // The feed of one person answers to none of the entity filters, so none are drawn.
    await expect(page.getByTestId('reviews-filter-rating')).toHaveCount(0);
    await expect(page.getByTestId('reviews-filter-state')).toHaveCount(0);
    await expect(page.getByTestId('reviews-filter-from')).toHaveCount(0);

    await page.getByTestId('review-hide').click();
    await page.getByTestId('reason-input').fill('Abusive');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('review-state')).toHaveText('Прихований');
    await expect(salon).toHaveText('Салон: Beauty Lab');
    await expect(master).toHaveText('Майстер: Ion Popa');
    expect(mock.bodies['POST /admin/reviews/r1/hide']).toEqual([{ reason: 'Abusive' }]);
  });

  test('a відгук of his hidden in another tab shows that tab’s reason, and one returned there is visible', async ({
    page,
    mockBackend,
  }) => {
    const hidden = { hiddenAt: '2026-09-22T08:00:00.000Z', hiddenReason: 'Spam' };
    let now = review();
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'GET /admin/clients/c1/reviews': apiOk({ items: [now], nextCursor: null }),
      // His own feed is read by pages alone: one review is found in the feed of its Майстер.
      'GET /admin/reviews': () => apiOk({ items: [now], nextCursor: null }),
      'POST /admin/reviews/r1/hide': apiError(409, 'REVIEW_ALREADY_HIDDEN'),
      'POST /admin/reviews/r1/unhide': apiError(409, 'REVIEW_NOT_HIDDEN'),
    });
    await signIn(page, ADMIN, '/clients/c1/reviews');
    const state = page.getByTestId('review-state');
    await expect(state).toHaveText('Видимий');

    now = review(hidden);
    await page.getByTestId('review-hide').click();
    await page.getByTestId('reason-input').fill('Abusive');
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(state).toHaveText('Прихований');
    await expect(page.getByTestId('review-hidden-reason')).toHaveText('Причина: Spam');

    now = review();
    await page.getByTestId('review-unhide').click();
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(state).toHaveText('Видимий');
  });

  test('blocks with a reason and lifts it again, without offering a mass cancellation', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'POST /admin/clients/c1/block': apiOk(client({ status: 'blocked', ...BLOCKED })),
      'POST /admin/clients/c1/unblock': apiOk(client()),
    });
    await signIn(page, ADMIN, '/clients/c1/profile');

    await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('reason-dialog')).toContainText('Maria Rusu');
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();

    await page.getByTestId('reason-input').fill('Repeated no-shows');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    const banner = page.getByTestId('card-blocked-banner');
    await expect(banner).toContainText('Repeated no-shows');
    // 08:00 UTC is 11:00 in Chișinău, and the browser is nine hours behind it.
    await expect(banner).toContainText('11:00');
    await expect(page.getByTestId('field-blockedReason')).toHaveText('Repeated no-shows');
    // Блокування of a Клієнт cancels nothing, and nothing offers to after it: those visits belong
    // to the businesses that took them.
    await expect(page.getByTestId('upcoming-cancel-open')).toHaveCount(0);
    expect(mock.bodies['POST /admin/clients/c1/block']).toEqual([{ reason: 'Repeated no-shows' }]);

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Client explained the absences');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('card-blocked-banner')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    expect(mock.bodies['POST /admin/clients/c1/unblock']).toEqual([
      { reason: 'Client explained the absences', blockedAt: BLOCKED.blockedAt },
    ]);
  });

  for (const { action, card, says } of [
    {
      action: 'block',
      card: client(),
      says: {
        uk: [
          'Клієнт «Maria Rusu» не зможе створювати нові Записи й переносити наявні.',
          'Він отримає сповіщення з причиною',
          'Салони й Майстрів не сповіщають.',
        ],
        ru: [
          'Клиент «Maria Rusu» не сможет создавать новые Записи и переносить существующие.',
          'Он получит уведомление с причиной',
          'Салоны и Мастеров не уведомляют.',
        ],
        ro: [
          'Clientul „Maria Rusu” nu va mai putea crea Programări noi și nici muta cele existente.',
          'Va primi o notificare cu motivul',
          'Saloanele și Maeștrii nu sunt anunțați.',
        ],
      },
    },
    {
      action: 'unblock',
      card: client({ status: 'blocked', ...BLOCKED }),
      says: {
        uk: [
          'Клієнт «Maria Rusu» знову зможе створювати й переносити Записи.',
          'Він отримає сповіщення з причиною',
        ],
        ru: [
          'Клиент «Maria Rusu» снова сможет создавать и переносить Записи.',
          'Он получит уведомление с причиной',
        ],
        ro: [
          'Clientul „Maria Rusu” va putea din nou să creeze și să mute Programări.',
          'Va primi o notificare cu motivul',
        ],
      },
    },
  ]) {
    test(`says what the ${action} of a Клієнт does, and nothing of a business`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/clients/c1': apiOk(card),
      });
      await signIn(page, ADMIN, '/clients/c1/profile');

      for (const { code, name, close } of LANGUAGES) {
        await switchLanguage(page, name);
        await page.getByTestId('block-open').click();
        const message = page.getByTestId('reason-message');
        for (const words of says[code]) {
          await expect(message).toContainText(words);
        }
        // He was never in search, and no Власник stands behind him.
        await expect(message).not.toContainText(/пошук|поиск|căutare|Власник|Владелец|Proprietar/);
        await page.getByRole('dialog').getByRole('button', { name: close, exact: true }).click();
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      }
    });
  }

  test('keeps the dialog and the typed reason when the backend refuses', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client()),
      'POST /admin/clients/c1/block': apiError(500, 'INTERNAL_SERVER_ERROR'),
    });
    await signIn(page, ADMIN, '/clients/c1/profile');

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Repeated no-shows');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Repeated no-shows');
    await expect(page.getByText('Помилка на сервері. Спробуйте пізніше.')).toBeVisible();
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
  });

  const theirBlock = {
    status: 'blocked',
    blockedAt: '2026-09-23T06:30:00.000Z',
    blockedReason: 'Laid by a colleague',
  };
  for (const { action, code, before, after, told, status, banners } of [
    {
      action: 'unblock',
      code: 'PROFILE_NOT_BLOCKED',
      before: client({ status: 'blocked', ...BLOCKED }),
      after: client(),
      told: 'Блокування вже знято.',
      status: 'Активний',
      banners: [],
    },
    {
      action: 'block',
      code: 'PROFILE_ALREADY_BLOCKED',
      before: client(),
      after: client(theirBlock),
      told: 'Профіль уже заблоковано. Чинна причина — на картці.',
      status: 'Заблокований',
      banners: ['Клієнта заблоковано 23 вер. 2026 р., 09:30. Причина: Laid by a colleague'],
    },
  ]) {
    test(`shows the Клієнт as he is when another tab was first with the ${action}`, async ({
      page,
      mockBackend,
    }) => {
      let reads = 0;
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/clients/c1': () => apiOk(reads++ === 0 ? before : after),
        [`POST /admin/clients/c1/${action}`]: apiError(409, code),
      });
      await signIn(page, ADMIN, '/clients/c1/profile');

      await page.getByTestId('block-open').click();
      await page.getByTestId('reason-input').fill('Repeated no-shows');
      await page.getByTestId('reason-confirm').click();

      await expect(page.locator('.p-toast-message')).toHaveText([told]);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-status')).toHaveText(status);
      await expect(page.getByTestId('card-blocked-banner')).toHaveText(banners);
      expect(mock.bodies[`POST /admin/clients/c1/${action}`]).toHaveLength(1);
    });
  }

  test('shows the new reason when he was blocked anew meanwhile, and the next press lifts that one', async ({
    page,
    mockBackend,
  }) => {
    let now = client({ status: 'blocked', ...BLOCKED });
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': () => apiOk(now),
      // As admin-api: only the Блокування that is named is lifted.
      'POST /admin/clients/c1/unblock': (_url, body) =>
        (body as { blockedAt?: string }).blockedAt === now.blockedAt
          ? apiOk(client())
          : apiError(409, 'BLOCK_CHANGED'),
    });
    await signIn(page, ADMIN, '/clients/c1/profile');
    const banner = page.getByTestId('card-blocked-banner');
    await expect(banner).toContainText('Repeated no-shows');
    now = client(theirBlock);

    await page.getByTestId('block-open').click();
    await page.getByTestId('reason-input').fill('Client explained the absences');
    await page.getByTestId('reason-confirm').click();

    await expect(page.locator('.p-toast-message')).toHaveText([
      'Помилка Профіль тим часом розблокували й заблокували знову. Нова причина — на картці.',
    ]);
    await expect(banner).toContainText('Laid by a colleague');
    await expect(page.getByTestId('reason-input')).toHaveValue('Client explained the absences');

    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-status')).toHaveText('Активний');
    expect(mock.bodies['POST /admin/clients/c1/unblock']).toEqual([
      { reason: 'Client explained the absences', blockedAt: BLOCKED.blockedAt },
      { reason: 'Client explained the absences', blockedAt: theirBlock.blockedAt },
    ]);
  });

  const clientDeletedWords = {
    uk: 'Клієнта видалено — змінювати його не можна.',
    ru: 'Клиент удалён — изменять его нельзя.',
    ro: 'Clientul a fost șters — nu poate fi modificat.',
  };
  for (const { action, before } of [
    { action: 'block', before: {} },
    { action: 'unblock', before: { status: 'blocked', ...BLOCKED } },
  ]) {
    for (const { code, name } of LANGUAGES) {
      test(`says in words that the Клієнт was deleted before the ${action}, in ${name}`, async ({
        page,
        mockBackend,
      }) => {
        await page.addInitScript(
          (language) => localStorage.setItem('bookme.admin.language', language),
          code,
        );
        let deleted = {};
        await mockBackend(ADMIN, {
          'GET /admin/me': ME,
          'GET /admin/clients/c1': () => apiOk(client({ ...before, ...deleted })),
          [`POST /admin/clients/c1/${action}`]: () => {
            deleted = { status: 'deleted', deletedAt: '2026-09-23T06:30:00.000Z' };
            return apiError(409, 'CLIENT_DELETED');
          },
        });
        await signIn(page, ADMIN, '/clients/c1/profile');
        await page.getByTestId('block-open').click();
        await page.getByTestId('reason-input').fill('Repeated no-shows');
        await page.getByTestId('reason-confirm').click();

        await expect(page.locator('.p-toast-message')).toContainText([clientDeletedWords[code]]);
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
        await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
        await expect(page.getByTestId('block-open')).toHaveCount(0);
      });
    }
  }

  test('is not offered on a Видалений Клієнт — every write action refuses there', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(
        client({ status: 'deleted', deletedAt: '2026-08-01T09:00:00.000Z' }),
      ),
    });
    await signIn(page, ADMIN, '/clients/c1/profile');

    await expect(page.getByTestId('card-deleted-banner')).toBeVisible();
    await expect(page.getByTestId('block-open')).toHaveCount(0);
  });

  test('shows «Історія» of the Блокування on the platform clock', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/c1': apiOk(client({ status: 'blocked', ...BLOCKED })),
      'GET /admin/audit': (url) =>
        url.searchParams.get('target') === 'client:c1'
          ? apiOk({
              items: [
                {
                  auditId: 'au1',
                  adminId: 'e2e-user-sub',
                  adminEmail: ADMIN.email,
                  targetType: 'client',
                  targetId: 'c1',
                  salonId: null,
                  action: 'client.block',
                  createdAt: '2026-09-22T08:00:00.000Z',
                  changes: [
                    { field: 'blockedAt', before: null, after: '2026-09-22T08:00:00.000Z' },
                    { field: 'blockedReason', before: null, after: 'Repeated no-shows' },
                  ],
                  reason: 'Repeated no-shows',
                  affected: [],
                },
              ],
              nextCursor: null,
            })
          : apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/clients/c1/history');

    const entry = page.getByTestId('history-entry');
    await expect(entry).toHaveText(/Блокування Клієнта/);
    await expect(entry).toContainText('Repeated no-shows');
    // 08:00 UTC is 11:00 in Chișinău, and the browser is nine hours behind it.
    await expect(entry).toContainText('11:00');
    // The moment itself is written as the entry's own time beside it.
    await expect(page.getByTestId('history-change').first()).toContainText(
      '22 вер. 2026 р., 11:00',
    );
  });

  test('says so when the client is not there', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/clients/ghost': apiError(404, 'NOT_FOUND'),
    });
    await signIn(page, ADMIN, '/clients/ghost/profile');

    await expect(page.getByTestId('card-not-found')).toBeVisible();
  });
});
