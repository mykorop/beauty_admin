import type { Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import {
  ADMIN,
  EMPTY_STATS,
  expect,
  goBackTo,
  LANGUAGES,
  NO_DETAILED_STATS,
  signIn,
  submitPassword,
  submitTotp,
  test,
} from './fixtures/app.fixture';
import { VALID_TOTP } from './fixtures/cognito-mock';
import { holdFade } from './fixtures/dialog-fade';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';
import { holdRenewal } from './fixtures/stored-session';

/**
 * Every «дія з причиною» behaves the same, whatever it acts on: while it is on its way nothing can
 * confirm it again and nothing closes its dialog; the backend agreeing closes the dialog, says so
 * where the action has words for it, and the screen shows the answer at once; a refusal leaves the
 * dialog open with the reason as typed, to be corrected and sent again. Once its page has been left
 * the outcome is told wherever the administrator is by then, with the name of whom it was about; so
 * is a moved Запис, which has a dialog of its own.
 *
 * Each action's own suite covers what it sends and most refusals. This one runs every action
 * through the same steps, and adds what is theirs alone to cover: an answer held by the mock and let
 * go at a chosen moment, and the refusals no suite had yet.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const BLOCKED = { status: 'blocked', blockedAt: '2026-09-22T08:00:00.000Z', blockedReason: 'Spam' };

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
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

const NAIL_STUDIO = { salonId: 's2', name: 'Nail Studio', ownerName: 'Olga Rusu' };

/** The added «Beauty Lab», with the Основний салон of its Власник Заблокований or active again. */
const addedSalon = (primaryBlocked: boolean) => ({
  isPrimary: false,
  otherSalons: [
    { salonId: 'owner-1', name: 'Atelier Ana', isPrimary: true, blocked: primaryBlocked },
  ],
});
/** «Beauty Lab» as the Основний салон, with `count` added ones. */
const primarySalon = (count: number) => ({
  isPrimary: true,
  otherSalons: Array.from({ length: count }, (_, index) => ({
    salonId: `added-${index}`,
    name: 'Nail Studio',
    isPrimary: false,
    blocked: false,
  })),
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
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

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

/** Two days ago, so every visit has begun and can be closed too. */
const DAY = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);

const appointment = (overrides: Record<string, unknown> = {}) => ({
  appointmentId: 'a1',
  startTime: `${DAY}T06:00:00Z`,
  endTime: `${DAY}T06:45:00Z`,
  status: 'BOOKED',
  clientName: 'Maria Client',
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  ...overrides,
});

const details = (overrides: Record<string, unknown> = {}) => ({
  ...appointment(),
  updatedAt: '2026-09-20T10:00:00.000Z',
  timezone: 'Europe/Chisinau',
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  ...overrides,
});

const review = (overrides: Record<string, unknown> = {}) => ({
  reviewId: 'r1',
  appointmentId: 'appt-1',
  clientId: 'client-1',
  clientName: 'Maria Client',
  masterId: 'm1',
  salonId: 's1',
  masterRating: 1,
  salonRating: 2,
  comment: 'Rude and late',
  createdAt: '2026-09-21T10:00:00.000Z',
  hiddenAt: null,
  hiddenReason: null,
  ...overrides,
});
const HIDDEN = { hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Образи' };

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/salon_images/s1/gallery/a.jpg';
const OTHER_PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/salon_images/s1/gallery/b.jpg';
const media = (images: string[]) => ({ avatarUrl: null, images, certificates: [] });

/** A Копія майстра of «Стрижка», with his own price and length. */
const COPY = {
  serviceId: 'svc1',
  name: 'Стрижка',
  description: '',
  category: 'haircut',
  durationMinutes: 45,
  price: 350,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  catalog: { durationMinutes: 30, price: 300, isActive: true },
  createdAt: '2026-04-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
};

const salonCardRoutes = (overrides: Record<string, unknown> = {}, count = 0): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon(overrides)),
  'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count }),
});

const appointmentRoutes = (): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk(salon()),
  'GET /admin/salons/s1/masters': apiOk({ items: [salonMaster()] }),
  'GET /admin/salons/s1/appointments': apiOk({
    timezone: 'Europe/Chisinau',
    items: [appointment()],
  }),
  'GET /admin/appointments/a1': apiOk(details()),
});

const reviewRoutes = (hidden: boolean): MockRoutes => ({
  'GET /admin/me': ME,
  'GET /admin/salons': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
  'GET /admin/masters': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [] }),
  'GET /admin/reviews': apiOk({ items: [review(hidden ? HIDDEN : {})], nextCursor: null }),
});

const openAppointment = async (page: Page, status: string): Promise<void> => {
  await page.getByTestId('appointment-row').first().click();
  await page.getByTestId(`appointment-action-${status}`).click();
};

type ReasonActionCase = {
  /** What the action is, as the spec names it. */
  name: string;
  path: string;
  routes: MockRoutes;
  /** The route of the action itself. */
  action: string;
  answer: MockResponse;
  open: (page: Page) => Promise<void>;
  reason: string;
  /** How the success is told, for the actions that tell it. */
  toast?: string;
  /** How it is told once the page has been left, for the one that says nothing on its own page. */
  toastOnceLeft?: string;
  /** Whom it is about, as it is told once the page has been left. */
  named: string;
  /** What the answer changed on screen. */
  landed: (page: Page) => Promise<void>;
  /** A refusal no other suite covers for this action yet, and what it left alone. */
  refusal?: { answer: MockResponse; worded: string; untouched: (page: Page) => Promise<void> };
};

const status = (text: string) => async (page: Page) =>
  expect(page.getByTestId('card-status')).toHaveText(text);

