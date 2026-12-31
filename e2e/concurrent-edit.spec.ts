import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { listenTo } from './fixtures/announcements';
import { ADMIN, expect, goBackTo, LANGUAGES, signIn, test } from './fixtures/app.fixture';
import { leaveUnsaved } from './fixtures/unsaved';

/**
 * Every form edited under `updatedAt` behaves the same: a save refused with `EDIT_CONFLICT` says so
 * and saves nothing more until the form is reloaded; the reload opens it on what was saved
 * meanwhile, and the next save goes under that record's `updatedAt`. A save that lands closes the
 * form and says so. A save answered after the card moved on changes nothing there: it is only told,
 * with the name of whom it was about.
 *
 * Each form's own suite covers what it sends and the reload itself. This one runs all five through
 * the same steps, and adds what was not covered yet: that saving stays shut until the reload, an own
 * Блокування, and a refused one, under the two open forms of a Профіль, what the card itself reads
 * after a refused save, late answers for the forms that were not bound to the card, and a Копія
 * майстра removed meanwhile.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SEEN = '2026-05-02T11:30:00.000Z';
const FRESH = '2026-09-21T09:00:00.000Z';
const SAVED = 'Зміни збережено.';

const salon = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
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
  updatedAt: SEEN,
  ...overrides,
});

const master = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  name: 'Ion Popa',
  description: 'Barber',
  addressStreet: 'Strada Mihai',
  addressHouseNumber: '4',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: '',
  addressZipCode: 'MD-2012',
  addressCountry: 'Moldova',
  locationLatitude: null,
  locationLongitude: null,
  phone: '+37360000002',
  email: 'ion@bookme.md',
  specialization: 'barber',
  timezone: 'Europe/Chisinau',
  rating: 4.6,
  reviewCount: 7,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: null,
  language: 'ro',
  status: 'active',
  deletedAt: null,
  blockedAt: null,
  blockedReason: null,
  shortLinks: { random: null, handle: null },
  salon: null,
  createdAt: '2026-01-10T22:30:00.000Z',
  updatedAt: SEEN,
  ...overrides,
});

const salonMaster = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm2',
  isOwner: false,
  masterName: 'Ion Popa',
  masterAvatar: '',
  email: 'ion@bookme.md',
  specialization: 'barber',
  status: 'ACTIVE',
  commissionPercent: 40,
  bookingForwardDays: 14,
  rating: 4.6,
  reviewCount: 7,
  joinedAt: '2026-02-01T09:00:00.000Z',
  updatedAt: null,
  ...overrides,
});

const OLGA = { masterId: 'm3', masterName: 'Olga Rusu', email: 'olga@bookme.md' };

const service = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 1,
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: SEEN,
  ...overrides,
});

/** A Копія with the master's own price and duration, next to the Каталог's. */
const copy = (overrides: Record<string, unknown> = {}) => ({
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 45,
  price: 700,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  catalog: { durationMinutes: 30, price: 500, isActive: true },
  createdAt: '2026-04-01T09:00:00.000Z',
  updatedAt: SEEN,
  ...overrides,
});

const DICTIONARIES = apiOk({
  serviceCategories: ['haircut', 'styling'],
  specializations: ['barber'],
  serviceCurrencies: ['MDL'],
});

/** The first read is what the form opens on; `again` answers every later one. */
const readThen = (
  first: unknown,
  again: () => MockResponse | Promise<MockResponse>,
): MockRoutes[string] => {
  let reads = 0;
  return () => (reads++ === 0 ? apiOk(first) : again());
};
/** Every later read is what was saved meanwhile. */
const readThenFresh = (first: unknown, fresh: unknown): MockRoutes[string] =>
  readThen(first, () => apiOk(fresh));

/** Refused as a lost race once, then saved. */
const conflictThenSaved = (saved: unknown): MockRoutes[string] => {
  let saves = 0;
  return () => (saves++ === 0 ? apiError(409, 'EDIT_CONFLICT') : apiOk(saved));
};

type FormCase = {
  name: string;
  path: string;
  /** Made for each test: what they answer depends on what was asked before. */
  routes: () => MockRoutes;
  /** The route of the save. */
  save: string;
  open: (page: Page) => Promise<void>;
  /** The form, and the one field the spec types into. */
  form: string;
  field: string;
  saveButton: string;
  /** The first field of the form, and the route its reload reads. */
  first: (page: Page) => Locator;
  reload: string;
  /** The field's value as the form opens, and as it reads after the reload. */
  opened: string;
  fresh: string;
  /** Typed over the fresh value, and sent under the reloaded `updatedAt`: only that field. */
  retyped: string;
  resent: unknown;
};

