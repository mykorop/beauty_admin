import { apiOk } from './fixtures/api-mock';
import { ADMIN, EMPTY_STATS, expect, signIn, test } from './fixtures/app.fixture';
import { detailedStatsResult } from './fixtures/detailed-stats';

/**
 * A day reads the same wherever the browser is. A moment on a screen that spans venues is on the
 * platform's clock: «Дата реєстрації» of a list is the day that the card of a venue in Chișinău
 * shows. The days of a certificate were typed without a time: they are on no clock, not even the
 * venue's. The browser is behind Chișinău, late over its midnight, and then ahead of it, early.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

/** A profile of any kind: each list and card reads the fields of its own and ignores the rest. */
const profile = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
  salonId: id,
  masterId: id,
  clientId: id,
  name,
  firstName: name,
  lastName: '',
  ownerName: 'Ana Rusu',
  city: 'Chișinău',
  cityCode: '0100000',
  email: `${id}@bookme.md`,
  phone: '+37360000000',
  avatarUrl: '',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.5,
  reviewCount: 3,
  language: 'uk',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

/** Registrations around the midnights of Chișinău: UTC+2 in winter, UTC+3 in summer. */
const REGISTERED = [
  { name: 'Winter night', createdAt: '2025-12-15T22:30:00.000Z', day: '16 груд. 2025 р.' },
  { name: 'Summer evening', createdAt: '2026-06-30T20:59:00.000Z', day: '30 черв. 2026 р.' },
  { name: 'Summer night', createdAt: '2026-06-30T21:00:00.000Z', day: '1 лип. 2026 р.' },
  // Summer time began at 01:00Z on 29 March 2026, so that day had 23 hours…
  { name: 'Last of March 28', createdAt: '2026-03-28T21:59:00.000Z', day: '28 бер. 2026 р.' },
  { name: 'First of March 29', createdAt: '2026-03-28T22:00:00.000Z', day: '29 бер. 2026 р.' },
  { name: 'Last of March 29', createdAt: '2026-03-29T20:59:00.000Z', day: '29 бер. 2026 р.' },
  { name: 'First of March 30', createdAt: '2026-03-29T21:00:00.000Z', day: '30 бер. 2026 р.' },
  // …and ended at 01:00Z on 25 October, which had 25.
  { name: 'Last of October 25', createdAt: '2026-10-25T21:59:00.000Z', day: '25 жовт. 2026 р.' },
  { name: 'First of October 26', createdAt: '2026-10-25T22:00:00.000Z', day: '26 жовт. 2026 р.' },
].map(({ name, createdAt, day }, index) => ({
  row: profile(`p${index + 1}`, name, { createdAt }),
  day,
}));

for (const timezoneId of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
  test.describe(`a browser in ${timezoneId}`, () => {
    test.use({ timezoneId });

    for (const { path, call, table, link } of [
      { path: '/salons', call: 'GET /admin/salons', table: 'salons-table', link: 'salon-name' },
      {
        path: '/independent-masters',
        call: 'GET /admin/masters',
        table: 'masters-table',
        link: 'master-name',
      },
      { path: '/clients', call: 'GET /admin/clients', table: 'clients-table', link: 'client-name' },
    ]) {
      test(`the list of ${path} gives the day of Chișinău, as a card on its clock does`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(ADMIN, {
          'GET /admin/me': ME,
          [call]: apiOk({
            builtAt: '2026-11-01T10:00:00.000Z',
            items: REGISTERED.map(({ row }) => row),
          }),
          [`${call}/p1`]: apiOk(REGISTERED[0].row),
        });
        await signIn(page, ADMIN, path);
        const rows = page.getByTestId(table).locator('tbody tr');

        for (const { row, day } of REGISTERED) {
          await expect(rows.filter({ hasText: row.name }).locator('td').last()).toHaveText(day);
        }

        await page.getByTestId(link).filter({ hasText: REGISTERED[0].row.name }).click();
        await expect(page.getByTestId('field-createdAt')).toContainText(REGISTERED[0].day);
      });
    }

    for (const { ratesUpdatedAt, day } of [
      { ratesUpdatedAt: '2026-11-23T21:59:00.000Z', day: '23 лист. 2026 р.' },
      { ratesUpdatedAt: '2026-11-23T22:00:00.000Z', day: '24 лист. 2026 р.' },
    ]) {
      test(`«Курс валют від» gives the day of Chișinău, ${ratesUpdatedAt}`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(ADMIN, {
          'GET /admin/me': ME,
          'GET /admin/stats/basic': EMPTY_STATS,
          'GET /admin/stats/detailed': apiOk({
            run: null,
            result: detailedStatsResult({ ratesUpdatedAt }),
          }),
        });
        await signIn(page, ADMIN);

        await expect(page.getByTestId('detailed-stats-rates')).toHaveText(`Курс валют від ${day}`);
      });
    }

    test('a certificate of a venue in New York gives the days its owner typed', async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(
          profile('s1', 'Beauty Lab', { timezone: 'America/New_York' }),
        ),
        'GET /admin/salons/s1/media': apiOk({
          avatarUrl: null,
          images: [],
          certificates: [
            {
              certificateId: 'cert-1',
              title: 'Диплом перукаря',
              issuer: 'Академія краси',
              issuedAt: '2025-03-10T00:00:00.000Z',
              expiresAt: '2027-07-01T00:00:00.000Z',
              credentialId: null,
              verificationUrl: null,
              notes: null,
              fileUrl: '',
              isActive: true,
              createdAt: '2025-03-10T09:00:00.000Z',
              updatedAt: '2025-03-10T09:00:00.000Z',
            },
          ],
        }),
      });
      await signIn(page, ADMIN, '/salons/s1/media');

      await expect(page.getByTestId('media-certificate-dates')).toHaveText(
        'Видано 10 бер. 2025 р. · дійсний до 1 лип. 2027 р.',
      );
    });
  });
}