const CASES: ReasonActionCase[] = [
  {
    name: 'Блокування Салону',
    path: '/salons/s1/profile',
    routes: salonCardRoutes(),
    action: 'POST /admin/salons/s1/block',
    answer: apiOk(salon(BLOCKED)),
    open: (page) => page.getByTestId('block-open').click(),
    reason: 'Spam',
    toast: 'Профіль заблоковано.',
    named: 'Beauty Lab',
    landed: status('Заблокований'),
  },
  {
    name: 'Блокування Незалежного майстра',
    path: '/independent-masters/m1/profile',
    routes: {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(master()),
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }),
    },
    action: 'POST /admin/masters/m1/block',
    answer: apiOk(master(BLOCKED)),
    open: (page) => page.getByTestId('block-open').click(),
    reason: 'Spam',
    toast: 'Профіль заблоковано.',
    named: 'Ion Popa',
    landed: status('Заблокований'),
    refusal: {
      answer: apiError(500, 'INTERNAL_SERVER_ERROR'),
      worded: 'Помилка на сервері. Спробуйте пізніше.',
      untouched: status('Активний'),
    },
  },
  {
    name: 'зняття Блокування Клієнта',
    path: '/clients/c1/profile',
    routes: { 'GET /admin/me': ME, 'GET /admin/clients/c1': apiOk(client(BLOCKED)) },
    action: 'POST /admin/clients/c1/unblock',
    answer: apiOk(client()),
    open: (page) => page.getByTestId('block-open').click(),
    reason: 'Documents received',
    toast: 'Блокування знято.',
    named: 'Maria Rusu',
    landed: status('Активний'),
    refusal: {
      answer: apiError(500, 'INTERNAL_SERVER_ERROR'),
      worded: 'Помилка на сервері. Спробуйте пізніше.',
      untouched: status('Заблокований'),
    },
  },
  {
    name: 'Масове скасування',
    path: '/salons/s1/profile',
    routes: salonCardRoutes(BLOCKED, 3),
    action: 'POST /admin/salons/s1/appointments/cancel-upcoming',
    answer: apiOk({ cancelled: 3, failed: 0, remaining: 0 }),
    open: (page) => page.getByTestId('upcoming-cancel-open').click(),
    reason: 'Салон заблоковано',
    toast: 'Скасовано Записів: 3.',
    named: 'Beauty Lab',
    landed: (page) => expect(page.getByTestId('card-upcoming-banner')).toHaveCount(0),
  },
  {
    name: 'скасування Запису',
    path: '/salons/s1/appointments',
    routes: appointmentRoutes(),
    action: 'PATCH /admin/appointments/a1',
    answer: apiOk(details({ status: 'CANCELLED' })),
    open: (page) => openAppointment(page, 'CANCELLED'),
    reason: 'Салон не відповідає',
    toast: 'Запис скасовано.',
    named: 'Maria Client',
    landed: (page) => expect(page.getByTestId('appointment-row-status')).toHaveText('Скасовано'),
  },
  {
    name: '«завершено» для Запису',
    path: '/salons/s1/appointments',
    routes: appointmentRoutes(),
    action: 'PATCH /admin/appointments/a1',
    answer: apiOk(details({ status: 'COMPLETED' })),
    open: (page) => openAppointment(page, 'COMPLETED'),
    reason: 'Клієнт прийшов із запізненням',
    toast: 'Візит позначено як завершений.',
    named: 'Maria Client',
    landed: (page) => expect(page.getByTestId('appointment-row-status')).toHaveText('Завершено'),
    refusal: {
      answer: apiError(409, 'EDIT_CONFLICT'),
      worded: 'Запис тим часом змінився. Тепер показано його теперішній стан.',
      untouched: (page) =>
        expect(page.getByTestId('appointment-row-status')).toHaveText('Заброньовано'),
    },
  },
  {
    name: 'приховання Відгуку',
    path: '/reviews?salonId=s1',
    routes: reviewRoutes(false),
    action: 'POST /admin/reviews/r1/hide',
    answer: apiOk(review(HIDDEN)),
    open: (page) => page.getByTestId('review-hide').click(),
    reason: 'Образи',
    toast: 'Відгук приховано.',
    named: 'Maria Client',
    landed: (page) => expect(page.getByTestId('review-state')).toHaveText('Прихований'),
  },
  {
    name: 'повернення Відгуку',
    path: '/reviews?salonId=s1',
    routes: reviewRoutes(true),
    action: 'POST /admin/reviews/r1/unhide',
    answer: apiOk(review()),
    open: (page) => page.getByTestId('review-unhide').click(),
    reason: 'Помилково приховано',
    toast: 'Відгук повернуто.',
    named: 'Maria Client',
    landed: (page) => expect(page.getByTestId('review-state')).toHaveText('Видимий'),
    refusal: {
      answer: apiError(409, 'REVIEW_MODERATION_RETRY_LATER'),
      worded: 'Рейтинг змінювався під час дії, тож нічого не записано. Спробуйте ще раз.',
      untouched: (page) => expect(page.getByTestId('review-state')).toHaveText('Прихований'),
    },
  },
  {
    name: 'Видалення вмісту',
    path: '/salons/s1/media',
    routes: {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/media': apiOk(media([PHOTO, OTHER_PHOTO])),
    },
    action: 'DELETE /admin/salons/s1/images',
    answer: apiOk(media([OTHER_PHOTO])),
    open: (page) => page.getByTestId('media-photo-delete').first().click(),
    reason: 'Порушує правила платформи',
    toastOnceLeft: 'Файл видалено.',
    named: 'Beauty Lab',
    landed: (page) => expect(page.getByTestId('media-photo')).toHaveCount(1),
  },
  {
    name: 'прибирання Копії майстра',
    path: '/salons/s1/masters/m2/services',
    routes: {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
      'GET /admin/salons/s1/services': apiOk({ items: [], bookingCounts: {} }),
      'GET /admin/salons/s1/masters/m2/services': apiOk({ items: [COPY], bookingCounts: {} }),
    },
    action: 'DELETE /admin/salons/s1/masters/m2/services/svc1',
    answer: apiOk({ removed: true, serviceId: 'svc1' }),
    open: (page) => page.getByTestId('copy-remove').click(),
    reason: 'Салон просив телефоном',
    toast: 'Копію прибрано.',
    named: 'Ion Popa',
    landed: (page) => expect(page.getByTestId('copies-empty')).toBeVisible(),
    refusal: {
      answer: apiError(409, 'SALON_DELETED'),
      worded: 'Салон видалено — змінювати його не можна.',
      untouched: (page) => expect(page.getByTestId('copy-row')).toHaveCount(1),
    },
  },
  {
    name: 'вилучення зі Списку майстрів',
    path: '/salons/s1/masters/m2/profile',
    // Made anew for each test: the card reads him once more when he has been removed.
    get routes() {
      let reads = 0;
      return {
        'GET /admin/me': ME,
        'GET /admin/salons/s1': apiOk(salon()),
        'GET /admin/salons/s1/masters/m2': () =>
          apiOk(salonMaster(reads++ === 0 ? {} : { status: 'INACTIVE' })),
      };
    },
    action: 'DELETE /admin/salons/s1/masters/m2',
    answer: apiOk({ removed: true, masterId: 'm2', status: 'INACTIVE' }),
    open: (page) => page.getByTestId('master-remove').click(),
    reason: 'Salon closed',
    toast: 'Майстра вилучено зі Списку майстрів.',
    named: 'Ion Popa',
    landed: status('Співпрацю завершено'),
  },
];