const FORMS: FormCase[] = [
  {
    name: 'профіль Салону',
    path: '/salons/s1/profile',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/salons/s1': readThenFresh(
        salon(),
        salon({ bufferMinutes: 15, updatedAt: FRESH }),
      ),
      'PATCH /admin/salons/s1/profile': conflictThenSaved(
        salon({ bufferMinutes: 20, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    }),
    save: 'PATCH /admin/salons/s1/profile',
    open: (page) => page.getByTestId('profile-edit').click(),
    form: 'profile-form',
    field: 'edit-bufferMinutes',
    saveButton: 'edit-save',
    first: (page) => page.getByTestId('edit-name'),
    reload: 'GET /admin/salons/s1',
    opened: '10',
    fresh: '15',
    retyped: '20',
    resent: { updatedAt: FRESH, bufferMinutes: 20 },
  },
  {
    name: 'профіль Незалежного майстра',
    path: '/independent-masters/m1/profile',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/masters/m1': readThenFresh(
        master(),
        master({ bufferMinutes: 15, updatedAt: FRESH }),
      ),
      'PATCH /admin/masters/m1': conflictThenSaved(
        master({ bufferMinutes: 20, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    }),
    save: 'PATCH /admin/masters/m1',
    open: (page) => page.getByTestId('profile-edit').click(),
    form: 'profile-form',
    field: 'edit-bufferMinutes',
    saveButton: 'edit-save',
    first: (page) => page.getByTestId('edit-name'),
    reload: 'GET /admin/masters/m1',
    opened: '10',
    fresh: '15',
    retyped: '20',
    resent: { updatedAt: FRESH, bufferMinutes: 20 },
  },
  {
    name: 'Майстер салону',
    path: '/salons/s1/masters/m2/profile',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters/m2': readThenFresh(
        salonMaster(),
        salonMaster({ commissionPercent: 45, updatedAt: FRESH }),
      ),
      'PATCH /admin/salons/s1/masters/m2': conflictThenSaved(
        salonMaster({ commissionPercent: 50, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    }),
    save: 'PATCH /admin/salons/s1/masters/m2',
    open: (page) => page.getByTestId('master-edit').click(),
    form: 'master-form',
    field: 'edit-commissionPercent',
    saveButton: 'edit-save',
    first: (page) => page.getByTestId('edit-specialization').getByRole('combobox'),
    reload: 'GET /admin/salons/s1/masters/m2',
    opened: '40',
    fresh: '45',
    retyped: '50',
    resent: { updatedAt: FRESH, commissionPercent: 50 },
  },
  {
    name: 'позиція Каталогу послуг',
    path: '/salons/s1/services',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/dictionaries': DICTIONARIES,
      'GET /admin/salons/s1/services': apiOk({ items: [service()] }),
      'GET /admin/salons/s1/services/svc1': apiOk(service({ price: 550, updatedAt: FRESH })),
      'PATCH /admin/salons/s1/services/svc1': conflictThenSaved(
        service({ price: 600, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    }),
    save: 'PATCH /admin/salons/s1/services/svc1',
    open: (page) => page.getByTestId('service-edit').click(),
    form: 'service-form',
    field: 'service-price',
    saveButton: 'service-save',
    first: (page) => page.getByTestId('service-name'),
    reload: 'GET /admin/salons/s1/services/svc1',
    opened: '500',
    fresh: '550',
    retyped: '600',
    resent: { updatedAt: FRESH, price: 600 },
  },
  {
    name: 'Копія майстра',
    path: '/salons/s1/masters/m2/services',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
      'GET /admin/salons/s1/services': apiOk({ items: [service()] }),
      'GET /admin/salons/s1/masters/m2/services': readThenFresh(
        { items: [copy()] },
        { items: [copy({ price: 750, updatedAt: FRESH })] },
      ),
      'PATCH /admin/salons/s1/masters/m2/services/svc1': conflictThenSaved(
        copy({ price: 800, updatedAt: '2026-09-21T10:00:00.000Z' }),
      ),
    }),
    save: 'PATCH /admin/salons/s1/masters/m2/services/svc1',
    open: (page) => page.getByTestId('copy-edit').click(),
    form: 'copy-form',
    field: 'copy-price',
    saveButton: 'copy-save',
    first: (page) => page.getByTestId('copy-duration'),
    reload: 'GET /admin/salons/s1/masters/m2/services',
    opened: '700',
    fresh: '750',
    retyped: '800',
    resent: { updatedAt: FRESH, price: 800 },
  },
];

