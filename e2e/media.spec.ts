import type { Locator, Page } from '@playwright/test';
import {
  apiError,
  apiOk,
  holdResponse,
  type MockResponse,
  type MockRoutes,
} from './fixtures/api-mock';
import { ADMIN, expect, signIn, switchLanguage, test } from './fixtures/app.fixture';
import { mockPictures } from './fixtures/pictures';
import { choose } from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/salon_images/s1/gallery/a.jpg';
const OTHER_PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/salon_images/s1/gallery/b.jpg';
const SCAN = 'https://res.cloudinary.com/demo/image/upload/v1/salon_images/s1/certificates/c.jpg';
const AVATAR = 'https://res.cloudinary.com/demo/image/upload/v1/master_images/m1/avatar/a.jpg';

const certificate = (overrides: Record<string, unknown> = {}) => ({
  certificateId: 'cert-1',
  title: 'Диплом перукаря',
  issuer: 'Академія краси',
  issuedAt: '2024-05-01T00:00:00.000Z',
  expiresAt: null,
  credentialId: 'AB-1234',
  verificationUrl: 'https://verify.example.com/ab-1234',
  notes: null,
  fileUrl: SCAN,
  isActive: true,
  createdAt: '2024-05-02T00:00:00.000Z',
  updatedAt: '2024-05-02T00:00:00.000Z',
  ...overrides,
});

const salonMedia = (overrides: Record<string, unknown> = {}) => ({
  avatarUrl: null,
  images: [PHOTO, OTHER_PHOTO],
  certificates: [certificate()],
  ...overrides,
});