test.describe('дія з причиною', () => {
  for (const action of CASES) {
    test(`${action.name}: busy while on its way, then closed and shown`, async ({
      page,
      mockBackend,
    }) => {
      const held = holdResponse(action.answer);
      const mock = await mockBackend(ADMIN, { ...action.routes, [action.action]: held.respond });
      await signIn(page, ADMIN, action.path);

      await action.open(page);
      await page.getByTestId('reason-input').fill(action.reason);
      await page.getByTestId('reason-confirm').click();
      await held.requested;

      // On its way: it cannot be confirmed again, and neither a button nor Escape closes it.
      await expect(page.getByTestId('reason-confirm')).toBeDisabled();
      await expect(page.getByTestId('reason-cancel')).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await expect(page.getByTestId('reason-input')).not.toBeEditable();
      await expect(page.getByTestId('reason-input')).toHaveValue(action.reason);

      await held.release();

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      if (action.toast) {
        await expect(page.getByText(action.toast)).toBeVisible();
      }
      await action.landed(page);
      expect(mock.bodies[action.action]).toHaveLength(1);
    });

    const refusal = action.refusal;
    if (refusal) {
      test(`${action.name}: stays open with the reason as typed when refused`, async ({
        page,
        mockBackend,
      }) => {
        await mockBackend(ADMIN, { ...action.routes, [action.action]: refusal.answer });
        await signIn(page, ADMIN, action.path);

        await action.open(page);
        await page.getByTestId('reason-input').fill(action.reason);
        await page.getByTestId('reason-confirm').click();

        await expect(page.getByText(refusal.worded)).toBeVisible();
        await expect(page.locator('.p-toast-message')).toHaveCount(1);
        await expect(page.getByTestId('reason-dialog')).toBeVisible();
        await expect(page.getByTestId('reason-input')).toHaveValue(action.reason);
        // Ready to be sent again, as typed.
        await expect(page.getByTestId('reason-confirm')).toBeEnabled();
        await refusal.untouched(page);
      });
    }
  }
});

type FadingCase = Pick<
  ReasonActionCase,
  'name' | 'path' | 'action' | 'answer' | 'open' | 'landed'
> & {
  /** Made anew for each test: the count of the Записи differs from read to read. */
  routes: () => MockRoutes;
  /** What the answer would change in the dialog. */
  says: string;
  label: string;
};

const OWED = 'Причина (обов’язково)';
const NOT_OWED = 'Причина (необов’язково)';

/** A Салон whose future Записи are counted as `counts` answer, one a read. */
const countedSalon = (overrides: Record<string, unknown>, counts: MockResponse[]) => () => {
  const answers = [...counts];
  return {
    ...salonCardRoutes(overrides),
    'GET /admin/salons/s1/appointments/upcoming-count': () => answers.shift()!,
  };
};

const bannerCounts = (count: number) => (page: Page) =>
  expect(page.getByTestId('card-upcoming-count')).toContainText(`Майбутніх Записів: ${count}.`);
const turnedOff = (testId: string) => (page: Page) =>
  expect(page.getByTestId(testId).locator('input')).not.toBeChecked();