test.describe('конкурентна правка', () => {
  for (const form of FORMS) {
    test(`${form.name}: a conflict saves nothing until the form is reloaded on the fresh record`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, form.routes());
      await signIn(page, ADMIN, form.path);
      const field = page.getByTestId(form.field);
      const save = page.getByTestId(form.saveButton);

      await form.open(page);
      await expect(field).toHaveValue(form.opened);
      await expect(save).toBeDisabled();
      await field.fill('90');
      await save.click();

      await expect(page.getByTestId('edit-conflict')).toBeVisible();
      await expect(field).toHaveValue('90');
      await expect(save).toBeDisabled();
      // Typing more does not open it again: only the reload does.
      await field.fill('95');
      await expect(save).toBeDisabled();

      await page.getByTestId('edit-reload').click();

      await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
      await expect(field).toHaveValue(form.fresh);
      await expect(save).toBeDisabled();

      await field.fill(form.retyped);
      await save.click();

      await expect(page.getByTestId(form.form)).toHaveCount(0);
      await expect(page.getByText(SAVED)).toBeVisible();
      expect(mock.bodies[form.save]?.[1]).toEqual(form.resent);
    });

    test(`${form.name}: the focus goes to «Перезавантажити», and from there to the first field`, async ({
      page,
      mockBackend,
    }) => {
      const routes = form.routes();
      const read = routes[form.reload]!;
      let readable = true;
      const mock = await mockBackend(ADMIN, {
        ...routes,
        [form.reload]: (url, body) => {
          if (!readable) {
            return apiError(500, 'INTERNAL_SERVER_ERROR');
          }
          return typeof read === 'function' ? read(url, body) : read;
        },
      });
      await signIn(page, ADMIN, form.path);
      await form.open(page);
      await page.getByTestId(form.field).fill('90');
      const reload = page.getByTestId('edit-reload');

      // Refused while Enter is still held down: what was typed is not dropped by its repeats.
      await expect(page.getByTestId(form.saveButton)).toBeEnabled();
      await page.getByTestId(form.saveButton).focus();
      await page.keyboard.down('Enter');
      await expect(reload).toBeFocused();
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await expect(page.getByTestId(form.field)).toHaveValue('90');
      await expect(reload).toBeEnabled();

      // Told by a toast, unlike the read the card makes for itself after a refused save.
      readable = false;
      await reload.press('Enter');
      await expect(page.locator('.p-toast-message')).toHaveCount(1);
      await expect(reload).toBeEnabled();
      await expect(reload).toBeFocused();

      readable = true;
      await page.keyboard.press('Enter');
      await expect(page.getByTestId(form.field)).toHaveValue(form.fresh);
      await expect(form.first(page)).toBeFocused();
      expect(mock.bodies[form.save]).toHaveLength(1);
    });
  }
});

/** The two forms whose card has a Блокування in its header, within reach while they are open. */
const PROFILES = [
  {
    name: 'Салон',
    path: '/salons/s1/profile',
    api: '/admin/salons/s1',
    save: 'PATCH /admin/salons/s1/profile',
    row: salon,
  },
  {
    name: 'Незалежний майстер',
    path: '/independent-masters/m1/profile',
    api: '/admin/masters/m1',
    save: 'PATCH /admin/masters/m1',
    row: master,
  },
];

const BLOCKED_AT = '2026-09-20T08:00:00.000Z';
const BLOCKED = {
  status: 'blocked',
  blockedAt: BLOCKED_AT,
  blockedReason: 'Fraud reports',
  updatedAt: BLOCKED_AT,
};
const LIFTED = { updatedAt: '2026-09-20T09:00:00.000Z' };

/** What the Власник, or the Майстер himself, has saved while the form was open. */
const THEIRS = {
  description: 'Written by the owner',
  phone: '+37360000099',
  bookingForwardDays: 45,
  brandColor: '#aa3366',
};

/** Lays the Блокування, or lifts it, and waits until its answer is the card. */
const toggleBlock = async (page: Page, status: 'Заблокований' | 'Активний') => {
  await page.getByTestId('block-open').click();
  await page.getByTestId('reason-input').fill('Fraud reports');
  await page.getByTestId('reason-confirm').click();
  await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
  await expect(page.getByTestId('card-status')).toHaveText(status);
};