const salonCard = (overrides: Record<string, unknown> = {}) => ({
  salonId: 's1',
  name: 'Beauty Lab',
  ownerName: 'Ana Rusu',
  description: 'Hair and nails',
  addressStreet: 'Strada Pușkin',
  addressHouseNumber: '22',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: 'Chișinău',
  addressZipCode: 'MD-2012',
  addressCountry: 'MD',
  locationLatitude: '47.0245',
  locationLongitude: '28.8323',
  phone: '+37360000001',
  email: 'ana@beautylab.md',
  timezone: 'Europe/Chisinau',
  rating: 4.8,
  reviewCount: 12,
  bufferMinutes: 10,
  bookingForwardDays: 30,
  brandColor: '#aa3366',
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

const masterCard = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  name: 'Ion Popa',
  description: 'Barber',
  addressStreet: 'Strada Mihai',
  addressHouseNumber: '4',
  addressCityCode: '0100000',
  addressCity: 'Chișinău',
  addressState: 'Chișinău',
  addressZipCode: 'MD-2012',
  addressCountry: 'MD',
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

test.describe('вкладка «Фото й сертифікати» Салону', () => {
  test('shows the gallery and the certificates, and warns that deleting is final', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
    });

    await signIn(page, ADMIN, '/salons/s1/media');

    await expect(page.getByTestId('media-photo')).toHaveCount(2);
    await expect(page.getByTestId('media-photo-image').first()).toHaveAttribute('src', PHOTO);
    // A Салон has no avatar of its own, so nothing about one is shown.
    await expect(page.getByTestId('media-avatar')).toHaveCount(0);
    await expect(page.getByTestId('media-certificate')).toHaveCount(1);
    await expect(page.getByTestId('media-certificate-title')).toHaveText('Диплом перукаря');
    await expect(page.getByTestId('media-certificate-scan')).toHaveAttribute('src', SCAN);
    await expect(page.getByTestId('media-certificate-dates')).toContainText('1 трав');
    await expect(page.getByTestId('media-irreversible')).toContainText('незворотне');
  });

  test('offers no way to add anything — content stays the owner’s business', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
    });

    await signIn(page, ADMIN, '/salons/s1/media');

    await expect(page.getByTestId('media-readonly')).toContainText('лише власник');
    await expect(page.getByRole('button', { name: /Додати|Завантажити/ })).toHaveCount(0);
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
  });

  test('destroys a photo with a reason and redraws from the answer', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
      'DELETE /admin/salons/s1/images': apiOk(salonMedia({ images: [OTHER_PHOTO] })),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await page.getByTestId('media-photo-delete').first().click();
    await expect(page.getByTestId('reason-message')).toContainText('знищено назавжди');
    // The reason is mandatory: nothing is sent until there is one.
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();

    await page.getByTestId('reason-input').fill('Чуже фото');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('media-photo')).toHaveCount(1);
    expect(mock.bodies['DELETE /admin/salons/s1/images']).toEqual([{ imageUrl: PHOTO, reason: 'Чуже фото' }]);
  });

  test('shows in the dialog the very photo it is about to destroy, with its number', async ({ page, mockBackend }) => {
    await mockPictures(page);
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
      'DELETE /admin/salons/s1/images': apiOk(salonMedia({ images: [PHOTO] })),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await page.getByTestId('media-photo-delete').nth(1).click();

    const picture = page.getByTestId('reason-message').getByRole('figure', { name: 'Фото 2 з 2' });
    await expect(picture.locator('img')).toBeVisible();
    await expect(picture.locator('img')).toHaveAttribute('src', OTHER_PHOTO);

    await page.getByTestId('reason-input').fill('Чуже фото');
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    expect(mock.bodies['DELETE /admin/salons/s1/images']).toEqual([{ imageUrl: OTHER_PHOTO, reason: 'Чуже фото' }]);
  });

  test('still numbers in the dialog a photo that does not load', async ({ page, mockBackend }) => {
    await mockPictures(page, [OTHER_PHOTO]);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await page.getByTestId('media-photo-delete').nth(1).click();

    const picture = page.getByTestId('reason-message').getByRole('figure', { name: 'Фото 2 з 2' });
    await expect(picture).toContainText('Зображення недоступне');
    await expect(picture.locator('img')).toHaveCount(0);
  });

  test('destroys a certificate together with its scan', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
      'DELETE /admin/salons/s1/certificates/cert-1': apiOk(salonMedia({ certificates: [] })),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await page.getByTestId('media-certificate-delete').click();
    await expect(page.getByTestId('reason-message')).toContainText('Диплом перукаря');
    await expect(page.getByTestId('reason-message')).toContainText('знищено назавжди');
    await page.getByTestId('reason-input').fill('Підроблений документ');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('media-certificates-empty')).toBeVisible();
    expect(mock.bodies['DELETE /admin/salons/s1/certificates/cert-1']).toEqual([{ reason: 'Підроблений документ' }]);
  });

  test('speaks of a scan and a file only before removing a certificate that has one', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(
        salonMedia({
          certificates: [
            certificate(),
            certificate({ certificateId: 'cert-2', title: 'QA Грамота', fileUrl: '' }),
          ],
        }),
      ),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    const QUESTIONS = [
      {
        language: 'Українська',
        withScan:
          'Сертифікат «Диплом перукаря» буде видалено разом зі сканом, а файл знищено назавжди. Власник отримає сповіщення з причиною.',
        withoutScan:
          'Сертифікат «QA Грамота» буде видалено назавжди. Власник отримає сповіщення з причиною.',
      },
      {
        language: 'Русский',
        withScan:
          'Сертификат «Диплом перукаря» будет удалён вместе со сканом, а файл уничтожен навсегда. Владелец получит уведомление с причиной.',
        withoutScan:
          'Сертификат «QA Грамота» будет удалён навсегда. Владелец получит уведомление с причиной.',
      },
      {
        language: 'Română',
        withScan:
          'Certificatul „Диплом перукаря” va fi șters împreună cu scanul, iar fișierul va fi distrus definitiv. Proprietarul va primi o notificare cu motivul.',
        withoutScan:
          'Certificatul „QA Грамота” va fi șters definitiv. Proprietarul va primi o notificare cu motivul.',
      },
    ];
    for (const { language, withScan, withoutScan } of QUESTIONS) {
      await switchLanguage(page, language);
      for (const [index, question] of [withScan, withoutScan].entries()) {
        await page.getByTestId('media-certificate-delete').nth(index).click();
        await expect(page.getByTestId('reason-message')).toHaveText(question);
        await page.getByTestId('reason-cancel').click();
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      }
    }
  });

  test('keeps the dialog open with the reason as typed when the backend refuses', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
      'DELETE /admin/salons/s1/images': apiError(409, 'EDIT_CONFLICT'),
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await page.getByTestId('media-photo-delete').first().click();
    await page.getByTestId('reason-input').fill('Чуже фото');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Чуже фото');
    await expect(page.getByText('Дані змінились. Перезавантажте форму й спробуйте ще раз.')).toBeVisible();
    await expect(page.getByTestId('media-photo')).toHaveCount(2);
  });

  /** The account is gone, the photos are not — and this tab is the only place left to see them. */
  test('still shows the content of a Видалений Салон', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard({ status: 'deleted', deletedAt: '2026-06-01T00:00:00.000Z' })),
      'GET /admin/salons/s1/media': apiOk(salonMedia()),
      'GET /admin/salons/s1/appointments/upcoming-count': apiOk({ count: 0 }),
    });

    await signIn(page, ADMIN, '/salons/s1/media');

    await expect(page.getByTestId('media-photo')).toHaveCount(2);
    await expect(page.getByTestId('media-certificate')).toHaveCount(1);
    // Readable, and no longer anyone's to change: the backend refuses every destroy over a
    // Видалений профіль, so the button that would only earn an error toast is not offered.
    await expect(page.getByTestId('media-readonly-profile')).toBeVisible();
    await expect(page.getByTestId('media-photo-delete')).toHaveCount(0);
    await expect(page.getByTestId('media-certificate-delete')).toHaveCount(0);
    await expect(page.getByTestId('media-irreversible')).toHaveCount(0);
  });

  test('says so when there is nothing to moderate', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/media': apiOk({ avatarUrl: null, images: [], certificates: [] }),
    });

    await signIn(page, ADMIN, '/salons/s1/media');

    await expect(page.getByTestId('media-gallery-empty')).toBeVisible();
    await expect(page.getByTestId('media-certificates-empty')).toBeVisible();
  });
});