/** Every dialog that stays in the page as it closes, with words the answer would change. */
const FADING: FadingCase[] = [
  {
    name: 'зняття Блокування',
    path: '/salons/s1/profile',
    routes: countedSalon(BLOCKED, [apiOk({ count: 0 })]),
    action: 'POST /admin/salons/s1/unblock',
    answer: apiOk(salon()),
    open: (page) => page.getByTestId('block-open').click(),
    says: 'Салон «Beauty Lab» знову зможе приймати Записи.',
    label: OWED,
    landed: status('Активний'),
  },
  {
    name: 'зняття Блокування з доданого Салону, чий Основний щойно розблокували',
    path: '/salons/s1/profile',
    routes: countedSalon({ ...BLOCKED, ...addedSalon(true) }, [apiOk({ count: 0 })]),
    action: 'POST /admin/salons/s1/unblock',
    answer: apiOk(salon(addedSalon(false))),
    open: (page) => page.getByTestId('block-open').click(),
    says: 'його Основний салон «Atelier Ana» Заблокований.',
    label: OWED,
    landed: status('Активний'),
  },
  {
    name: 'Блокування Основного салону, до якого щойно додали ще один',
    path: '/salons/s1/profile',
    routes: countedSalon(primarySalon(1), [apiOk({ count: 0 }), apiOk({ count: 0 })]),
    action: 'POST /admin/salons/s1/block',
    answer: apiOk(salon({ ...BLOCKED, ...primarySalon(2) })),
    open: (page) => page.getByTestId('block-open').click(),
    says: 'й в інших його Салонах (1).',
    label: OWED,
    landed: status('Заблокований'),
  },
  {
    name: 'Блокування з майбутніми Записами',
    path: '/salons/s1/profile',
    // One more is booked before the profile is Заблокований.
    routes: countedSalon({}, [apiOk({ count: 2 }), apiOk({ count: 3 })]),
    action: 'POST /admin/salons/s1/block',
    answer: apiOk(salon(BLOCKED)),
    open: (page) => page.getByTestId('block-open').click(),
    says: 'Майбутніх Записів: 2. Блокування їх не скасовує',
    label: OWED,
    landed: bannerCounts(3),
  },
  {
    name: 'Блокування, до якого Записи не порахувались',
    path: '/salons/s1/profile',
    routes: countedSalon({}, [apiError(500, 'INTERNAL_SERVER_ERROR'), apiOk({ count: 3 })]),
    action: 'POST /admin/salons/s1/block',
    answer: apiOk(salon(BLOCKED)),
    open: (page) => page.getByTestId('block-open').click(),
    says: 'Не вдалося дізнатися, скільки в профілю майбутніх Записів.',
    label: OWED,
    landed: bannerCounts(3),
  },
  {
    name: 'Масове скасування',
    path: '/salons/s1/profile',
    routes: countedSalon(BLOCKED, [apiOk({ count: 3 }), apiOk({ count: 3 })]),
    action: 'POST /admin/salons/s1/appointments/cancel-upcoming',
    answer: apiOk({ cancelled: 2, failed: 1, remaining: 1 }),
    open: (page) => page.getByTestId('upcoming-cancel-open').click(),
    says: 'зараз їх 3',
    label: OWED,
    landed: bannerCounts(1),
  },
  {
    name: '«SMS-сповіщення клієнтам»',
    path: '/salons/s1/profile',
    routes: () => salonCardRoutes({ smsNotificationsEnabled: true }),
    action: 'PUT /admin/salons/s1/sms-notifications',
    answer: apiOk(salon({ smsNotificationsEnabled: false })),
    open: (page) => page.getByTestId('sms-notifications').locator('input').click(),
    says: 'більше не отримуватимуть SMS',
    label: NOT_OWED,
    landed: turnedOff('sms-notifications'),
  },
  {
    name: '«Українські номери (+380)»',
    path: '/settings',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/settings': apiOk({ ukrainianPhonesEnabled: true, updatedAt: null }),
    }),
    action: 'PUT /admin/settings/ukrainian-phones',
    answer: apiOk({ ukrainianPhonesEnabled: false, updatedAt: '2026-09-22T10:00:00.000Z' }),
    open: (page) => page.getByTestId('ukrainian-phones').locator('input').click(),
    says: 'більше не пропонуватимуть +380',
    label: NOT_OWED,
    landed: turnedOff('ukrainian-phones'),
  },
];

test.describe('дія з причиною, whose dialog fades out over the answer', () => {
  for (const { name, path, routes, action, answer, open, says, label, landed } of FADING) {
    test(`${name}: goes with the words it was confirmed with`, async ({ page, mockBackend }) => {
      await mockBackend(ADMIN, { ...routes(), [action]: answer });
      await signIn(page, ADMIN, path);
      await open(page);
      const dialog = page.getByTestId('reason-dialog');
      const message = page.getByTestId('reason-message');
      await expect(message).toContainText(says);
      await expect(dialog.locator('label')).toHaveText(label);
      const confirmed = await dialog.innerText();
      await page.getByTestId('reason-input').fill('Телефоном');
      const fade = await holdFade(page);
      await page.getByTestId('reason-confirm').click();

      // The screen behind the dialog has taken in all that the answer changed.
      await fade.begun();
      await landed(page);
      await expect(message).toContainText(says);
      await expect(dialog).toHaveText(confirmed, { useInnerText: true });

      await fade.end();
      await expect(dialog).toHaveCount(0);
    });
  }
});