test.describe('own Блокування under the open form of a Профіль', () => {
  for (const { name, path, api, save, row } of PROFILES) {
    const routes = (extra: MockRoutes): MockRoutes => ({
      'GET /admin/me': ME,
      [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      ...extra,
    });

    test(`${name}: what was typed stays and is saved alone, under the new \`updatedAt\``, async ({
      page,
      mockBackend,
    }) => {
      // Moved meanwhile as well, and no field of the form.
      const elsewhere = { rating: 1.5, reviewCount: 99, clientVisibility: 'hidden' };
      const mock = await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: apiOk(row()),
          [`POST ${api}/block`]: apiOk(row({ ...BLOCKED, ...elsewhere })),
          [`POST ${api}/unblock`]: apiOk(row({ ...LIFTED, ...elsewhere })),
          [save]: apiOk(row({ ...elsewhere, bufferMinutes: 25, updatedAt: FRESH })),
        }),
      );
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');

      for (const status of ['Заблокований', 'Активний'] as const) {
        await toggleBlock(page, status);
        await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
        await expect(page.getByTestId('edit-bufferMinutes')).toHaveValue('25');
        await expect(page.getByTestId('edit-save')).toBeEnabled();
      }
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      await expect
        .poll(() => mock.bodies[save])
        .toEqual([{ updatedAt: LIFTED.updatedAt, bufferMinutes: 25 }]);
    });

    test(`${name}: what somebody else has saved meanwhile is told and never sent back`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: readThenFresh(row(), row({ ...THEIRS, updatedAt: FRESH })),
          // The change came with the answer to the Блокування; the lifting brings nothing new.
          [`POST ${api}/block`]: apiOk(row({ ...BLOCKED, ...THEIRS })),
          [`POST ${api}/unblock`]: apiOk(row({ ...LIFTED, ...THEIRS })),
          [save]: apiOk(
            row({ ...THEIRS, bufferMinutes: 25, updatedAt: '2026-09-21T10:00:00.000Z' }),
          ),
        }),
      );
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');

      for (const status of ['Заблокований', 'Активний'] as const) {
        await toggleBlock(page, status);
        await expect(page.getByTestId('edit-conflict')).toBeVisible();
        await expect(page.getByTestId('edit-bufferMinutes')).toHaveValue('25');
        await expect(page.getByTestId('edit-save')).toBeDisabled();
        // Nobody pressed «Зберегти»: the focus stays where the dialog has left it.
        await expect(page.getByTestId('block-open')).toBeFocused();
      }
      // Typing more does not open it again: only the reload does.
      await page.getByTestId('edit-bufferMinutes').fill('30');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await page.getByTestId('edit-reload').click();

      await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
      for (const [field, value] of Object.entries(THEIRS)) {
        await expect(page.getByTestId(`edit-${field}`)).toHaveValue(String(value));
      }
      await expect(page.getByTestId('edit-bufferMinutes')).toHaveValue('10');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await page.getByTestId('edit-bufferMinutes').fill('25');
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      // The only save there was, and none of the old values in it.
      await expect.poll(() => mock.bodies[save]).toEqual([{ updatedAt: FRESH, bufferMinutes: 25 }]);
    });

    test(`${name}: with nothing typed there is nothing to save after a lifting`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: apiOk(row(BLOCKED)),
          [`POST ${api}/unblock`]: apiOk(row({ ...LIFTED, ...THEIRS })),
        }),
      );
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await expect(page.getByTestId('edit-save')).toBeDisabled();

      await toggleBlock(page, 'Активний');

      await expect(page.getByTestId('edit-conflict')).toBeVisible();
      await expect(page.getByTestId('edit-save')).toBeDisabled();
    });

    test(`${name}: a save refused after the Блокування waits for the reload, whatever its lifting brings`, async ({
      page,
      mockBackend,
    }) => {
      let state: Record<string, unknown> = {};
      const mock = await mockBackend(
        ADMIN,
        routes({
          [`GET ${api}`]: () => apiOk(row(state)),
          [`POST ${api}/block`]: () => {
            // The other save comes right after it, so the card reads both once its own is refused.
            state = { ...BLOCKED, ...THEIRS, updatedAt: FRESH };
            return apiOk(row(BLOCKED));
          },
          [`POST ${api}/unblock`]: () => {
            state = { ...THEIRS, updatedAt: FRESH };
            return apiOk(row(LIFTED));
          },
          [save]: conflictThenSaved(
            row({ ...THEIRS, bufferMinutes: 25, updatedAt: '2026-09-21T10:00:00.000Z' }),
          ),
        }),
      );
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');
      await toggleBlock(page, 'Заблокований');
      await page.getByTestId('edit-save').click();
      await expect(page.getByTestId('edit-conflict')).toBeVisible();

      await toggleBlock(page, 'Активний');
      await expect(page.getByTestId('edit-conflict')).toBeVisible();
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await page.getByTestId('edit-reload').click();
      await expect(page.getByTestId('edit-description')).toHaveValue(THEIRS.description);
      await page.getByTestId('edit-bufferMinutes').fill('25');
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      await expect
        .poll(() => mock.bodies[save])
        .toEqual([
          { updatedAt: BLOCKED_AT, bufferMinutes: 25 },
          { updatedAt: FRESH, bufferMinutes: 25 },
        ]);
    });
  }
});

const tab = (page: Page, path: string) =>
  page.locator(`a[data-testid="card-tab"][href$="/${path}"]`);

test.describe('a Блокування refused under the open form of a Профіль', () => {
  for (const { name, path, api, save, row } of PROFILES) {
    /** A colleague was first: the card reads the profile as `now`. */
    const routes = (now: Record<string, unknown>, saved: Record<string, unknown>): MockRoutes => ({
      'GET /admin/me': ME,
      [`GET ${api}`]: readThenFresh(row(), row(now)),
      [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
      [`POST ${api}/block`]: apiError(409, 'PROFILE_ALREADY_BLOCKED'),
      [save]: apiOk(row({ ...now, ...saved })),
    });

    test(`${name}: what was typed stays and is saved when only the Блокування is new`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, routes(BLOCKED, { bufferMinutes: 25 }));
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');

      await toggleBlock(page, 'Заблокований');

      await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
      await expect(page.getByTestId('edit-bufferMinutes')).toHaveValue('25');
      await page.getByTestId('edit-save').click();
      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      await expect
        .poll(() => mock.bodies[save])
        .toEqual([{ updatedAt: BLOCKED_AT, bufferMinutes: 25 }]);
    });

    test(`${name}: what somebody else has saved meanwhile is told and never sent back`, async ({
      page,
      mockBackend,
    }) => {
      const now = { ...BLOCKED, ...THEIRS, updatedAt: FRESH };
      const mock = await mockBackend(ADMIN, routes(now, { bufferMinutes: 25 }));
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');

      await toggleBlock(page, 'Заблокований');

      await expect(page.getByTestId('edit-conflict')).toBeVisible();
      await expect(page.getByTestId('edit-bufferMinutes')).toHaveValue('25');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await page.getByTestId('edit-reload').click();
      await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
      for (const [field, value] of Object.entries(THEIRS)) {
        await expect(page.getByTestId(`edit-${field}`)).toHaveValue(String(value));
      }
      await page.getByTestId('edit-bufferMinutes').fill('25');
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      await expect.poll(() => mock.bodies[save]).toEqual([{ updatedAt: FRESH, bufferMinutes: 25 }]);
    });
  }
});

