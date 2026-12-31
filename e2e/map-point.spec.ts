import type { Page } from '@playwright/test';
import { listenTo } from './fixtures/announcements';
import { apiOk, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';

/**
 * An address the map does not know is saved all the same, with the centre of its locality for a
 * point. Whoever saved it is told so at once, and the card goes on saying it beside «Координати»;
 * nothing else about the point is said, whatever an older backend leaves out.
 */

const EXACT = { locationLatitude: '46.98626', locationLongitude: '28.85879' };
const CENTRE = {
  locationLatitude: '47.016892',
  locationLongitude: '28.848048',
  locationAccuracy: 'locality',
};

const PROFILE = {
  name: 'Beauty Lab',
  description: 'Hair and nails',
  addressStreet: 'Bulevardul Dacia',
  addressHouseNumber: '27',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2060',
  addressCountry: 'Moldova',
  ...EXACT,
  locationAccuracy: 'address',
  phone: '+37360000001',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 4.8,
  reviewCount: 12,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
};

const CARDS = [
  {
    name: 'Салон',
    path: '/salons/s1/profile',
    read: 'GET /admin/salons/s1',
    save: 'PATCH /admin/salons/s1/profile',
    own: { salonId: 's1', ownerName: 'Ana Rusu' },
    action: 'salon.profile.update',
    targetType: 'salon',
  },
  {
    name: 'Незалежний майстер',
    path: '/independent-masters/m1/profile',
    read: 'GET /admin/masters/m1',
    save: 'PATCH /admin/masters/m1',
    own: { masterId: 'm1', specialization: 'barber', salon: null },
    action: 'master.profile.update',
    targetType: 'master',
  },
];

const WORDS = {
  uk: {
    note: 'приблизно: центр населеного пункту',
    toast:
      'Зміни збережено, але адресу на карті не знайдено: координати — центр населеного пункту.',
    history: ['точна адреса', 'центр населеного пункту'],
  },
  ru: {
    note: 'приблизительно: центр населённого пункта',
    toast:
      'Изменения сохранены, но адрес на карте не найден: координаты — центр населённого пункта.',
    history: ['точный адрес', 'центр населённого пункта'],
  },
  ro: {
    note: 'aproximativ: centrul localității',
    toast:
      'Modificările au fost salvate, dar adresa nu a fost găsită pe hartă: coordonatele sunt centrul localității.',
    history: ['adresa exactă', 'centrul localității'],
  },
};
const SAVED = 'Зміни збережено.';

const coordinates = (page: Page) => page.getByTestId('field-coordinates');
const note = (page: Page) => page.getByTestId('coordinates-note');

/** Changes one field of the form and saves it. */
const saveWith = async (page: Page, field: string, value: string): Promise<void> => {
  await page.getByTestId('profile-edit').click();
  await page.getByTestId(`edit-${field}`).fill(value);
  await page.getByTestId('edit-save').click();
};

for (const { name, path, read, save, own, action, targetType } of CARDS) {
  /** The profile as stored; a save of a new street moves its point to `lookedUp`. */
  const routesOf = (opened: object, lookedUp: object = {}): MockRoutes => {
    let stored = { ...PROFILE, ...own, ...opened };
    return {
      'GET /admin/me': apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email }),
      [read]: () => apiOk(stored),
      [save]: (_url, body) => {
        const { reason, updatedAt, ...patch } = body as Record<string, unknown>;
        stored = { ...stored, ...patch, ...('addressStreet' in patch ? lookedUp : {}) };
        return apiOk(stored);
      },
      'GET /admin/audit': apiOk({
        items: [
          {
            auditId: 'a1',
            adminId: 'e2e-user-sub',
            adminEmail: ADMIN.email,
            targetType,
            targetId: 'x1',
            salonId: null,
            action,
            createdAt: '2026-09-21T10:00:00.000Z',
            changes: [{ field: 'locationAccuracy', before: 'address', after: 'locality' }],
            reason: null,
          },
        ],
        nextCursor: null,
      }),
    };
  };

  for (const { code, name: language } of LANGUAGES) {
    test(`${name}: an address that is not on the map is told after the save and stands on the card, in ${code}`, async ({
      page,
      mockBackend,
    }) => {
      const words = WORDS[code];
      await mockBackend(ADMIN, routesOf({}, CENTRE));
      await signIn(page, ADMIN, path);
      await expect(coordinates(page)).toBeVisible();
      if (code !== 'uk') {
        await switchLanguage(page, language);
      }
      await expect(coordinates(page)).toHaveText('46.98626, 28.85879');
      const told = await listenTo(page.getByTestId('toast'));

      await saveWith(page, 'addressStreet', 'Strada Qazwsxedc');

      const shown = `47.016892, 28.848048 ${words.note}`;
      await expect(coordinates(page)).toHaveText(shown);
      await expect.poll(async () => [...new Set(await told())]).toEqual([words.toast]);

      await page.reload();
      await expect(coordinates(page)).toHaveText(shown);

      await page.locator('[data-testid="card-tab"][href$="/history"]').click();
      const change = page.getByTestId('history-change');
      await expect(change).toContainText(words.history[0]);
      await expect(change).toContainText(words.history[1]);
      await expect(change).not.toContainText(/address|locality/);
    });
  }

  test(`${name}: an edit that leaves the address alone is told as ever, over a point that is approximate`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routesOf(CENTRE));
    await signIn(page, ADMIN, path);
    await expect(note(page)).toHaveText(WORDS.uk.note);
    const told = await listenTo(page.getByTestId('toast'));

    await saveWith(page, 'bufferMinutes', '15');

    await expect(page.getByTestId('field-buffer')).toContainText('15');
    await expect(note(page)).toHaveText(WORDS.uk.note);
    await expect.poll(async () => [...new Set(await told())]).toEqual([SAVED]);
  });

  test(`${name}: an address that is found takes the note away and is told as ever`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routesOf(CENTRE, { ...EXACT, locationAccuracy: 'address' }));
    await signIn(page, ADMIN, path);
    await expect(note(page)).toBeVisible();
    const told = await listenTo(page.getByTestId('toast'));

    await saveWith(page, 'addressStreet', 'Strada Pușkin');

    await expect(coordinates(page)).toHaveText('46.98626, 28.85879');
    await expect.poll(async () => [...new Set(await told())]).toEqual([SAVED]);
  });

  test(`${name}: a point an older admin-api says nothing of reads as exact, after a new address too`, async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, routesOf({ locationAccuracy: undefined }));
    await signIn(page, ADMIN, path);
    await expect(coordinates(page)).toHaveText('46.98626, 28.85879');
    const told = await listenTo(page.getByTestId('toast'));

    await saveWith(page, 'addressStreet', 'Strada Pușkin');

    await expect(page.getByTestId('field-address')).toContainText('Strada Pușkin');
    await expect(coordinates(page)).toHaveText('46.98626, 28.85879');
    await expect.poll(async () => [...new Set(await told())]).toEqual([SAVED]);
  });

  test(`${name}: a profile without coordinates shows «—» alone`, async ({ page, mockBackend }) => {
    await mockBackend(
      ADMIN,
      routesOf({ locationLatitude: null, locationLongitude: null, locationAccuracy: null }),
    );
    await signIn(page, ADMIN, path);

    await expect(coordinates(page)).toHaveText('—');
  });
}