test.describe('the reason itself', () => {
  const BLOCK = 'POST /admin/salons/s1/block';

  test('is not cut when it is longer than the Журнал takes, but marked and held back', async ({
    page,
    mockBackend,
  }) => {
    const mock = await mockBackend(ADMIN, {
      ...salonCardRoutes(),
      [BLOCK]: apiOk(salon(BLOCKED)),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('block-open').click();
    const reason = page.getByTestId('reason-input');
    const confirm = page.getByTestId('reason-confirm');

    await paste(reason, 'a'.repeat(501));
    await expect(reason).toHaveValue('a'.repeat(501));
    // First what is wrong, then what the dialog says.
    await expectMarked(reason, /^Не більше 500 символів\. Клієнти не знайдуть Салон/);
    await expect(reason).toHaveAccessibleName('Причина (обов’язково)');
    await expect(confirm).toBeDisabled();

    // As it is sent, without its outer spaces, it fits.
    await paste(reason, `${'a'.repeat(500)}\n`);
    await expectUnmarked(reason, /^Клієнти не знайдуть Салон/);
    await confirm.click();
    await expect(page.getByTestId('card-status')).toHaveText('Заблокований');
    expect(mock.bodies[BLOCK]).toEqual([{ reason: 'a'.repeat(500) }]);
  });

  test('keeps the focus and takes nothing while it is being sent, and can be mended once refused', async ({
    page,
    mockBackend,
  }) => {
    const refusal = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await mockBackend(ADMIN, { ...salonCardRoutes(), [BLOCK]: refusal.respond });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('block-open').click();
    const reason = page.getByTestId('reason-input');
    await reason.fill('Spam');
    await page.getByTestId('reason-confirm').click();
    await refusal.requested;

    await expect(reason).not.toBeEditable();
    await reason.focus();
    await page.keyboard.insertText(' and more');
    await expect(reason).toHaveValue('Spam');
    await expect(reason).toBeFocused();

    await refusal.release();
    await expect(reason).toBeEditable();
    await expect(reason).toBeFocused();
    await page.keyboard.insertText(' and more');
    await expect(reason).toHaveValue('Spam and more');
  });
});

const confirmWith = async (page: Page, reason: string): Promise<void> => {
  await page.getByTestId('reason-input').fill(reason);
  await page.getByTestId('reason-confirm').click();
};

type LeftCase = Pick<ReasonActionCase, 'name' | 'path' | 'action' | 'answer'> & {
  routes: () => MockRoutes;
  /** Opens the dialog and confirms it. */
  press: (page: Page) => Promise<void>;
  told: string;
  /** `null` for the one whose sentence is enough. */
  named: string | null;
};

const LEFT: LeftCase[] = [
  ...CASES.map((action) => ({
    ...action,
    routes: () => action.routes,
    press: async (page: Page) => {
      await action.open(page);
      await confirmWith(page, action.reason);
    },
    told: (action.toast ?? action.toastOnceLeft)!,
  })),
  {
    name: '«SMS-сповіщення клієнтам»',
    path: '/salons/s1/profile',
    routes: () => salonCardRoutes({ smsNotificationsEnabled: true }),
    action: 'PUT /admin/salons/s1/sms-notifications',
    answer: apiOk(salon({ smsNotificationsEnabled: false })),
    press: async (page) => {
      await page.getByTestId('sms-notifications').locator('input').click();
      await confirmWith(page, 'Телефоном');
    },
    told: 'SMS-сповіщення вимкнено.',
    named: 'Beauty Lab',
  },
  {
    name: '«Українські номери (+380)»',
    path: '/settings',
    routes: () => ({
      'GET /admin/me': ME,
      'GET /admin/settings': apiOk({ ukrainianPhonesEnabled: true, updatedAt: null }),
    }),
    action: 'PUT /admin/settings/ukrainian-phones',
    answer: apiOk({ ukrainianPhonesEnabled: false, updatedAt: '2026-09-22T10:00:00.000Z' }),
    press: async (page) => {
      await page.getByTestId('ukrainian-phones').locator('input').click();
      await confirmWith(page, 'Телефоном');
    },
    told: 'Українські номери вимкнено.',
    named: null,
  },
  {
    name: 'перенесення Запису',
    path: '/salons/s1/appointments',
    routes: () => ({
      ...appointmentRoutes(),
      'GET /admin/appointments/a1/available-slots': apiOk({
        timezone: 'Europe/Chisinau',
        slotOptions: [
          {
            date: '2026-09-25',
            localTime: '14:00',
            startAtUtc: '2026-09-25T11:00:00Z',
            utcOffset: '+03:00',
            status: 'available',
          },
        ],
      }),
    }),
    action: 'PATCH /admin/appointments/a1/reschedule',
    answer: apiOk(details({ startTime: '2026-09-25T11:00:00Z' })),
    press: async (page) => {
      await page.getByTestId('appointment-row').first().click();
      await page.getByTestId('appointment-action-reschedule').click();
      await page.getByTestId('reschedule-slot').click();
      await page.getByTestId('reschedule-confirm').click();
    },
    told: 'Запис перенесено на 25 вер. 2026 р., 14:00.',
    named: 'Maria Client',
  },
];

const toasts = (page: Page) => page.locator('.p-toast-message');
const NO_ENTRIES = apiOk({ items: [], nextCursor: null });

/** Leaves the page of an action for another section, as «Назад» does. */
const leave = async (page: Page): Promise<void> => {
  await goBackTo(page, '/audit-log');
  await expect(page.getByTestId('audit-empty')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

test.describe('an action whose page is left before its answer', () => {
  for (const left of LEFT) {
    for (const { ends, answer, told } of [
      { ends: 'done', answer: left.answer, told: [left.told, left.named] },
      {
        ends: 'refused',
        answer: apiError(500, 'INTERNAL_SERVER_ERROR'),
        told: ['Помилка', left.named, 'Помилка на сервері. Спробуйте пізніше.'],
      },
    ]) {
      test(`${left.name}: ${ends}, it is told once on the next page, with the name`, async ({
        page,
        mockBackend,
      }) => {
        const held = holdResponse(answer);
        const mock = await mockBackend(ADMIN, {
          ...left.routes(),
          [left.action]: held.respond,
          'GET /admin/audit': NO_ENTRIES,
        });
        await signIn(page, ADMIN, left.path);
        await left.press(page);
        await held.requested;

        await leave(page);
        expect(await toasts(page).count()).toBe(0);
        await held.release();

        await expect(toasts(page)).toHaveText([told.filter((line) => line !== null).join(' ')]);
        expect(mock.bodies[left.action]).toHaveLength(1);
      });
    }
  }

  const BLOCK = 'POST /admin/salons/s1/block';
  const TOLD = {
    uk: ['Профіль заблоковано.', 'Помилка', 'Профіль уже заблоковано. Оновіть сторінку.'],
    ru: ['Профиль заблокирован.', 'Ошибка', 'Профиль уже заблокирован. Обновите страницу.'],
    ro: ['Profilul a fost blocat.', 'Eroare', 'Profilul este deja blocat. Reîncărcați pagina.'],
  };
  for (const { code, name } of LANGUAGES) {
    const [done, title, refused] = TOLD[code];
    for (const { ends, answer, told } of [
      { ends: 'done', answer: apiOk(salon(BLOCKED)), told: `${done} Beauty Lab` },
      {
        ends: 'refused',
        answer: apiError(409, 'PROFILE_ALREADY_BLOCKED'),
        told: `${title} Beauty Lab ${refused}`,
      },
    ]) {
      test(`Блокування: ${ends}, «Назад» to the list tells it in ${name}`, async ({
        page,
        mockBackend,
      }) => {
        await page.addInitScript(
          (language) => localStorage.setItem('bookme.admin.language', language),
          code,
        );
        const held = holdResponse(answer);
        await mockBackend(ADMIN, {
          ...salonCardRoutes(),
          'GET /admin/salons': apiOk({
            builtAt: '2026-09-20T10:00:00.000Z',
            items: [{ ...salon(), city: 'Chișinău', cityCode: '0100000' }],
          }),
          [BLOCK]: held.respond,
        });
        await signIn(page, ADMIN, '/salons');
        await page.getByTestId('salon-name').click();
        await page.getByTestId('block-open').click();
        await confirmWith(page, 'Spam');
        await held.requested;

        await page.goBack();
        await expect(page.getByTestId('salon-name')).toHaveText('Beauty Lab');
        await held.release();

        await expect(toasts(page)).toHaveText([told]);
      });
    }
  }

  // The refusals after which a card that is still there reads its profile again.
  for (const { name, answer, told, read } of [
    {
      name: 'зняття Блокування Клієнта',
      answer: apiError(409, 'PROFILE_NOT_BLOCKED'),
      told: 'Помилка Maria Rusu Профіль не заблоковано. Оновіть сторінку.',
      read: 'GET /admin/clients/c1',
    },
    {
      name: 'Масове скасування',
      answer: apiError(409, 'PROFILE_NOT_BLOCKED'),
      told: 'Помилка Beauty Lab Профіль не заблоковано. Оновіть сторінку.',
      read: 'GET /admin/salons/s1',
    },
    {
      name: 'вилучення зі Списку майстрів',
      answer: apiError(404, 'NOT_FOUND'),
      told: 'Помилка Ion Popa Не знайдено.',
      read: 'GET /admin/salons/s1/masters/m2',
    },
  ]) {
    test(`${name}: a refusal by the state of the profile is told, and nothing is read for it`, async ({
      page,
      mockBackend,
    }) => {
      const left = LEFT.find((action) => action.name === name)!;
      const held = holdResponse(answer);
      const mock = await mockBackend(ADMIN, {
        ...left.routes(),
        [left.action]: held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, left.path);
      await left.press(page);
      await held.requested;

      await leave(page);
      await held.release();

      await expect(toasts(page)).toHaveText([told]);
      expect(mock.bodies[read]).toHaveLength(1);
    });
  }

  // The card is still there, so its toasts are what they are on it. A Відгук belongs to its list, and
  // of a photo that is gone nothing is seen on another tab.
  for (const { name, path, told } of [
    {
      name: 'приховання Відгуку',
      path: '/salons/s1/reviews',
      told: 'Відгук приховано. Maria Client',
    },
    {
      name: 'скасування Запису',
      path: '/salons/s1/appointments',
      told: 'Запис скасовано.',
    },
    {
      name: 'перенесення Запису',
      path: '/salons/s1/appointments',
      told: 'Запис перенесено на 25 вер. 2026 р., 14:00.',
    },
    { name: 'Видалення вмісту', path: '/salons/s1/media', told: 'Файл видалено.' },
    { name: 'Блокування Салону', path: '/salons/s1/profile', told: 'Профіль заблоковано.' },
  ]) {
    test(`${name}: told on another tab of the card`, async ({ page, mockBackend }) => {
      const left = LEFT.find((action) => action.name === name)!;
      const held = holdResponse(left.answer);
      await mockBackend(ADMIN, {
        ...salonCardRoutes(),
        ...left.routes(),
        [left.action]: held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, path);
      await left.press(page);
      await held.requested;

      await goBackTo(page, '/salons/s1/history');
      await expect(page.getByTestId('history-empty')).toBeVisible();
      await held.release();

      await expect(toasts(page)).toHaveText([told]);
    });
  }

  for (const name of ['скасування Запису', 'перенесення Запису']) {
    test(`${name}: refused as changed meanwhile, it is told in the old words, and nothing is read for the list left`, async ({
      page,
      mockBackend,
    }) => {
      const left = LEFT.find((action) => action.name === name)!;
      const held = holdResponse(apiError(409, 'EDIT_CONFLICT'));
      const mock = await mockBackend(ADMIN, {
        ...left.routes(),
        [left.action]: held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, left.path);
      await left.press(page);
      await held.requested;

      await leave(page);
      await held.release();

      await expect(toasts(page)).toHaveText([
        'Помилка Maria Client Дані змінились. Перезавантажте форму й спробуйте ще раз.',
      ]);
      expect(mock.bodies['GET /admin/appointments/a1'], 'on its opening').toHaveLength(1);
    });
  }

  test('is sent and told although it still waited for its token', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      ...salonCardRoutes({}, 2),
      [BLOCK]: apiOk(salon(BLOCKED)),
      'GET /admin/audit': NO_ENTRIES,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    await page.getByTestId('block-open').click();
    await expect(page.getByTestId('block-upcoming')).toContainText('2');
    const renewal = await holdRenewal(page);
    await confirmWith(page, 'Spam');
    await renewal.asked();

    await goBackTo(page, '/audit-log');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    expect(mock.bodies[BLOCK]).toBeUndefined();
    renewal.letGo();

    await expect(toasts(page)).toHaveText(['Профіль заблоковано. Beauty Lab']);
    expect(mock.bodies[BLOCK]).toEqual([{ reason: 'Spam' }]);
  });

  test.describe('ends with the session', () => {
    const DASHBOARD: MockRoutes = {
      'GET /admin/stats/basic': EMPTY_STATS,
      'GET /admin/stats/detailed': NO_DETAILED_STATS,
      'GET /admin/audit': NO_ENTRIES,
    };

    const signOut = async (page: Page): Promise<void> => {
      await page.getByTestId('sign-out').click();
      await expect(page.getByTestId('login-email')).toBeVisible();
    };

    /** Signs in on the form that is open, in the same page: a new one would remember nothing. */
    const signInAgain = async (page: Page): Promise<void> => {
      await submitPassword(page, ADMIN.email);
      await expect(page.getByTestId('login-totp')).toBeVisible();
      expect(await toasts(page).count(), 'nothing on the form').toBe(0);
      await submitTotp(page, VALID_TOTP);
      await expect(page.getByTestId('tile-salons-total')).toBeVisible();
    };

    for (const name of ['Блокування Салону', 'скасування Запису', 'перенесення Запису']) {
      const left = LEFT.find((action) => action.name === name)!;
      for (const { ends, answer } of [
        { ends: 'done', answer: left.answer },
        { ends: 'refused', answer: apiError(500, 'INTERNAL_SERVER_ERROR') },
        { ends: 'refused for its token', answer: apiError(401, 'UNAUTHORIZED') },
      ]) {
        for (const when of ['on the sign-in form', 'after the next sign-in']) {
          test(`${name}: ${ends} ${when}, it is not told`, async ({ page, mockBackend }) => {
            const held = holdResponse(answer);
            const mock = await mockBackend(ADMIN, {
              ...left.routes(),
              ...DASHBOARD,
              [left.action]: held.respond,
            });
            await signIn(page, ADMIN, left.path);
            await left.press(page);
            await held.requested;
            await leave(page);
            await signOut(page);

            if (when === 'on the sign-in form') {
              await held.release();
              await signInAgain(page);
            } else {
              await signInAgain(page);
              await held.release();
            }
            // A read of the page's own, drawn after the late answer had its chance.
            await page.getByTestId('sidebar').getByRole('link', { name: 'Журнал дій' }).click();
            await expect(page.getByTestId('audit-empty')).toBeVisible();

            expect(await toasts(page).count()).toBe(0);
            expect(mock.bodies[left.action], 'nor sent again').toHaveLength(1);
          });
        }
      }
    }

    test('one that still waited for its token is not sent', async ({ page, mockBackend }) => {
      const mock = await mockBackend(ADMIN, {
        ...salonCardRoutes({}, 2),
        ...DASHBOARD,
        [BLOCK]: apiOk(salon(BLOCKED)),
      });
      await signIn(page, ADMIN, '/salons/s1/profile');
      await page.getByTestId('block-open').click();
      await expect(page.getByTestId('block-upcoming')).toContainText('2');
      const renewal = await holdRenewal(page);
      await confirmWith(page, 'Spam');
      await renewal.asked();
      await goBackTo(page, '/audit-log');
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

      await signOut(page);
      renewal.letGo();
      await signInAgain(page);

      expect(await toasts(page).count()).toBe(0);
      expect(mock.bodies[BLOCK]).toBeUndefined();
    });

    test('its toast goes with «Вийти»', async ({ page, mockBackend }) => {
      // The toast of a refusal stays for 8 s. Here it stays until it is taken away.
      await page.addInitScript(() => {
        const start = window.setTimeout.bind(window) as (...args: unknown[]) => number;
        window.setTimeout = ((run: unknown, after?: number, ...rest: unknown[]) =>
          start(run, after === 8000 ? 2 ** 30 : after, ...rest)) as typeof setTimeout;
      });
      const held = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await mockBackend(ADMIN, {
        ...salonCardRoutes(),
        [BLOCK]: held.respond,
        'GET /admin/audit': NO_ENTRIES,
      });
      await signIn(page, ADMIN, '/salons/s1/profile');
      await page.getByTestId('block-open').click();
      await confirmWith(page, 'Spam');
      await held.requested;
      await leave(page);
      await held.release();
      await expect(toasts(page)).toContainText(['Beauty Lab']);

      await signOut(page);

      await expect(toasts(page)).toHaveCount(0);
    });
  });
});

test.describe('дія з причиною, answered after the card moved on', () => {
  test('a Видалення вмісту leaves the next Салон’s content and its dialog alone', async ({
    page,
    mockBackend,
  }) => {
    const lateRemoval = holdResponse(apiOk(media([OTHER_PHOTO])));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon()),
      'GET /admin/salons/s2': apiOk(salon(NAIL_STUDIO)),
      'GET /admin/salons/s1/media': apiOk(media([PHOTO, OTHER_PHOTO])),
      'GET /admin/salons/s2/media': apiOk(media([PHOTO, OTHER_PHOTO])),
      'DELETE /admin/salons/s1/images': lateRemoval.respond,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await page.getByTestId('media-photo-delete').first().click();
    await page.getByTestId('reason-input').fill('Порушує правила платформи');
    await page.getByTestId('reason-confirm').click();
    await lateRemoval.requested;

    await goBackTo(page, '/salons/s2/media');
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
    await expect(page.getByTestId('media-photo')).toHaveCount(2);
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    // This Салон's own confirmation, open while the late answer lands.
    await page.getByTestId('media-photo-delete').first().click();
    await page.getByTestId('reason-input').fill('Інша причина');

    await lateRemoval.release();

    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Інша причина');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-cancel').click();
    // A read of this card's own, drawn after the late answer had its chance.
    await page.locator('a[data-testid="card-tab"][href$="/history"]').click();
    await expect(page.getByTestId('history-empty')).toBeVisible();
    await page.locator('a[data-testid="card-tab"][href$="/media"]').click();
    await expect(page.getByTestId('media-photo')).toHaveCount(2);
  });

  test('a Масове скасування names its own Салон and leaves the next one’s count and dialog alone', async ({
    page,
    mockBackend,
  }) => {
    const lateRun = holdResponse(apiOk({ cancelled: 3, failed: 0, remaining: 0 }));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salon(BLOCKED)),
      'GET /admin/salons/s2': apiOk(salon({ ...NAIL_STUDIO, ...BLOCKED })),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 3 }),
      'GET /admin/salons/s2/appointments/upcoming-count': apiOk({ count: 2 }),
      'POST /admin/salons/s1/appointments/cancel-upcoming': lateRun.respond,
      'GET /admin/audit': apiOk({ items: [], nextCursor: null }),
    });
    await signIn(page, ADMIN, '/salons/s1/profile');

    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Салон заблоковано');
    await page.getByTestId('reason-confirm').click();
    await lateRun.requested;

    await goBackTo(page, '/salons/s2/profile');
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
    await expect(page.getByTestId('card-upcoming-count')).toContainText('2');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);

    // This Салон's own confirmation, open while the late answer lands.
    await page.getByTestId('upcoming-cancel-open').click();
    await page.getByTestId('reason-input').fill('Інша причина');

    await lateRun.release();

    await expect(toasts(page)).toHaveText(['Скасовано Записів: 3. Beauty Lab']);
    await expect(page.getByTestId('reason-dialog')).toContainText('2');
    await expect(page.getByTestId('reason-input')).toHaveValue('Інша причина');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('card-upcoming-count')).toContainText('2');
    await expect(page.getByTestId('upcoming-cancel-open')).toBeEnabled();
  });

  test('«SMS-сповіщення клієнтам» names its own Салон and leaves the next one alone', async ({
    page,
    mockBackend,
  }) => {
    const lateChange = holdResponse(apiOk(salon({ smsNotificationsEnabled: true })));
    await mockBackend(ADMIN, {
      ...salonCardRoutes({ smsNotificationsEnabled: false }),
      'GET /admin/salons/s2': apiOk(salon({ ...NAIL_STUDIO, smsNotificationsEnabled: false })),
      'PUT /admin/salons/s1/sms-notifications': lateChange.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    const sms = page.getByTestId('sms-notifications').locator('input');
    await sms.click();
    await confirmWith(page, 'Телефоном');
    await lateChange.requested;

    await goBackTo(page, '/salons/s2/profile');
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await sms.click();
    await page.getByTestId('reason-input').fill('Інша причина');

    await lateChange.release();

    await expect(toasts(page)).toHaveText(['SMS-сповіщення увімкнено. Beauty Lab']);
    await expect(page.getByTestId('reason-input')).toHaveValue('Інша причина');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(sms).not.toBeChecked();
    await expect(page.getByTestId('card-title')).toHaveText('Nail Studio');
  });

  test('a removal from the Ростер names its own Майстер and leaves the next one alone', async ({
    page,
    mockBackend,
  }) => {
    const lateRemoval = holdResponse(apiOk({ status: 'INACTIVE' }));
    await mockBackend(ADMIN, {
      ...salonCardRoutes(),
      'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
      'GET /admin/salons/s1/masters/m3': apiOk(
        salonMaster({ masterId: 'm3', masterName: 'Olga Rusu' }),
      ),
      'DELETE /admin/salons/s1/masters/m2': lateRemoval.respond,
    });
    await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
    await page.getByTestId('master-remove').click();
    await confirmWith(page, 'Салон просив телефоном');
    await lateRemoval.requested;

    await goBackTo(page, '/salons/s1/masters/m3/profile');
    await expect(page.getByTestId('card-title')).toHaveText('Olga Rusu');
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    const status = await page.getByTestId('card-status').innerText();
    await page.getByTestId('master-remove').click();
    await page.getByTestId('reason-input').fill('Інша причина');

    await lateRemoval.release();

    await expect(toasts(page)).toHaveText(['Майстра вилучено зі Списку майстрів. Ion Popa']);
    await expect(page.getByTestId('reason-input')).toHaveValue('Інша причина');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-cancel').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('card-title')).toHaveText('Olga Rusu');
    await expect(page.getByTestId('card-status')).toHaveText(status);
    await expect(page.getByTestId('master-remove')).toBeVisible();
  });

  // The dialog of a removal tells this refusal itself; without the dialog it is a toast like any other.
  for (const { where, path, title, told } of [
    {
      where: 'on the card of another Майстер',
      path: '/salons/s1/masters/m3/profile',
      title: 'Olga Rusu',
      told: 'Помилка Ion Popa У Майстра є активні Записи в цьому Салоні — спершу їх треба скасувати.',
    },
    {
      where: 'on another tab of his card',
      path: '/salons/s1/masters/m2/history',
      title: 'Ion Popa',
      told: 'Помилка У Майстра є активні Записи в цьому Салоні — спершу їх треба скасувати.',
    },
  ]) {
    test(`a removal refused over active Записи is told once ${where}`, async ({
      page,
      mockBackend,
    }) => {
      const lateRefusal = holdResponse(
        apiError(409, 'MASTER_HAS_ACTIVE_APPOINTMENTS', 'Cannot terminate collaboration', {
          appointmentCount: 1,
          appointments: [{ appointmentId: 'a1', startAtUtc: `${DAY}T06:00:00Z` }],
          timezone: 'Europe/Chisinau',
        }),
      );
      await mockBackend(ADMIN, {
        ...salonCardRoutes(),
        'GET /admin/salons/s1/masters/m2': apiOk(salonMaster()),
        'GET /admin/salons/s1/masters/m3': apiOk(
          salonMaster({ masterId: 'm3', masterName: 'Olga Rusu' }),
        ),
        'GET /admin/audit': NO_ENTRIES,
        'DELETE /admin/salons/s1/masters/m2': lateRefusal.respond,
      });
      await signIn(page, ADMIN, '/salons/s1/masters/m2/profile');
      await page.getByTestId('master-remove').click();
      await confirmWith(page, 'Салон просив телефоном');
      await lateRefusal.requested;

      await goBackTo(page, path);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(page.getByTestId('card-title')).toHaveText(title);
      await lateRefusal.release();

      await expect(toasts(page)).toHaveText([told]);
      await expect(page.getByTestId('active-appointments-link')).toHaveCount(0);
    });
  }
});