/**
 * A save refused with `EDIT_CONFLICT` tells the panel that the profile has moved. The card reads it
 * again behind the form, so that «Скасувати» leaves the profile as it is now. Nobody waits for that
 * read: it changes nothing that was typed, says nothing when it fails, and gives way to every later
 * answer. The same read after an own deletion of a photo is in media.spec.ts.
 */
test.describe('a refused save, and the card behind the form', () => {
  const RENAMED = 'Renamed meanwhile';
  const OWNER = { name: RENAMED, description: 'Written by the owner', updatedAt: FRESH };
  const CARDS = [
    {
      name: 'Салон',
      path: '/salons/s1/profile',
      read: 'GET /admin/salons/s1',
      save: 'PATCH /admin/salons/s1/profile',
      open: 'profile-edit',
      form: 'profile-form',
      field: 'edit-bufferMinutes',
      moved: 'field-description',
      opened: salon(),
      movedFrom: 'Hair and nails',
      fresh: salon(OWNER),
      movedTo: OWNER.description,
      saved: salon({ ...OWNER, bufferMinutes: 25, updatedAt: '2026-09-21T10:00:00.000Z' }),
      sent: { bufferMinutes: 25 },
    },
    {
      name: 'Незалежний майстер',
      path: '/independent-masters/m1/profile',
      read: 'GET /admin/masters/m1',
      save: 'PATCH /admin/masters/m1',
      open: 'profile-edit',
      form: 'profile-form',
      field: 'edit-bufferMinutes',
      moved: 'field-description',
      opened: master(),
      movedFrom: 'Barber',
      fresh: master(OWNER),
      movedTo: OWNER.description,
      saved: master({ ...OWNER, bufferMinutes: 25, updatedAt: '2026-09-21T10:00:00.000Z' }),
      sent: { bufferMinutes: 25 },
    },
    {
      name: 'Майстер салону',
      path: '/salons/s1/masters/m2/profile',
      read: 'GET /admin/salons/s1/masters/m2',
      save: 'PATCH /admin/salons/s1/masters/m2',
      /** The card reads his Салон beside him. */
      routes: { 'GET /admin/salons/s1': apiOk(salon()) } as MockRoutes,
      open: 'master-edit',
      form: 'master-form',
      field: 'edit-commissionPercent',
      moved: 'field-specialization',
      opened: salonMaster(),
      movedFrom: 'Барбер',
      fresh: salonMaster({
        masterName: RENAMED,
        specialization: 'nail_specialist',
        updatedAt: FRESH,
      }),
      movedTo: 'Майстер нігтьового сервісу',
      saved: salonMaster({
        specialization: 'nail_specialist',
        commissionPercent: 25,
        updatedAt: '2026-09-21T10:00:00.000Z',
      }),
      sent: { commissionPercent: 25 },
    },
  ];

  const conflictOf = (page: Page) => page.getByTestId('edit-conflict');

  for (const card of CARDS) {
    const typeAndSave = async (page: Page) => {
      await page.getByTestId(card.open).click();
      await page.getByTestId(card.field).fill('25');
      await page.getByTestId('edit-save').click();
    };

    test(`${card.name}: «Скасувати» leaves the profile as it is now, and the next save goes through`, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(apiOk(card.fresh));
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        ...card.routes,
        [card.read]: readThen(card.opened, late.respond),
        [card.save]: conflictThenSaved(card.saved),
      });
      await signIn(page, ADMIN, card.path);
      await expect(page.getByTestId(card.moved)).toHaveText(card.movedFrom);
      await typeAndSave(page);

      // The banner does not wait for the read, and the read takes nothing from the form.
      await expect(conflictOf(page)).toBeVisible();
      await late.requested;
      await expect(page.getByTestId(card.field)).toHaveValue('25');
      await late.release();
      await expect(page.getByTestId('card-title')).toHaveText(RENAMED);
      await expect(conflictOf(page)).toBeVisible();
      await expect(page.getByTestId(card.field)).toHaveValue('25');
      await expect(page.getByTestId('edit-save')).toBeDisabled();

      await page.getByTestId('edit-cancel').click();
      await expect(page.getByTestId(card.moved)).toHaveText(card.movedTo);
      await typeAndSave(page);

      await expect(page.getByTestId(card.form)).toHaveCount(0);
      await expect
        .poll(() => mock.bodies[card.save])
        .toEqual([
          { updatedAt: (card.opened as { updatedAt: string | null }).updatedAt, ...card.sent },
          { updatedAt: FRESH, ...card.sent },
        ]);
    });

    test(`${card.name}: a read that lands under the next form sends none of the old values`, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(apiOk(card.fresh));
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        ...card.routes,
        [card.read]: readThen(card.opened, late.respond),
        [card.save]: conflictThenSaved(card.saved),
      });
      await signIn(page, ADMIN, card.path);
      await typeAndSave(page);
      await expect(conflictOf(page)).toBeVisible();
      await late.requested;
      await page.getByTestId('edit-cancel').click();
      await page.getByTestId(card.open).click();
      await page.getByTestId(card.field).fill('30');
      await expect(conflictOf(page)).toHaveCount(0);

      await late.release();

      await expect(conflictOf(page)).toBeVisible();
      await expect(page.getByTestId(card.field)).toHaveValue('30');
      await expect(page.getByTestId('edit-save')).toBeDisabled();
      await expect.poll(() => mock.bodies[card.save]).toHaveLength(1);
    });

    test(`${card.name}: a read that fails changes nothing and says nothing`, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        ...card.routes,
        [card.read]: readThen(card.opened, late.respond),
        [card.save]: apiError(409, 'EDIT_CONFLICT'),
        'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
      });
      await signIn(page, ADMIN, card.path);
      await expect(page.getByTestId(card.moved)).toHaveText(card.movedFrom);
      const told = await listenTo(page.locator('p-toast'));
      await typeAndSave(page);
      await expect(conflictOf(page)).toBeVisible();
      await late.requested;
      await late.release();

      await expect(page.getByTestId(card.field)).toHaveValue('25');
      await page.getByTestId('edit-cancel').click();
      // A read of the card's own, drawn after the failure had its chance to be told.
      await tab(page, 'history').click();
      await expect(page.getByTestId('history-empty')).toBeVisible();
      expect(await told()).toEqual([]);
      await tab(page, 'profile').click();
      await expect(page.getByTestId(card.moved)).toHaveText(card.movedFrom);
    });
  }

  for (const { name, path, api, save, row } of PROFILES) {
    const theirBlock = { ...BLOCKED, blockedReason: 'Laid by a colleague' };

    test(`${name}: an open «Заблокувати» stays one when the read brings a colleague’s Блокування`, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(apiOk(row(theirBlock)));
      // No route for a lifting: sent, it would fail the test as unmatched.
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: readThen(row(), late.respond),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 3 }),
        [save]: apiError(409, 'EDIT_CONFLICT'),
        [`POST ${api}/block`]: apiError(409, 'PROFILE_ALREADY_BLOCKED'),
      });
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');
      await page.getByTestId('edit-save').click();
      await expect(conflictOf(page)).toBeVisible();
      await late.requested;
      await page.getByTestId('block-open').click();
      await page.getByTestId('reason-input').fill('Fraud reports');
      await expect(page.getByTestId('block-upcoming')).toBeVisible();

      await late.release();

      await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
      await expect(page.getByTestId('block-open')).toHaveText('Зняти Блокування');
      await expect(page.getByTestId('reason-confirm')).toHaveText('Заблокувати');
      // The profile takes no new Записи now, so their number is read once more.
      await expect
        .poll(() => mock.bodies[`GET ${api}/appointments/upcoming-count`])
        .toHaveLength(2);
      await expect(page.getByTestId('block-upcoming')).toBeVisible();
      await expect(page.getByTestId('reason-input')).toHaveValue('Fraud reports');
      await page.getByTestId('reason-confirm').click();

      await expect
        .poll(() => mock.bodies[`POST ${api}/block`])
        .toEqual([{ reason: 'Fraud reports' }]);
      await expect(page.getByText('Профіль уже заблоковано.')).toBeVisible();
    });

    test(`${name}: a read that lands after an own Блокування does not lift it on the card`, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(apiOk(row({ ...THEIRS, updatedAt: FRESH })));
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [`GET ${api}`]: readThen(row(), late.respond),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 0 }),
        [save]: apiError(409, 'EDIT_CONFLICT'),
        [`POST ${api}/block`]: apiOk(row({ ...THEIRS, ...BLOCKED })),
        'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
      });
      await signIn(page, ADMIN, path);
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');
      await page.getByTestId('edit-save').click();
      await expect(conflictOf(page)).toBeVisible();
      await late.requested;
      await toggleBlock(page, 'Заблокований');
      await page.getByTestId('edit-cancel').click();

      await late.release();
      // A read of the card's own, drawn after the late one had its chance.
      await tab(page, 'history').click();
      await expect(page.getByTestId('history-empty')).toBeVisible();

      await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
      await expect(page.getByTestId('card-blocked-banner')).toContainText('Fraud reports');
    });
  }

  test('a Незалежний майстер who has joined a Ростер meanwhile: what was typed is not left for his other card', async ({
    page,
    mockBackend,
  }) => {
    const late = holdResponse(
      apiOk(
        master({
          updatedAt: FRESH,
          salon: {
            salonId: 's1',
            name: 'Beauty Lab',
            status: 'active',
            current: true,
            joinedAt: FRESH,
            leftAt: null,
          },
        }),
      ),
    );
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': readThen(master(), late.respond),
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 4 }),
      'PATCH /admin/masters/m1': apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/profile');
    await page.getByTestId('profile-edit').click();
    await page.getByTestId('edit-description').fill('Barber and stylist');
    await page.getByTestId('edit-save').click();
    await expect(conflictOf(page)).toBeVisible();
    await late.requested;

    await late.release();
    // Asked and drawn after the read had its chance.
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('block-upcoming')).toContainText('4');
    await page.getByTestId('reason-cancel').click();

    await expect(page).toHaveURL(/\/independent-masters\/m1\/profile$/);
    await expect(page.getByTestId('edit-description')).toHaveValue('Barber and stylist');
  });
});