test.describe('вкладка «Фото й сертифікати» Незалежного майстра', () => {
  test('shows the avatar and destroys it with a reason', async ({ page, mockBackend }) => {
    await mockPictures(page);
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(masterCard()),
      'GET /admin/masters/m1/media': apiOk({ avatarUrl: AVATAR, images: [PHOTO], certificates: [] }),
      'DELETE /admin/masters/m1/avatar': apiOk({ avatarUrl: null, images: [PHOTO], certificates: [] }),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/media');

    await expect(page.getByTestId('media-avatar-image')).toHaveAttribute('src', AVATAR);
    await page.getByTestId('media-avatar-delete').click();
    await expect(page.getByTestId('reason-message')).toContainText('знищено назавжди');
    const picture = page.getByTestId('reason-message').getByRole('figure', { name: 'Аватар' }).locator('img');
    await expect(picture).toBeVisible();
    await expect(picture).toHaveAttribute('src', AVATAR);
    await page.getByTestId('reason-input').fill('Невідповідне зображення');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('media-avatar')).toHaveCount(0);
    // The gallery is untouched: one asset per decision.
    await expect(page.getByTestId('media-photo')).toHaveCount(1);
    expect(mock.bodies['DELETE /admin/masters/m1/avatar']).toEqual([{ reason: 'Невідповідне зображення' }]);
  });

  test('gives every photo and every «Видалити» a name of its own', async ({ page, mockBackend }) => {
    const brokenScan = SCAN.replace('c.jpg', 'broken.jpg');
    await mockPictures(page, [OTHER_PHOTO, brokenScan]);
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(masterCard()),
      'GET /admin/masters/m1/media': apiOk({
        avatarUrl: AVATAR,
        images: [PHOTO, OTHER_PHOTO],
        certificates: [
          certificate(),
          certificate({ certificateId: 'cert-2', title: 'Курс манікюру', fileUrl: brokenScan }),
          // An owner may give two certificates one title.
          certificate({ certificateId: 'cert-3', title: 'Курс манікюру', fileUrl: '' }),
        ],
      }),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/media');

    await expect(page.getByTestId('media-unavailable')).toHaveCount(2);
    const tab = page.locator('app-media');
    for (const name of [
      'Аватар',
      'Фото 1 з 2',
      'Фото 2 з 2 Зображення недоступне',
      'Диплом перукаря',
      'Курс манікюру Зображення недоступне',
    ]) {
      await expect(tab.getByRole('link', { name, exact: true })).toHaveCount(1);
    }
    const removals = [
      'Видалити аватар',
      'Видалити фото 1 з 2',
      'Видалити фото 2 з 2',
      'Видалити сертифікат «Диплом перукаря»',
      'Видалити сертифікат «Курс манікюру» (1 з 2)',
      'Видалити сертифікат «Курс манікюру» (2 з 2)',
    ];
    for (const name of removals) {
      await expect(tab.getByRole('button', { name, exact: true })).toHaveCount(1);
    }
    await expect(tab.getByRole('button')).toHaveCount(removals.length);
  });

  test('shows a certificate that has no scan as such', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(masterCard()),
      'GET /admin/masters/m1/media': apiOk({
        avatarUrl: null,
        images: [],
        certificates: [certificate({ fileUrl: '', expiresAt: '2027-05-01T00:00:00.000Z' })],
      }),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/media');

    await expect(page.getByTestId('media-certificate-noscan')).toBeVisible();
    await expect(page.getByTestId('media-certificate-scan')).toHaveCount(0);
    await expect(page.getByTestId('media-certificate-dates')).toContainText('дійсний до');
  });
});

