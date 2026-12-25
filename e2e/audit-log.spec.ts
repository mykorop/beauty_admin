import { apiOk } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, test } from './fixtures/app.fixture';
import { expectSteadyFilter } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const AUDIT = 'GET /admin/audit';

const auditEntry = (overrides: Record<string, unknown> = {}) => ({
  auditId: 'a1',
  adminId: 'e2e-user-sub',
  adminEmail: ADMIN.email,
  targetType: 'salon',
  targetId: 's1',
  salonId: 's1',
  action: 'salon.profile.update',
  createdAt: '2026-09-21T10:00:00.000Z',
  changes: [
    { field: 'phone', before: '+37360000001', after: '+37360000002' },
    { field: 'brandColor', before: null, after: '#aa3366' },
  ],
  reason: 'Owner asked by phone',
  affected: [],
  ...overrides,
});

test.describe('audit log screen', () => {
  // The log runs on the platform's clock, wherever the browser is.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('lists every action, newest first as served, on the platform’s clock', async ({ page, mockBackend }) => {
    const seen: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        seen.push(url.search);
        return apiOk({
          items: [auditEntry(), auditEntry({ auditId: 'a2', targetId: 's2', createdAt: '2026-09-20T08:30:00.000Z' })],
          nextCursor: null,
        });
      },
    });

    await signIn(page, ADMIN, '/audit-log');

    await expect(page.getByTestId('section-title')).toHaveText('Журнал дій');
    const rows = page.getByTestId('audit-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Зміна профілю');
    await expect(rows.nth(0)).toContainText(ADMIN.email);
    // 10:00Z is 13:00 in Chișinău in September.
    await expect(rows.nth(0)).toContainText('13:00');
    await expect(rows.nth(1)).toContainText('11:30');
    await expect(page.getByTestId('audit-more')).toHaveCount(0);
    // The whole log: no target, no filters.
    expect(seen).toEqual(['']);
  });

  test('sends the filters to the backend and keeps them in the address', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: url.searchParams.has('action') ? [auditEntry()] : [], nextCursor: null });
      },
    });
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('audit-empty')).toBeVisible();

    await page.getByTestId('audit-filter-from').fill('2026-09-01');
    await page.getByTestId('audit-filter-to').fill('2026-09-21');
    await page.getByTestId('audit-filter-target-type').click();
    await page.getByRole('option', { name: 'Салон' }).click();
    await page.getByTestId('audit-filter-action').click();
    // Exact: «Зміна профілю Майстра» is another action of the same list.
    await page.getByRole('option', { name: 'Зміна профілю', exact: true }).click();

    await expect(page.getByTestId('audit-row')).toHaveCount(1);
    await expect(page).toHaveURL(/from=2026-09-01/);
    await expect(page).toHaveURL(/to=2026-09-21/);
    await expect(page).toHaveURL(/targetType=salon/);
    await expect(page).toHaveURL(/action=salon\.profile\.update/);
    // Whole days on Chișinău's clock, the last one included — not on the browser's.
    expect(Object.fromEntries(seen.at(-1)!)).toEqual({
      from: '2026-08-31T21:00:00.000Z',
      to: '2026-09-21T21:00:00.000Z',
      targetType: 'salon',
      action: 'salon.profile.update',
    });

    await page.getByTestId('audit-filter-reset').click();

    await expect(page.getByTestId('audit-empty')).toBeVisible();
    await expect(page).toHaveURL(/\/audit-log$/);
    expect([...seen.at(-1)!.keys()]).toEqual([]);
  });

  test('reopens a copied link with the same filters', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: [auditEntry()], nextCursor: null });
      },
    });

    await signIn(page, ADMIN, '/audit-log?from=2026-09-21&action=salon.profile.update');

    await expect(page.getByTestId('audit-row')).toHaveCount(1);
    await expect(page.getByTestId('audit-filter-from')).toHaveValue('2026-09-21');
    await expect(page.getByTestId('audit-filter-action')).toContainText('Зміна профілю');
    expect(Object.fromEntries(seen.at(-1)!)).toEqual({
      from: '2026-09-20T21:00:00.000Z',
      action: 'salon.profile.update',
    });
  });

  test('loads older entries on demand, under the same filters', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) => {
        seen.push(url.searchParams);
        return url.searchParams.get('cursor') === 'next-1'
          ? apiOk({ items: [auditEntry({ auditId: 'a2' })], nextCursor: null })
          : apiOk({ items: [auditEntry()], nextCursor: 'next-1' });
      },
    });
    await signIn(page, ADMIN, '/audit-log?targetType=salon');

    await expect(page.getByTestId('audit-row')).toHaveCount(1);
    await page.getByTestId('audit-more').click();

    await expect(page.getByTestId('audit-row')).toHaveCount(2);
    await expect(page.getByTestId('audit-more')).toHaveCount(0);
    expect(Object.fromEntries(seen.at(-1)!)).toEqual({ targetType: 'salon', cursor: 'next-1' });
  });

  test('starts over when a filter changes after paging', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: (url) =>
        url.searchParams.has('cursor')
          ? apiOk({ items: [auditEntry({ auditId: 'a2' })], nextCursor: null })
          : apiOk({ items: [auditEntry()], nextCursor: 'next-1' }),
    });
    await signIn(page, ADMIN, '/audit-log');
    await page.getByTestId('audit-more').click();
    await expect(page.getByTestId('audit-row')).toHaveCount(2);

    await page.getByTestId('audit-filter-from').fill('2026-09-01');

    await expect(page.getByTestId('audit-row')).toHaveCount(1);
    await expect(page.getByTestId('audit-more')).toBeVisible();
  });

  test('expands a row into its field diff and reason', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({ items: [auditEntry(), auditEntry({ auditId: 'a2', reason: null })], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('audit-details')).toHaveCount(0);

    await page.getByTestId('audit-row').nth(0).click();

    const details = page.getByTestId('audit-details');
    await expect(details).toHaveCount(1);
    const changes = details.getByTestId('history-change');
    await expect(changes).toHaveCount(2);
    await expect(changes.nth(0)).toContainText('Телефон');
    await expect(changes.nth(0)).toContainText('+37360000001');
    await expect(changes.nth(0)).toContainText('+37360000002');
    await expect(changes.nth(1)).toContainText('Колір бренду');
    await expect(details.getByTestId('history-reason')).toContainText('Owner asked by phone');
    await expect(details.getByTestId('history-affected')).toHaveCount(0);

    await page.getByTestId('audit-row').nth(0).click();
    await expect(page.getByTestId('audit-details')).toHaveCount(0);
  });

  test('shows the reason of an action on its row, without expanding it', async ({ page, mockBackend }) => {
    const reason = 'QA тест: прибирання після Фази 8';
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({
            action: 'appointment.cancel',
            changes: [{ field: 'appointments.ap1.status', before: 'BOOKED', after: 'CANCELLED' }],
            reason,
          }),
          auditEntry({ auditId: 'a2', reason: null }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    const rows = page.getByTestId('audit-row');
    await expect(rows.nth(0)).toContainText('Скасування Запису');
    await expect(rows.nth(0).getByTestId('audit-reason')).toHaveText(`Причина: ${reason}`);
    // The whole of it on hover, should a long one be cut short.
    await expect(rows.nth(0).getByTestId('audit-reason')).toHaveAttribute('title', reason);
    await expect(rows.nth(1).getByTestId('audit-reason')).toHaveCount(0);
    await expect(page.getByTestId('audit-details')).toHaveCount(0);
  });

  test('names each target as its profile reads now, and by its id where nothing names it', async ({
    page,
    mockBackend,
  }) => {
    const notFound = { status: 404, body: { success: false, error: { code: 'NOT_FOUND', message: 'x' } } };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({ targetName: 'Studio Botanica' }),
          auditEntry({
            auditId: 'a2',
            targetType: 'client',
            targetId: 'c1',
            targetName: 'Ana Rusu',
            salonId: null,
            action: 'client.block',
          }),
          auditEntry({
            auditId: 'a3',
            targetType: 'master',
            targetId: 'm1',
            targetName: 'Nina Lupu',
            salonId: null,
            action: 'master.block',
          }),
          // A profile that is gone: the backend has no name for it.
          auditEntry({ auditId: 'a4', targetId: 's-gone', salonId: 's-gone', targetName: null }),
          // A backend older than the field.
          auditEntry({ auditId: 'a5', targetId: 's-old', salonId: 's-old' }),
          auditEntry({
            auditId: 'a6',
            targetType: 'platform',
            targetId: 'settings',
            targetName: null,
            salonId: null,
            action: 'platform.ukrainian_phones.update',
          }),
        ],
        nextCursor: null,
      }),
      'GET /admin/clients/c1': notFound,
    });
    await signIn(page, ADMIN, '/audit-log');

    const targets = page.getByTestId('audit-target');
    await expect(targets).toHaveCount(6);
    await expect(targets.nth(0)).toHaveText('Studio Botanica');
    await expect(targets.nth(0)).toHaveAttribute('href', '/salons/s1');
    await expect(targets.nth(1)).toHaveText('Ana Rusu');
    await expect(targets.nth(1)).toHaveAttribute('href', '/clients/c1');
    await expect(targets.nth(2)).toHaveText('Nina Lupu');
    // A Незалежний майстер's card, which sends a Майстер салону on to his card inside the Салон.
    await expect(targets.nth(2)).toHaveAttribute('href', '/independent-masters/m1');
    await expect(targets.nth(3)).toHaveText('s-gone');
    await expect(targets.nth(4)).toHaveText('s-old');
    await expect(targets.nth(5)).toHaveText('Налаштування');
    // What kind of target it is stays under its name.
    const kinds = page.getByTestId('audit-target-type');
    await expect(kinds.nth(0)).toHaveText('Салон');
    await expect(kinds.nth(1)).toHaveText('Клієнт');
    await expect(kinds.nth(5)).toHaveText('Платформа');

    await targets.nth(1).click();
    await expect(page).toHaveURL(/\/clients\/c1/);
  });

  test('lists what a bulk action touched', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({
            changes: [],
            reason: 'Salon closed',
            affected: [
              { type: 'appointment', id: 'appt-1' },
              { type: 'appointment', id: 'appt-2' },
            ],
          }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    await page.getByTestId('audit-row-toggle').click();

    const affected = page.getByTestId('history-affected-entity');
    await expect(affected).toHaveCount(2);
    await expect(affected.nth(0)).toContainText('Запис appt-1');
    await expect(page.getByTestId('history-change')).toHaveCount(0);
  });

  test('opens the target’s card from its link without expanding the row', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({ items: [auditEntry()], nextCursor: null }),
      'GET /admin/salons/s1': { status: 404, body: { success: false, error: { code: 'NOT_FOUND', message: 'x' } } },
    });
    await signIn(page, ADMIN, '/audit-log');

    await page.getByTestId('audit-target').click();

    await expect(page).toHaveURL(/\/salons\/s1/);
  });

  test('words a Майстер салону edit and links it to his card inside the salon', async ({ page, mockBackend }) => {
    const notFound = { status: 404, body: { success: false, error: { code: 'NOT_FOUND', message: 'x' } } };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({
            targetType: 'master',
            targetId: 'm2',
            action: 'salon.master.update',
            changes: [
              { field: 'specialization', before: 'barber', after: 'cosmetologist' },
              { field: 'commissionPercent', before: 40, after: 50 },
            ],
          }),
        ],
        nextCursor: null,
      }),
      'GET /admin/salons/s1': notFound,
      'GET /admin/salons/s1/masters/m2': notFound,
    });
    await signIn(page, ADMIN, '/audit-log');

    const row = page.getByTestId('audit-row').first();
    await expect(row).toContainText('Зміна даних Майстра салону');
    await row.click();
    const changes = page.getByTestId('history-change');
    await expect(changes.nth(0)).toContainText('Спеціалізація');
    await expect(changes.nth(0)).toContainText('Барбер');
    await expect(changes.nth(0)).toContainText('Косметолог');
    await expect(changes.nth(1)).toContainText('Комісія');

    await page.getByTestId('audit-target').click();

    await expect(page).toHaveURL(/\/salons\/s1\/masters\/m2/);
  });

  test('says in which Салон a Майстер was changed, and leads to its card', async ({
    page,
    mockBackend,
  }) => {
    const ofMaster = { targetType: 'master', targetId: 'm2', targetName: 'Nina Lupu' };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({ ...ofMaster, action: 'salon.master.update', salonName: 'Beauty Lab' }),
          // The Власник-майстер: he and his Основний салон go by one id.
          auditEntry({
            ...ofMaster,
            auditId: 'a2',
            targetId: 's1',
            action: 'salon.master.update',
            salonName: 'Beauty Lab',
          }),
          // The backend has no name for the Салон.
          auditEntry({
            ...ofMaster,
            auditId: 'a3',
            salonId: 's-gone',
            action: 'salon.master.remove',
            salonName: null,
          }),
          // A backend older than the field.
          auditEntry({ ...ofMaster, auditId: 'a4', action: 'salon.master.update' }),
          // A Незалежний майстер.
          auditEntry({ ...ofMaster, auditId: 'a5', salonId: null, action: 'master.block' }),
          auditEntry({ auditId: 'a6', targetName: 'Beauty Lab' }),
        ],
        nextCursor: null,
      }),
      'GET /admin/salons/s1': {
        status: 404,
        body: { success: false, error: { code: 'NOT_FOUND', message: 'x' } },
      },
    });
    await signIn(page, ADMIN, '/audit-log');

    const kinds = page.getByTestId('audit-target-type');
    await expect(kinds).toHaveText([
      'Майстер · Салон «Beauty Lab»',
      'Майстер · Салон «Beauty Lab»',
      'Майстер · Салон «s-gone»',
      'Майстер',
      'Майстер',
      'Салон',
    ]);
    await expect(page.getByTestId('audit-target').nth(0)).toHaveAttribute(
      'href',
      '/salons/s1/masters/m2',
    );
    const salons = page.getByTestId('audit-salon');
    await expect(salons).toHaveCount(3);
    await expect(salons.nth(1)).toHaveAttribute('href', '/salons/s1');
    await expect(salons.nth(2)).toHaveAttribute('href', '/salons/s-gone');

    await salons.nth(0).click();

    await expect(page).toHaveURL(/\/salons\/s1(\/profile)?$/);
  });

  test('writes moments, states and a proposed Комісія as the rest of the panel does', async ({
    page,
    mockBackend,
  }) => {
    const ofMaster = { targetType: 'master', targetId: 'm2', reason: null };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({
            action: 'appointment.reschedule',
            changes: [
              {
                field: 'appointments.ap1.startTime',
                before: '2026-12-31T11:00:00.000Z',
                after: '2027-01-02T09:00:00.000Z',
              },
            ],
            reason: null,
          }),
          auditEntry({
            auditId: 'a2',
            action: 'review.hide',
            changes: [
              { field: 'reviews.r1.hiddenAt', before: null, after: '2026-12-31T11:00:00.000Z' },
            ],
            reason: null,
          }),
          auditEntry({
            auditId: 'a3',
            ...ofMaster,
            action: 'salon.master.remove',
            changes: [{ field: 'status', before: 'ACTIVE', after: 'INACTIVE' }],
          }),
          auditEntry({
            auditId: 'a4',
            ...ofMaster,
            action: 'salon.master.update',
            changes: [
              {
                field: 'commissionProposal',
                before: null,
                after: {
                  percent: 35.5,
                  proposalId: 'p1',
                  proposedAt: '2026-12-23T22:56:11.620Z',
                  proposedBy: 'salon',
                  viaAdmin: true,
                },
              },
            ],
          }),
          // The Майстер's own proposal, answered with one of the same figure.
          auditEntry({
            auditId: 'a5',
            ...ofMaster,
            action: 'salon.master.update',
            changes: [
              { field: 'commissionProposal.proposalId', before: 'p1', after: 'p2' },
              {
                field: 'commissionProposal.proposedAt',
                before: '2026-12-23T22:58:11.620Z',
                after: '2026-12-23T22:59:30.000Z',
              },
              { field: 'commissionProposal.proposedBy', before: 'master', after: 'salon' },
              { field: 'commissionProposal.viaAdmin', before: null, after: true },
            ],
          }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    const rows = page.getByTestId('audit-row');
    await expect(rows).toHaveCount(5);
    for (const row of await rows.all()) {
      await row.getByTestId('audit-row-toggle').click();
    }

    // Everything on the platform's clock, as the time of the entry is.
    await expect(page.getByTestId('history-change')).toHaveText([
      /Запис ap1 · Початок\s*31 груд\. 2026 р\., 13:00\s*2 січ\. 2027 р\., 11:00/,
      /Відгук r1 · Приховано о\s*—\s*31 груд\. 2026 р\., 13:00/,
      /Статус лінку\s*Активний\s*Співпрацю завершено/,
      /Запропонована Комісія\s*—\s*35,5% \(Адміністрація\)/,
      /Запропоновано\s*24 груд\. 2026 р\., 00:58\s*24 груд\. 2026 р\., 00:59/,
      /Хто пропонує\s*Майстер\s*Адміністрація/,
    ]);
  });

  test('names the послуга of a change, and shows its id where nothing names it', async ({
    page,
    mockBackend,
  }) => {
    const price = [{ field: 'services.svc1.price', before: 200, after: 220 }];
    const ofMaster = { targetType: 'master', targetId: 'm2', reason: null };
    const update = { action: 'salon.service.update', changes: price, reason: null };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({ ...update, serviceNames: { svc1: 'QA Борода' } }),
          auditEntry({
            auditId: 'a2',
            action: 'salon.service.deactivate',
            changes: [{ field: 'services.svc1.isActive', before: true, after: false }],
            serviceNames: { svc1: 'QA Борода' },
            reason: null,
          }),
          // A Незалежний майстер's own.
          auditEntry({
            auditId: 'a3',
            ...ofMaster,
            salonId: null,
            action: 'master.service.update',
            changes: price,
            serviceNames: { svc1: 'Haircut' },
          }),
          // The Копії of a Майстер салону: one changed, one taken away.
          auditEntry({
            auditId: 'a4',
            ...ofMaster,
            action: 'salon.master.service.update',
            changes: price,
            serviceNames: { svc1: 'QA Борода' },
          }),
          auditEntry({
            auditId: 'a5',
            ...ofMaster,
            action: 'salon.master.service.remove',
            changes: [
              {
                field: 'services.svc1',
                before: {
                  name: 'QA Борода',
                  durationMinutes: 45,
                  price: 700,
                  currency: 'MDL',
                  priceUnit: '',
                  isActive: true,
                },
                after: null,
              },
            ],
            serviceNames: { svc1: 'QA Борода' },
          }),
          // A послуга that is gone from the Каталог.
          auditEntry({ auditId: 'a6', ...update, serviceNames: {} }),
          // A backend older than the field.
          auditEntry({ auditId: 'a7', ...update }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');

    const rows = page.getByTestId('audit-row');
    await expect(rows).toHaveCount(7);
    for (const row of await rows.all()) {
      await row.getByTestId('audit-row-toggle').click();
    }

    await expect(page.getByTestId('history-change')).toHaveText([
      /^\s*Послуга «QA Борода» · Ціна\s*200\sMDL\s*220\sMDL/,
      /^\s*Послуга «QA Борода» · Активність\s*так\s*ні/,
      /^\s*Послуга «Haircut» · Ціна\s*200\sMDL\s*220\sMDL/,
      /^\s*Послуга «QA Борода» · Ціна\s*200\sMDL\s*220\sMDL/,
      /^\s*Послуга «QA Борода»\s*QA Борода · 45\sхв · 700\sMDL\s*—/,
      /^\s*Послуга svc1 · Ціна\s*200\sMDL\s*220\sMDL/,
      /^\s*Послуга · Ціна\s*200\sMDL\s*220\sMDL/,
    ]);
  });

  test('names the Запис of a change by its hour, Клієнт and Майстер, and shows its id where nothing does', async ({
    page,
    mockBackend,
  }) => {
    const visit = (overrides: Record<string, unknown> = {}) => ({
      startTime: '2026-12-31T11:00:00.000Z',
      timezone: 'Europe/Chisinau',
      clientId: 'c1',
      clientName: 'Роман Пʼятко',
      masterName: 'Ion Popa',
      ...overrides,
    });
    const cancelled = {
      action: 'appointment.cancel',
      changes: [{ field: 'appointments.ap1.status', before: 'BOOKED', after: 'CANCELLED' }],
      reason: null,
    };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({ ...cancelled, appointments: { ap1: visit() } }),
          // A walk-in: nobody's card to lead to.
          auditEntry({
            ...cancelled,
            auditId: 'a2',
            action: 'appointment.status.update',
            changes: [{ field: 'appointments.ap1.status', before: 'BOOKED', after: 'NO_SHOW' }],
            appointments: { ap1: visit({ clientId: null, clientName: 'Walk-in' }) },
          }),
          // Moved once more since: the entry keeps the hour it moved the Запис to.
          auditEntry({
            ...cancelled,
            auditId: 'a3',
            action: 'appointment.reschedule',
            changes: [
              {
                field: 'appointments.ap1.endTime',
                before: '2026-12-31T11:45:00.000Z',
                after: '2027-01-02T09:45:00.000Z',
              },
              {
                field: 'appointments.ap1.startTime',
                before: '2026-12-31T11:00:00.000Z',
                after: '2027-01-02T09:00:00.000Z',
              },
            ],
            appointments: { ap1: visit({ startTime: '2027-01-05T15:00:00.000Z' }) },
          }),
          // Of a Незалежний майстер, by a Клієнт whose name is blank.
          auditEntry({
            ...cancelled,
            auditId: 'a4',
            targetType: 'master',
            targetId: 'm1',
            salonId: null,
            appointments: { ap1: visit({ clientName: '  ' }) },
          }),
          // A venue in another zone: its own hour, and whose it is.
          auditEntry({
            ...cancelled,
            auditId: 'a5',
            appointments: { ap1: visit({ timezone: 'Europe/London' }) },
          }),
          // A Запис that is gone, and a backend older than the field.
          auditEntry({ ...cancelled, auditId: 'a6', appointments: {} }),
          auditEntry({ ...cancelled, auditId: 'a7' }),
        ],
        nextCursor: null,
      }),
      'GET /admin/clients/c1': {
        status: 404,
        body: { success: false, error: { code: 'NOT_FOUND', message: 'x' } },
      },
    });
    await signIn(page, ADMIN, '/audit-log');

    const rows = page.getByTestId('audit-row');
    await expect(rows).toHaveCount(7);
    for (const row of await rows.all()) {
      await row.getByTestId('audit-row-toggle').click();
    }

    const changes = page.getByTestId('history-change');
    await expect(changes).toHaveText([
      /^\s*Запис 31 груд\. 2026 р\., 13:00, Роман Пʼятко · Майстер: Ion Popa · Статус\s*Заброньовано\s*Скасовано/,
      /^\s*Запис 31 груд\. 2026 р\., 13:00, Walk-in · Майстер: Ion Popa · Статус\s*Заброньовано\s*Не з’явився/,
      /^\s*Запис 2 січ\. 2027 р\., 11:00, Роман Пʼятко · Майстер: Ion Popa · Початок\s*31 груд\. 2026 р\., 13:00\s*2 січ\. 2027 р\., 11:00/,
      /^\s*Запис 2 січ\. 2027 р\., 11:00, Роман Пʼятко · Майстер: Ion Popa · Кінець\s*31 груд\. 2026 р\., 13:45\s*2 січ\. 2027 р\., 11:45/,
      /^\s*Запис 31 груд\. 2026 р\., 13:00, — · Статус/,
      /^\s*Запис 31 груд\. 2026 р\., 11:00 \(Europe\/London\), Роман Пʼятко · Майстер: Ion Popa · Статус/,
      /^\s*Запис ap1 · Статус/,
      /^\s*Запис ap1 · Статус/,
    ]);

    const client = page.getByTestId('history-client');
    await expect(client).toHaveText(Array(4).fill('Роман Пʼятко'));
    await expect(changes.nth(1).getByRole('link')).toHaveCount(0);
    await expect(changes.nth(4).getByRole('link')).toHaveCount(0);

    await client.first().click();

    await expect(page).toHaveURL(/\/clients\/c1/);
  });

  test('names a deleted certificate by its title and file, and keeps the lines of the reason', async ({
    page,
    mockBackend,
  }) => {
    const fileUrl = 'https://files.test/colour-basics.pdf';
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({
        items: [
          auditEntry({
            action: 'salon.certificate.remove',
            changes: [
              {
                field: 'media.certificate',
                before: { certificateId: 'c1', title: 'Colour basics', fileUrl },
                after: null,
              },
            ],
            reason: 'Not theirs\nThe school confirmed it',
          }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/audit-log');
    await page.getByTestId('audit-row-toggle').click();

    const change = page.getByTestId('history-change');
    await expect(change).toContainText('Вміст профілю · Сертифікат');
    await expect.poll(() => change.innerText()).toContain(`Colour basics\n${fileUrl}`);
    await expect(change).not.toContainText('{');
    for (const reason of [page.getByTestId('audit-reason'), page.getByTestId('history-reason')]) {
      await expect
        .poll(() => reason.innerText())
        .toBe('Причина: Not theirs\nThe school confirmed it');
    }
  });
});

for (const { code } of LANGUAGES) {
  test(`no «Тип дії» moves the Журнал дій under its filters, in ${code}`, async ({
    page,
    mockBackend,
  }) => {
    await page.addInitScript((it) => localStorage.setItem('bookme.admin.language', it), code);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      [AUDIT]: apiOk({ items: [auditEntry()], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/audit-log');
    await expect(page.getByTestId('audit-row')).toHaveCount(1);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/audit-log');
      await expect(page.getByTestId('audit-row')).toHaveCount(1);
      await expectSteadyFilter(
        page.getByTestId('audit-filter-action'),
        page.locator('.content-filters'),
      );
    }
  });
}