test.describe('конкурентна правка, answered after the card moved on', () => {
  test('a Каталог save of one Салон neither closes the next Салон’s form nor lands in its Каталог', async ({
    page,
    mockBackend,
  }) => {
    const lateSave = holdResponse(apiOk(service({ price: 600, updatedAt: FRESH })));
    const manicure = service({ serviceId: 'svc9', name: 'Manicure', price: 300 });
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s2': apiOk(salon({ salonId: 's2', name: 'Nail Studio' })),
      'GET /admin/dictionaries': DICTIONARIES,
      'GET /admin/salons/s1/services': apiOk({ items: [service()] }),
      'GET /admin/salons/s2/services': apiOk({ items: [manicure] }),
      'PATCH /admin/salons/s1/services/svc1': lateSave.respond,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-edit').click();
    await page.getByTestId('service-price').fill('600');
    await page.getByTestId('service-save').click();
    await lateSave.requested;

    await goBackTo(page, '/salons/s2/services');
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
    // The form was the last Салон's; this one opens on its table, and on its own form.
    await expect(page.getByTestId('service-form')).toHaveCount(0);
    await page.getByTestId('service-edit').click();
    await page.getByTestId('service-price').fill('350');

    await lateSave.release();
    await expect(page.locator('.p-toast-message')).toHaveText([`${SAVED} Beauty Lab`]);
    // A read of this card's own, drawn after the late answer.
    await tab(page, 'history').click();
    await leaveUnsaved(page);
    await expect(page.getByTestId('history-empty')).toBeVisible();
    await tab(page, 'services').click();

    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-row-name')).toHaveText('Manicure');
    await expect(page.getByTestId('service-row-price')).toContainText('300');
  });

  test('an «Активувати» refused for one Салон is told, and neither reads its service anew nor touches the next one’s', async ({
    page,
    mockBackend,
  }) => {
    const lateRefusal = holdResponse(apiError(409, 'EDIT_CONFLICT'));
    const manicure = service({ serviceId: 'svc9', name: 'Manicure', isActive: false });
    // No route for a read of `svc1`: asked for, it would fail the test as unmatched.
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s2': apiOk(salon({ salonId: 's2', name: 'Nail Studio' })),
      'GET /admin/dictionaries': DICTIONARIES,
      'GET /admin/salons/s1/services': apiOk({ items: [service({ isActive: false })] }),
      'GET /admin/salons/s2/services': apiOk({ items: [manicure] }),
      'PATCH /admin/salons/s1/services/svc1': lateRefusal.respond,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/services');

    await page.getByTestId('service-activate').click();
    await lateRefusal.requested;
    await goBackTo(page, '/salons/s2/services');
    await expect(page.getByTestId('service-row-name')).toHaveText('Manicure');
    await expect(page.getByTestId('service-activate')).toBeEnabled();

    await lateRefusal.release();
    await expect(page.locator('.p-toast-message')).toHaveText([
      'Зміни не збережено. Beauty Lab Дані тим часом змінив хтось інший.',
    ]);
    // A read of this card's own, drawn after the late answer.
    await tab(page, 'history').click();
    await expect(page.getByTestId('history-empty')).toBeVisible();
    await tab(page, 'services').click();
    await expect(page.getByTestId('service-row')).toHaveCount(1);
    await expect(page.getByTestId('service-row-name')).toHaveText('Manicure');
  });

  test('a Копія save of one Майстер салону neither closes the next one’s form nor lands in his Копії', async ({
    page,
    mockBackend,
  }) => {
    const lateSave = holdResponse(apiOk(copy({ price: 800, updatedAt: FRESH })));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
      'GET /admin/salons/s1/masters/m3': apiOk(salonMaster(OLGA)),
      'GET /admin/salons/s1/services': apiOk({ items: [service()] }),
      'GET /admin/salons/s1/masters/m2/services': apiOk({ items: [copy()] }),
      'GET /admin/salons/s1/masters/m3/services': apiOk({ items: [copy({ price: 650 })] }),
      'PATCH /admin/salons/s1/masters/m2/services/svc1': lateSave.respond,
      'GET /admin/reviews': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/services');

    await page.getByTestId('copy-edit').click();
    await page.getByTestId('copy-price').fill('800');
    await page.getByTestId('copy-save').click();
    await lateSave.requested;

    await goBackTo(page, '/salons/s1/masters/m3/services');
    await expect(page.getByTestId('card-title')).toHaveText('Olga Rusu');
    await expect(page.getByTestId('copy-form')).toHaveCount(0);
    await page.getByTestId('copy-edit').click();
    await expect(page.getByTestId('copy-price')).toHaveValue('650');
    await page.getByTestId('copy-price').fill('680');

    await lateSave.release();
    await expect(page.locator('.p-toast-message')).toHaveText([`${SAVED} Ion Popa`]);
    // This Майстер's own form is still open, as typed.
    await expect(page.getByTestId('copy-form')).toBeVisible();
    await expect(page.getByTestId('copy-price')).toHaveValue('680');
    await page.getByTestId('copy-cancel').click();
    await tab(page, 'reviews').click();
    await expect(page.getByTestId('reviews-empty')).toBeVisible();
    await tab(page, 'services').click();

    await expect(page.getByTestId('copy-row-price')).toContainText('650 MDL');
  });
});