/**
 * Видалення вмісту, every kind on every profile that has it. The answer to a removal is the whole
 * tab, and the tab redraws from it: the target is gone and the confirmation closes, with nothing
 * read again — a later read of the tab failing is no reason to doubt a removal that succeeded.
 * A refusal that can be tried again leaves the confirmation open with the reason as typed. One that
 * says the target is not there (`NOT_FOUND`) makes the tab read itself anew: with the target gone
 * from it too, the confirmation closes and the tab says so; otherwise it is a refusal like the rest.
 */
test.describe('Видалення вмісту', () => {
  const NOTE = 'Порушує правила платформи';
  const SECOND = certificate({ certificateId: 'cert-2', title: 'Курс манікюру', fileUrl: '' });

  const salonBefore = salonMedia({ certificates: [certificate(), SECOND] });
  const masterBefore = { avatarUrl: AVATAR, images: [PHOTO, OTHER_PHOTO], certificates: [certificate(), SECOND] };

  const photo = (page: Page, url: string) => page.locator(`[data-testid="media-photo-image"][src="${url}"]`);
  const certificateTitled = (page: Page, title: string) =>
    page.getByTestId('media-certificate').filter({ hasText: title });

  type Answer = () => MockResponse | Promise<MockResponse>;
  const READ_FAILS: Answer = () => apiError(500, 'INTERNAL_SERVER_ERROR');

  /** The tab as it opens, and what any read after that answers. */
  const reads = (media: unknown, again: Answer): Answer => {
    let count = 0;
    return () => (count++ === 0 ? apiOk(media) : again());
  };

  // Unless a test says otherwise any further read fails, so nothing shown can have come from one.
  const salonRoutes = (again = READ_FAILS): MockRoutes => ({
    'GET /admin/me': ME,
    'GET /admin/salons/s1': apiOk(salonCard()),
    'GET /admin/salons/s1/media': reads(salonBefore, again),
  });
  const masterRoutes = (again = READ_FAILS): MockRoutes => ({
    'GET /admin/me': ME,
    'GET /admin/masters/m1': apiOk(masterCard()),
    'GET /admin/masters/m1/media': reads(masterBefore, again),
  });

  const ADDED_PHOTO = PHOTO.replace('a.jpg', 'added.jpg');
  const NOT_FOUND = apiError(404, 'NOT_FOUND');
  const toasts = (page: Page) => page.locator('.p-toast-message');

  const confirmRemoval = async (page: Page, ask: Locator) => {
    await ask.click();
    await page.getByTestId('reason-input').fill(NOTE);
    await page.getByTestId('reason-confirm').click();
  };

  const REMOVALS: {
    media: string;
    path: string;
    routes: (again?: Answer) => MockRoutes;
    read: string;
    remove: string;
    answer: { images: string[]; avatarUrl: string | null; certificates: unknown[] };
    sent: unknown;
    gone: string;
    ask: (page: Page) => Locator;
    target: (page: Page) => Locator;
    kept: (page: Page) => Locator;
  }[] = [
    {
      media: 'a Салон photo',
      path: '/salons/s1/media',
      routes: salonRoutes,
      read: 'GET /admin/salons/s1/media',
      remove: 'DELETE /admin/salons/s1/images',
      answer: { ...salonBefore, images: [OTHER_PHOTO] },
      sent: { imageUrl: PHOTO, reason: NOTE },
      gone: 'Фото вже видалено.',
      ask: (page) => page.getByTestId('media-photo').filter({ has: photo(page, PHOTO) }).getByTestId('media-photo-delete'),
      target: (page) => photo(page, PHOTO),
      kept: (page) => photo(page, OTHER_PHOTO),
    },
    {
      media: 'a Салон certificate with its scan',
      path: '/salons/s1/media',
      routes: salonRoutes,
      read: 'GET /admin/salons/s1/media',
      remove: 'DELETE /admin/salons/s1/certificates/cert-1',
      answer: { ...salonBefore, certificates: [SECOND] },
      sent: { reason: NOTE },
      gone: 'Сертифікат уже видалено.',
      ask: (page) => certificateTitled(page, 'Диплом перукаря').getByTestId('media-certificate-delete'),
      target: (page) => certificateTitled(page, 'Диплом перукаря'),
      kept: (page) => certificateTitled(page, 'Курс манікюру'),
    },
    {
      media: 'a Майстер photo',
      path: '/independent-masters/m1/media',
      routes: masterRoutes,
      read: 'GET /admin/masters/m1/media',
      remove: 'DELETE /admin/masters/m1/images',
      answer: { ...masterBefore, images: [OTHER_PHOTO] },
      sent: { imageUrl: PHOTO, reason: NOTE },
      gone: 'Фото вже видалено.',
      ask: (page) => page.getByTestId('media-photo').filter({ has: photo(page, PHOTO) }).getByTestId('media-photo-delete'),
      target: (page) => photo(page, PHOTO),
      kept: (page) => photo(page, OTHER_PHOTO),
    },
    {
      media: 'a Майстер avatar',
      path: '/independent-masters/m1/media',
      routes: masterRoutes,
      read: 'GET /admin/masters/m1/media',
      remove: 'DELETE /admin/masters/m1/avatar',
      answer: { ...masterBefore, avatarUrl: null },
      sent: { reason: NOTE },
      gone: 'Аватар уже видалено.',
      ask: (page) => page.getByTestId('media-avatar-delete'),
      target: (page) => page.getByTestId('media-avatar'),
      kept: (page) => photo(page, PHOTO),
    },
    {
      media: 'a Майстер certificate that has no scan',
      path: '/independent-masters/m1/media',
      routes: masterRoutes,
      read: 'GET /admin/masters/m1/media',
      remove: 'DELETE /admin/masters/m1/certificates/cert-2',
      answer: { ...masterBefore, certificates: [certificate()] },
      sent: { reason: NOTE },
      gone: 'Сертифікат уже видалено.',
      ask: (page) => certificateTitled(page, 'Курс манікюру').getByTestId('media-certificate-delete'),
      target: (page) => certificateTitled(page, 'Курс манікюру'),
      kept: (page) => certificateTitled(page, 'Диплом перукаря'),
    },
  ];

  for (const removal of REMOVALS) {
    test(`removes ${removal.media} and closes the confirmation`, async ({ page, mockBackend }) => {
      const mock = await mockBackend(ADMIN, { ...removal.routes(), [removal.remove]: apiOk(removal.answer) });
      await signIn(page, ADMIN, removal.path);
      await expect(removal.target(page)).toHaveCount(1);

      await confirmRemoval(page, removal.ask(page));

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(removal.target(page)).toHaveCount(0);
      await expect(removal.kept(page)).toHaveCount(1);
      expect(mock.bodies[removal.remove]).toEqual([removal.sent]);
    });

    test(`keeps ${removal.media} and the reason as typed when the backend refuses`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...removal.routes(),
        [removal.remove]: apiError(409, 'EDIT_CONFLICT'),
      });
      await signIn(page, ADMIN, removal.path);

      await confirmRemoval(page, removal.ask(page));

      await expect(toasts(page)).toContainText('Дані змінились.');
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await expect(page.getByTestId('reason-input')).toHaveValue(NOTE);
      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(removal.target(page)).toHaveCount(1);
      expect(mock.bodies[removal.remove]).toEqual([removal.sent]);
      expect(mock.bodies[removal.read]).toHaveLength(1);
    });

    test(`says that ${removal.media} was gone already, and shows the tab as it is now`, async ({
      page,
      mockBackend,
    }) => {
      const now = { ...removal.answer, images: [...removal.answer.images, ADDED_PHOTO] };
      const mock = await mockBackend(ADMIN, {
        ...removal.routes(() => apiOk(now)),
        [removal.remove]: NOT_FOUND,
      });
      await signIn(page, ADMIN, removal.path);
      await expect(photo(page, ADDED_PHOTO)).toHaveCount(0);

      await confirmRemoval(page, removal.ask(page));

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(toasts(page)).toHaveCount(1);
      await expect(toasts(page)).toContainText(removal.gone);
      await expect(removal.target(page)).toHaveCount(0);
      await expect(removal.kept(page)).toHaveCount(1);
      // What the owner has added since the tab was read.
      await expect(photo(page, ADDED_PHOTO)).toHaveCount(1);
      expect(mock.bodies[removal.remove]).toEqual([removal.sent]);
    });
  }

  test('keeps the confirmation busy until the tab has been read anew', async ({
    page,
    mockBackend,
  }) => {
    const reading = holdResponse(apiOk({ ...salonBefore, images: [OTHER_PHOTO] }));
    const mock = await mockBackend(ADMIN, {
      ...salonRoutes(reading.respond),
      'DELETE /admin/salons/s1/images': NOT_FOUND,
    });
    await signIn(page, ADMIN, '/salons/s1/media');

    await confirmRemoval(page, page.getByTestId('media-photo-delete').first());
    await reading.requested;

    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(page.getByTestId('reason-cancel')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(toasts(page)).toHaveCount(0);

    await reading.release();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(toasts(page)).toContainText('Фото вже видалено.');
    await expect(page.getByTestId('media-photo')).toHaveCount(1);
    expect(mock.bodies['DELETE /admin/salons/s1/images']).toHaveLength(1);
  });

  const UNSETTLED: { read: string; again: Answer; told: string[] }[] = [
    { read: 'fails', again: READ_FAILS, told: ['Помилка на сервері.', 'Не знайдено.'] },
    // The profile itself is not there: the read says the same as the removal, and it is told once.
    { read: 'finds no profile', again: () => NOT_FOUND, told: ['Не знайдено.'] },
    { read: 'still holds the photo', again: () => apiOk(salonBefore), told: ['Не знайдено.'] },
  ];

  for (const { read, again, told } of UNSETTLED) {
    test(`keeps the photo and the reason as typed when the read after «not found» ${read}`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...salonRoutes(again),
        'DELETE /admin/salons/s1/images': NOT_FOUND,
      });
      await signIn(page, ADMIN, '/salons/s1/media');

      await confirmRemoval(page, page.getByTestId('media-photo-delete').first());

      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      await expect(toasts(page)).toHaveCount(told.length);
      await expect(toasts(page)).toContainText(told);
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await expect(page.getByTestId('reason-input')).toHaveValue(NOTE);
      await expect(photo(page, PHOTO)).toHaveCount(1);
      expect(mock.bodies['DELETE /admin/salons/s1/images']).toHaveLength(1);
      expect(mock.bodies['GET /admin/salons/s1/media']).toHaveLength(2);
    });
  }

  test('shows the avatar the owner has put in the place of the one that was gone', async ({
    page,
    mockBackend,
  }) => {
    const newAvatar = AVATAR.replace('a.jpg', 'b.jpg');
    await mockBackend(ADMIN, {
      ...masterRoutes(() => apiOk({ ...masterBefore, avatarUrl: newAvatar })),
      'DELETE /admin/masters/m1/avatar': NOT_FOUND,
    });
    await signIn(page, ADMIN, '/independent-masters/m1/media');

    await confirmRemoval(page, page.getByTestId('media-avatar-delete'));

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(toasts(page)).toContainText('Аватар уже видалено.');
    await expect(page.getByTestId('media-avatar-image')).toHaveAttribute('src', newAvatar);
  });

  const ALREADY_GONE = [
    {
      language: 'Русский',
      told: ['Фото уже удалено.', 'Аватар уже удалён.', 'Сертификат уже удалён.'],
    },
    {
      language: 'Română',
      told: [
        'Fotografia a fost deja ștearsă.',
        'Avatarul a fost deja șters.',
        'Certificatul a fost deja șters.',
      ],
    },
  ];

  for (const { language, told } of ALREADY_GONE) {
    test(`says what was gone already in the language of the panel (${language})`, async ({
      page,
      mockBackend,
    }) => {
      const photoGone = { ...masterBefore, images: [OTHER_PHOTO] };
      const avatarGone = { ...photoGone, avatarUrl: null };
      const certificateGone = { ...avatarGone, certificates: [SECOND] };
      const answers = [photoGone, avatarGone, certificateGone];
      await mockBackend(ADMIN, {
        ...masterRoutes(() => apiOk(answers.shift())),
        'DELETE /admin/masters/m1/images': NOT_FOUND,
        'DELETE /admin/masters/m1/avatar': NOT_FOUND,
        'DELETE /admin/masters/m1/certificates/cert-1': NOT_FOUND,
      });
      await signIn(page, ADMIN, '/independent-masters/m1/media');
      await choose(page.getByTestId('language-switcher'), language);

      const buttons = ['media-photo-delete', 'media-avatar-delete', 'media-certificate-delete'];
      for (const [index, button] of buttons.entries()) {
        await confirmRemoval(page, page.getByTestId(button).first());
        await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
        await expect(toasts(page).filter({ hasText: told[index] })).toHaveCount(1);
      }
    });
  }

  test('offers nothing to remove on a Видалений майстер', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk(masterCard({ status: 'deleted', deletedAt: '2026-06-01T00:00:00.000Z' })),
      'GET /admin/masters/m1/media': apiOk(masterBefore),
      'GET /admin/masters/m1/appointments/upcoming-count': apiOk({ count: 0 }),
    });

    await signIn(page, ADMIN, '/independent-masters/m1/media');

    await expect(page.getByTestId('media-avatar-image')).toHaveAttribute('src', AVATAR);
    await expect(page.getByTestId('media-photo')).toHaveCount(2);
    await expect(page.getByTestId('media-certificate')).toHaveCount(2);
    await expect(page.getByTestId('media-readonly-profile')).toBeVisible();
    await expect(page.getByTestId('media-avatar-delete')).toHaveCount(0);
    await expect(page.getByTestId('media-photo-delete')).toHaveCount(0);
    await expect(page.getByTestId('media-certificate-delete')).toHaveCount(0);
  });
});