test.describe('Копія майстра removed meanwhile', () => {
  const routes = (extra: MockRoutes): MockRoutes => ({
    'GET /admin/me': ME,
    'GET /admin/salons/s1': apiOk(salon()),
    'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
    'GET /admin/salons/s1/services': apiOk({ items: [service()] }),
    ...extra,
  });

  const NOT_THERE = apiError(404, 'NOT_FOUND');
  const COPIES = '/admin/salons/s1/masters/m2/services';
  const GONE = {
    uk: 'Копію послуги «Haircut» уже прибрано.',
    ru: 'Копия услуги «Haircut» уже убрана.',
    ro: 'Copia serviciului „Haircut” a fost deja eliminată.',
  };

  const saveAnotherPrice = async (page: Page): Promise<void> => {
    await page.getByTestId('copy-edit').click();
    await page.getByTestId('copy-price').fill('800');
    await page.getByTestId('copy-save').click();
  };

  for (const { code } of LANGUAGES) {
    test.describe(`in ${code}`, () => {
      test.beforeEach(({ page }) =>
        page.addInitScript(
          (language) => localStorage.setItem('bookme.admin.language', language),
          code,
        ),
      );

      const expectGone = async (page: Page): Promise<void> => {
        await expect(page.getByTestId('copy-form')).toHaveCount(0);
        await expect(page.getByTestId('copies-empty')).toBeVisible();
        // By name, and nothing beside it.
        await expect(page.locator('.p-toast-message')).toHaveText([GONE[code]]);
      };

      test('a save refused as NOT_FOUND closes the form, drops the row and says so by name', async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(
          ADMIN,
          routes({
            [`GET ${COPIES}`]: apiOk({ items: [copy()] }),
            [`PATCH ${COPIES}/svc1`]: NOT_THERE,
          }),
        );
        await signIn(page, ADMIN, '/salons/s1/masters/m2/services');

        await saveAnotherPrice(page);

        await expectGone(page);
      });

      test('a reload that no longer finds it closes the form, drops the row and says so by name', async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(
          ADMIN,
          routes({
            [`GET ${COPIES}`]: readThenFresh({ items: [copy()] }, { items: [] }),
            [`PATCH ${COPIES}/svc1`]: apiError(409, 'EDIT_CONFLICT'),
          }),
        );
        await signIn(page, ADMIN, '/salons/s1/masters/m2/services');

        await saveAnotherPrice(page);
        await expect(page.getByTestId('edit-conflict')).toBeVisible();
        await page.getByTestId('edit-reload').click();

        await expectGone(page);
      });
    });
  }

  test('a save refused as NOT_FOUND is told though its tab has been left meanwhile', async ({
    page,
    mockBackend,
  }) => {
    const lateRefusal = holdResponse(NOT_THERE);
    await mockBackend(
      ADMIN,
      routes({
        [`GET ${COPIES}`]: apiOk({ items: [copy()] }),
        [`PATCH ${COPIES}/svc1`]: lateRefusal.respond,
      }),
    );
    await signIn(page, ADMIN, '/salons/s1/masters/m2/services');

    await saveAnotherPrice(page);
    await lateRefusal.requested;
    await tab(page, 'profile').click();
    await expect(page.getByTestId('field-commission')).toBeVisible();
    await lateRefusal.release();

    await expect(page.locator('.p-toast-message')).toHaveText([
      `Зміни не збережено. Ion Popa ${GONE.uk}`,
    ]);
  });
});