/**
 * The gallery is part of the profile's own row, so a photo gone from it moves the `updatedAt` a save
 * of «Профіль» goes under. The card reads the profile again, also when the tab is left at once.
 */
test.describe('«Профіль» after a photo is gone from the gallery', () => {
  const MOVED = '2026-09-22T09:00:00.000Z';
  const PROFILES = [
    {
      name: 'Салон',
      path: '/salons/s1',
      api: '/admin/salons/s1',
      save: 'PATCH /admin/salons/s1/profile',
      card: salonCard,
      media: salonMedia(),
    },
    {
      name: 'Незалежний майстер',
      path: '/independent-masters/m1',
      api: '/admin/masters/m1',
      save: 'PATCH /admin/masters/m1',
      card: masterCard,
      media: { ...salonMedia(), avatarUrl: AVATAR },
    },
  ];

  for (const { name, path, api, save, card, media } of PROFILES) {
    const left = { ...media, images: [OTHER_PHOTO] };
    /** The card as it opens; as the deletion has left it; and a save only under that `updatedAt`. */
    const routes = (moved: () => MockResponse | Promise<MockResponse>): MockRoutes => {
      let reads = 0;
      return {
        'GET /admin/me': ME,
        [`GET ${api}`]: () => (reads++ === 0 ? apiOk(card()) : moved()),
        [`GET ${api}/media`]: apiOk(media),
        [`GET ${api}/appointments/upcoming-count`]: apiOk({ count: 4 }),
        [save]: (_url, body) =>
          (body as { updatedAt: string }).updatedAt === MOVED
            ? apiOk(card({ bufferMinutes: 25, updatedAt: '2026-09-22T09:05:00.000Z' }))
            : apiError(409, 'EDIT_CONFLICT'),
      };
    };
    const deleteFirstPhoto = async (page: Page) => {
      await page.getByTestId('media-photo-delete').first().click();
      await page.getByTestId('reason-input').fill('Порушує правила платформи');
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('media-photo')).toHaveCount(1);
      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    };
    const openForm = async (page: Page) => {
      await page.getByTestId('card-tab').filter({ hasText: 'Профіль' }).click();
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('25');
    };

    test(`${name}: the administrator’s own next save goes under the new \`updatedAt\``, async ({
      page,
      mockBackend,
    }) => {
      const late = holdResponse(apiOk(card({ updatedAt: MOVED })));
      const mock = await mockBackend(ADMIN, {
        ...routes(late.respond),
        [`DELETE ${api}/images`]: apiOk(left),
      });
      await signIn(page, ADMIN, `${path}/media`);
      await deleteFirstPhoto(page);
      await late.requested;

      // The tab that asked for the read is gone by the time it lands, under the open form.
      await openForm(page);
      await late.release();
      // Asked and drawn after the read had its chance.
      await page.getByTestId('block-open').click();
      await expect(page.getByTestId('block-upcoming')).toContainText('4');
      await page.getByTestId('reason-cancel').click();
      await expect(page.getByTestId('edit-conflict')).toHaveCount(0);
      await expect(page.getByTestId('edit-bufferMinutes')).toHaveValue('25');
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      await expect.poll(() => mock.bodies[save]).toEqual([{ updatedAt: MOVED, bufferMinutes: 25 }]);
    });

    test(`${name}: so does the one after a photo that was gone already`, async ({
      page,
      mockBackend,
    }) => {
      let reads = 0;
      const mock = await mockBackend(ADMIN, {
        ...routes(() => apiOk(card({ description: 'Gallery tidied up', updatedAt: MOVED }))),
        [`GET ${api}/media`]: () => apiOk(reads++ === 0 ? media : left),
        [`DELETE ${api}/images`]: apiError(404, 'NOT_FOUND'),
      });
      await signIn(page, ADMIN, `${path}/media`);
      await deleteFirstPhoto(page);

      await page.getByTestId('card-tab').filter({ hasText: 'Профіль' }).click();
      await expect(page.getByTestId('field-description')).toHaveText('Gallery tidied up');
      await openForm(page);
      await page.getByTestId('edit-save').click();

      await expect(page.getByTestId('profile-form')).toHaveCount(0);
      await expect.poll(() => mock.bodies[save]).toEqual([{ updatedAt: MOVED, bufferMinutes: 25 }]);
    });
  }
});
