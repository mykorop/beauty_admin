import type { Page } from '@playwright/test';
import { apiError, apiOk, holdAfterFirst, holdResponse } from './fixtures/api-mock';
import { ADMIN, expect, LANGUAGES, signIn, switchLanguage, test } from './fixtures/app.fixture';
import {
  activeOptionOf,
  choose,
  closeList,
  expectOnly,
  loadingIn,
  nothingFoundIn,
  notLoadedIn,
  openList,
  openSelect,
  optionNames,
  optionsOf,
  searchOf,
  spinnerOf,
} from './fixtures/select';

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const REVIEWS = 'GET /admin/reviews';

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

const toasts = (page: Page) => page.locator('.p-toast-message');

/** What stands over the rating filter: a visit to a Салон is scored twice. */
const RATING_OF = {
  uk: { salon: 'Оцінка Салону', master: 'Оцінка Майстра' },
  ru: { salon: 'Оценка Салона', master: 'Оценка Мастера' },
  ro: { salon: 'Nota Salonului', master: 'Nota Maestrului' },
};
const ratingField = (page: Page) =>
  page.locator('label').filter({ has: page.getByTestId('reviews-filter-rating') });

/** How the panel tells what it has done with a review. */
const MODERATED = {
  uk: { hidden: 'Відгук приховано.', returned: 'Відгук повернуто.' },
  ru: { hidden: 'Отзыв скрыт.', returned: 'Отзыв возвращён.' },
  ro: { hidden: 'Recenzia a fost ascunsă.', returned: 'Recenzia a fost readusă.' },
};

const NONE_FILTERED = {
  uk: 'Відгуків за цими фільтрами немає.',
  ru: 'Отзывов по этим фильтрам нет.',
  ro: 'Nu există recenzii pentru aceste filtre.',
};

/** `GET /admin/reviews` that heeds the dates alone: of the rows as they are now, those in `[from, to)`. */
const listed =
  (rows: () => ReturnType<typeof review>[]) =>
  ({ searchParams }: URL) => {
    const from = searchParams.get('from') ?? '';
    const to = searchParams.get('to') ?? '9999';
    return apiOk({
      items: rows().filter(({ createdAt }) => createdAt >= from && createdAt < to),
      nextCursor: null,
    });
  };

/** What the panel says of a repeat, and how the row reads after it. */
const REPEATED = {
  uk: {
    alreadyHidden: 'Відгук уже приховано.',
    alreadyReturned: 'Відгук уже повернуто.',
    state: { visible: 'Видимий', hidden: 'Прихований' },
    reason: 'Причина: Спам',
  },
  ru: {
    alreadyHidden: 'Отзыв уже скрыт.',
    alreadyReturned: 'Отзыв уже возвращён.',
    state: { visible: 'Видимый', hidden: 'Скрытый' },
    reason: 'Причина: Спам',
  },
  ro: {
    alreadyHidden: 'Recenzia este deja ascunsă.',
    alreadyReturned: 'Recenzia a fost deja readusă.',
    state: { visible: 'Vizibilă', hidden: 'Ascunsă' },
    reason: 'Motiv: Спам',
  },
};

const SALONS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [
    {
      salonId: 's1',
      name: 'Beauty Lab',
      city: 'Chișinău',
      cityCode: '0100000',
      ownerName: 'Ana Rusu',
      email: 's1@bookme.md',
      phone: '+37360000000',
      rating: 4.5,
      reviewCount: 3,
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
});

const MASTERS = apiOk({
  builtAt: '2026-09-20T10:00:00.000Z',
  items: [
    {
      masterId: 'm9',
      name: 'Ion Popa',
      city: 'Chișinău',
      cityCode: '0100000',
      specialization: 'barber',
      email: 'm9@bookme.md',
      phone: '+37360000002',
      rating: 4.6,
      reviewCount: 7,
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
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

const salonMasterCard = (overrides: Record<string, unknown> = {}) => ({
  masterId: 'm1',
  masterName: 'Ion Popa',
  masterAvatar: '',
  email: 'ion@bookme.md',
  status: 'ACTIVE',
  userId: 'm1',
  claimedAt: '2026-02-01T00:00:00.000Z',
  commissionPercent: 20,
  rating: 4.6,
  reviewCount: 7,
  specialization: 'barber',
  bookingForwardDays: 30,
  joinedAt: '2026-02-01T00:00:00.000Z',
  updatedAt: '2026-05-02T11:30:00.000Z',
  ...overrides,
});

test.describe('стрічка модерації відгуків', () => {
  // Far from Chișinău on purpose: the feed spans venues and runs on the platform's clock.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('asks for a profile first — there is no platform-wide feed to show', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
    });

    await signIn(page, ADMIN, '/reviews');

    await expect(page.getByTestId('section-title')).toHaveText('Відгуки');
    await expect(page.getByTestId('reviews-scope-empty')).toBeVisible();
    // Nothing was read: the backend refuses a feed that names neither a Салон nor a Майстер.
    await expect(page.getByTestId('reviews-table')).toHaveCount(0);
  });

  test('says in everyday words that відгуки are shown for one profile at a time', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
    });
    await signIn(page, ADMIN, '/reviews');
    const hint = page.getByTestId('reviews-scope-hint');

    await expect(hint).toContainText('оберіть Салон або Незалежного майстра');
    await expect(hint).toContainText('Списку всіх відгуків платформи немає.');
    await expect(hint).not.toContainText(/таблиц|індекс|scan/i);

    await switchLanguage(page, 'Русский');
    await expect(hint).toContainText('выберите Салон или Независимого мастера');
    await expect(hint).toContainText('Списка всех отзывов платформы нет.');
    await expect(hint).not.toContainText(/таблиц|индекс|scan/i);

    await switchLanguage(page, 'Română');
    await expect(hint).toContainText('alegeți un Salon sau un Maestru independent');
    await expect(hint).toContainText('Nu există o listă a tuturor recenziilor platformei.');
    await expect(hint).not.toContainText(/tabel|index|scan/i);
  });

  test('reads the chosen Салон, on the platform’s clock, and keeps it in the address', async ({
    page,
    mockBackend,
  }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: [review()], nextCursor: null });
      },
    });
    await signIn(page, ADMIN, '/reviews');

    await page.getByTestId('reviews-scope-salon').click();
    await page.getByRole('option', { name: 'Beauty Lab' }).click();

    await expect(page.getByTestId('review-row')).toHaveCount(1);
    // 10:00Z is 13:00 in Chișinău in September — not 03:00, which is what Los Angeles would show.
    await expect(page.getByTestId('review-when')).toContainText('13:00');
    await expect(page.getByTestId('review-client')).toHaveText('Maria Client');
    await expect(page.getByTestId('review-master-rating')).toHaveText('1');
    await expect(page.getByTestId('review-salon-rating')).toHaveText('2');
    await expect(page.getByTestId('review-state')).toHaveText('Видимий');
    await expect(page).toHaveURL(/salonId=s1/);
    expect(seen.at(-1)?.get('salonId')).toBe('s1');
  });

  test('a row says whose scores it holds, with a link to the card of each', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({
        items: [
          review({ masterId: 'm9', salonName: 'Beauty Lab', masterName: 'Ion Popa' }),
          review({
            reviewId: 'r2',
            masterId: 'm9',
            masterName: 'Ion Popa',
            salonId: null,
            salonName: null,
          }),
          // Nothing to name them by: the id stands in, as in the Журнал дій.
          review({ reviewId: 'r3', masterId: 'm9', salonName: null, masterName: null }),
          // An older admin-api names nobody.
          review({ reviewId: 'r4', masterId: 'm9' }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/reviews?masterId=m9');
    const rows = page.getByTestId('review-row');
    await expect(rows).toHaveCount(4);

    for (const [index, rated] of [
      [
        { text: 'Салон: Beauty Lab', href: '/salons/s1' },
        { text: 'Майстер: Ion Popa', href: '/salons/s1/masters/m9' },
      ],
      [{ text: 'Майстер: Ion Popa', href: '/independent-masters/m9' }],
      [
        { text: 'Салон: s1', href: '/salons/s1' },
        { text: 'Майстер: m9', href: '/salons/s1/masters/m9' },
      ],
      [],
    ].entries()) {
      const lines = rows.nth(index).getByTestId(/^review-(salon|master)$/);
      await expect(lines).toHaveText(rated.map(({ text }) => text));
      for (const [place, { href }] of rated.entries()) {
        const link = lines.nth(place).getByRole('link');
        await expect(link).toHaveAttribute('href', href);
        // The colour of every link in a table of the panel.
        await expect(link).toHaveCSS('color', 'rgb(245, 158, 12)');
      }
    }
    // Under the author and above the Запис, in the same cell.
    await expect(rows.first().getByRole('cell').nth(1)).toHaveText(
      /^\s*Maria Client\s*Салон: Beauty Lab\s*Майстер: Ion Popa\s*Запис: appt-1\s*$/,
    );
    await expect(rows.last().getByRole('cell').nth(1)).toHaveText(
      /^\s*Maria Client\s*Запис: appt-1\s*$/,
    );
  });

  test('sends the filters to the backend and keeps them in the address', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: url.searchParams.has('state') ? [review()] : [], nextCursor: null });
      },
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');
    await expect(page.getByTestId('reviews-empty')).toBeVisible();

    await page.getByTestId('reviews-filter-from').fill('2026-09-01');
    await page.getByTestId('reviews-filter-to').fill('2026-09-21');
    await page.getByTestId('reviews-filter-rating').click();
    await page.getByRole('option', { name: '1', exact: true }).click();
    await page.getByTestId('reviews-filter-state').click();
    await page.getByRole('option', { name: 'Видимий' }).click();

    await expect(page.getByTestId('review-row')).toHaveCount(1);
    await expect(page).toHaveURL(/rating=1/);
    await expect(page).toHaveURL(/state=visible/);

    const last = seen.at(-1);
    expect(last?.get('salonId')).toBe('s1');
    expect(last?.get('rating')).toBe('1');
    expect(last?.get('state')).toBe('visible');
    // The days become instants on the platform's clock; `to` covers the 21st in full.
    expect(last?.get('from')).toBe('2026-08-31T21:00:00.000Z');
    expect(last?.get('to')).toBe('2026-09-21T21:00:00.000Z');
  });

  for (const { code, name } of LANGUAGES) {
    test(`the rating filter says whose score it counts, in ${name}`, async ({
      page,
      mockBackend,
    }) => {
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': SALONS,
        'GET /admin/masters': MASTERS,
        // As the backend counts it: the Майстер's score once he is named, the Салон's otherwise.
        [REVIEWS]: ({ searchParams }) => {
          const { masterRating, salonRating } = review();
          const score = searchParams.has('masterId') ? masterRating : salonRating;
          const asked = searchParams.get('rating');
          return apiOk({
            items: asked === null || asked === String(score) ? [review()] : [],
            nextCursor: null,
          });
        },
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      const rating = page.getByTestId('reviews-filter-rating');
      const field = ratingField(page);
      const empty = page.getByTestId('reviews-empty');

      await signIn(page, ADMIN, '/reviews?salonId=s1');
      await expect(field).toContainText(RATING_OF[code].salon);
      await choose(rating, '1');
      await expect(empty).toHaveText(NONE_FILTERED[code]);
      await choose(rating, '2');
      await expect(page.getByTestId('review-row')).toHaveCount(1);
      await expect(field).toContainText(RATING_OF[code].salon);
      await expect(rating.getByRole('combobox')).toHaveAccessibleName(RATING_OF[code].salon);

      await page.goto('/reviews?masterId=m9');
      await expect(field).toContainText(RATING_OF[code].master);
      await choose(rating, '2');
      await expect(empty).toHaveText(NONE_FILTERED[code]);
      await choose(rating, '1');
      await expect(page.getByTestId('review-row')).toHaveCount(1);
      await expect(field).toContainText(RATING_OF[code].master);
      await expect(rating.getByRole('combobox')).toHaveAccessibleName(RATING_OF[code].master);
    });
  }

  test('an empty list blames the filters only when one is set', async ({ page, mockBackend }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({ items: [], nextCursor: null }),
    });
    const empty = page.getByTestId('reviews-empty');

    await signIn(page, ADMIN, '/reviews?salonId=s1');
    await expect(empty).toHaveText('Відгуків немає.');

    for (const filter of ['from=2026-09-01', 'to=2026-09-21', 'rating=1', 'state=hidden']) {
      await page.goto(`/reviews?salonId=s1&${filter}`);
      await expect(empty, filter).toHaveText(NONE_FILTERED.uk);
    }

    await page.getByTestId('reviews-filter-reset').click();
    await expect(empty).toHaveText('Відгуків немає.');
  });

  test('hides a review with a reason and redraws the row from the answer', async ({ page, mockBackend }) => {
    const hidden = review({ hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Образи' });
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({ items: [review()], nextCursor: null }),
      'POST /admin/reviews/r1/hide': apiOk(hidden),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');

    await page.getByTestId('review-hide').click();
    // The dialog says what приховання does — and what it deliberately does not undo.
    await expect(page.getByTestId('reason-message')).toContainText('Maria Client');
    await expect(page.getByTestId('reason-message')).toContainText('перераховано');
    // The reason is mandatory: nothing is sent until there is one.
    await expect(page.getByTestId('reason-confirm')).toBeDisabled();

    await page.getByTestId('reason-input').fill('  Образи  ');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(page.getByTestId('review-state')).toHaveText('Прихований');
    await expect(page.getByTestId('review-hidden-reason')).toContainText('Образи');
    await expect(page.getByTestId('review-unhide')).toBeVisible();
    // Trimmed, and nothing else travels: the panel never edits the words or the scores.
    expect(mock.bodies['POST /admin/reviews/r1/hide']).toEqual([{ reason: 'Образи' }]);
  });

  test('a refused «Оновити» leaves the rows, and a review hidden before it hidden', async ({
    page,
    mockBackend,
  }) => {
    const refused = holdResponse(apiError(503, 'SERVICE_UNAVAILABLE'));
    let firstReads = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: (url) => {
        if (url.searchParams.has('cursor')) {
          return apiOk({ items: [review({ reviewId: 'r2' })], nextCursor: null });
        }
        firstReads += 1;
        return firstReads === 2
          ? refused.respond()
          : apiOk({ items: [review(firstReads > 2 ? HIDDEN : {})], nextCursor: 'older' });
      },
      'POST /admin/reviews/r2/hide': apiOk(review({ reviewId: 'r2', ...HIDDEN })),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');
    const states = page.getByTestId('review-state');
    const refresh = page.getByTestId('reviews-refresh').getByRole('button');
    await page.getByTestId('reviews-more').click();
    await expect(states).toHaveText(['Видимий', 'Видимий']);
    await page.getByTestId('review-hide').nth(1).click();
    await page.getByTestId('reason-input').fill('Образи');
    await page.getByTestId('reason-confirm').click();
    await expect(states).toHaveText(['Видимий', 'Прихований']);

    await refresh.click();
    await refused.requested;
    // A dialog opened now would close, with the reason typed in it, when the new list comes.
    await expect(page.getByTestId('review-hide')).toBeDisabled();
    await expect(page.getByTestId('review-unhide')).toBeDisabled();
    await refused.release();

    await expect(page.getByTestId('toast')).toBeVisible();
    await expect(states).toHaveText(['Видимий', 'Прихований']);
    await expect(page.getByTestId('review-hide')).toBeEnabled();
    await expect(page.getByTestId('review-unhide')).toBeEnabled();
    await expect(page.getByTestId('reviews-failed')).toHaveCount(0);

    await refresh.click();
    await expect(states).toHaveText(['Прихований']);
    await expect(page.getByTestId('reviews-more')).toBeVisible();
  });

  test('keeps the dialog open with the reason as typed when the backend refuses', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({ items: [review()], nextCursor: null }),
      'POST /admin/reviews/r1/hide': apiError(409, 'REVIEW_MODERATION_RETRY_LATER'),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');

    await page.getByTestId('review-hide').click();
    await page.getByTestId('reason-input').fill('Образи');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(page.getByTestId('reason-input')).toHaveValue('Образи');
    await expect(toasts(page)).toContainText('Рейтинг змінювався під час дії');
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await expect(page.getByTestId('review-state')).toHaveText('Видимий');
    // A second try may succeed as it is, so nothing is read before it.
    await expect.poll(() => mock.bodies[REVIEWS]).toHaveLength(1);
  });

  for (const { code, name } of LANGUAGES) {
    test(`says that another tab has already hidden or returned the review, and shows it as it is: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const older = { reviewId: 'r2', createdAt: '2026-09-20T10:00:00.000Z' };
      let now = [review(), review({ ...older, ...HIDDEN })];
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': SALONS,
        'GET /admin/masters': MASTERS,
        [REVIEWS]: listed(() => now),
        'POST /admin/reviews/r1/hide': apiError(409, 'REVIEW_ALREADY_HIDDEN'),
        'POST /admin/reviews/r2/unhide': apiError(409, 'REVIEW_NOT_HIDDEN'),
      });
      await page.addInitScript(
        (language) => localStorage.setItem('bookme.admin.language', language),
        code,
      );
      const { state, reason, alreadyHidden, alreadyReturned } = REPEATED[code];
      await signIn(page, ADMIN, '/reviews?salonId=s1');
      const states = page.getByTestId('review-state');
      await expect(states).toHaveText([state.visible, state.hidden]);
      now = [review({ ...HIDDEN, hiddenReason: 'Спам' }), review(older)];

      await page.getByTestId('review-hide').click();
      await page.getByTestId('reason-input').fill('Образи');
      await page.getByTestId('reason-confirm').click();

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(toasts(page)).toHaveText([alreadyHidden]);
      await expect(states).toHaveText([state.hidden, state.hidden]);
      // Why it is hidden is the other tab's reason, not the one typed here.
      await expect(page.getByTestId('review-hidden-reason').first()).toHaveText(reason);

      await page.getByTestId('review-unhide').last().click();
      await page.getByTestId('reason-confirm').click();

      await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
      await expect(toasts(page).filter({ hasText: alreadyReturned })).toHaveCount(1);
      await expect(states).toHaveText([state.hidden, state.visible]);
      await expect(page.getByTestId('review-hidden-reason')).toHaveCount(1);
      await expect.poll(() => mock.bodies['POST /admin/reviews/r1/hide']).toHaveLength(1);
      await expect.poll(() => mock.bodies['POST /admin/reviews/r2/unhide']).toHaveLength(1);
    });
  }

  test('a review returned in another tab stays in the filtered list, with the pages loaded so far', async ({
    page,
    mockBackend,
  }) => {
    const older = { reviewId: 'r2', createdAt: '2026-09-20T10:00:00.000Z' };
    let returned = false;
    const asked: string[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: (url) => {
        asked.push(url.search);
        if (url.searchParams.get('state') !== 'hidden') {
          return listed(() => [review(HIDDEN), review(older)])(url);
        }
        if (url.searchParams.has('cursor')) {
          return apiOk({ items: [review({ ...older, ...HIDDEN })], nextCursor: null });
        }
        return apiOk({ items: [review(HIDDEN)], nextCursor: returned ? null : 'older' });
      },
      'POST /admin/reviews/r2/unhide': () => {
        returned = true;
        return apiError(409, 'REVIEW_NOT_HIDDEN');
      },
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1&state=hidden');
    const states = page.getByTestId('review-state');
    await page.getByTestId('reviews-more').click();
    await expect(states).toHaveText(['Прихований', 'Прихований']);

    await page.getByTestId('review-unhide').last().click();
    await page.getByTestId('reason-confirm').click();

    await expect(states).toHaveText(['Прихований', 'Видимий']);
    // That one review alone was read again, not the list.
    await expect
      .poll(() => asked)
      .toEqual([
        '?salonId=s1&state=hidden',
        '?salonId=s1&state=hidden&cursor=older',
        '?masterId=m1&from=2026-09-20T10:00:00.000Z&to=2026-09-20T10:00:00.001Z',
      ]);

    await page.getByTestId('reviews-refresh').getByRole('button').click();
    await expect(states).toHaveText(['Прихований']);
  });

  test('the dialog of a repeat stays busy, and nothing is told, until the review has been read anew', async ({
    page,
    mockBackend,
  }) => {
    const reviews = holdAfterFirst((_, call) =>
      apiOk({ items: [review(call === 0 ? HIDDEN : {})], nextCursor: null }),
    );
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: reviews.respond,
      'POST /admin/reviews/r1/unhide': apiError(409, 'REVIEW_NOT_HIDDEN'),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');

    await page.getByTestId('review-unhide').click();
    await page.getByTestId('reason-confirm').click();
    await expect.poll(() => reviews.held.length).toBe(1);

    await expect(page.getByTestId('reason-confirm')).toBeDisabled();
    await expect(page.getByTestId('reason-cancel')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reason-dialog')).toBeVisible();
    await expect(toasts(page)).toHaveCount(0);

    await reviews.held[0].release();

    await expect(page.getByTestId('reason-dialog')).toHaveCount(0);
    await expect(toasts(page)).toHaveText(['Відгук уже повернуто.']);
    await expect(page.getByTestId('review-hide')).toBeEnabled();
    await expect.poll(() => mock.bodies['POST /admin/reviews/r1/unhide']).toHaveLength(1);
  });

  for (const { read, row, again } of [
    { read: 'fails', row: {}, again: apiError(500, 'INTERNAL_SERVER_ERROR') },
    // Another review of the same Майстер, left in the same millisecond.
    {
      read: 'does not hold the review',
      row: {},
      again: apiOk({ items: [review({ reviewId: 'r2' })], nextCursor: null }),
    },
    // Hidden once more since, or an index of the table that lags behind.
    {
      read: 'shows the review still hidden',
      row: {},
      again: apiOk({ items: [review(HIDDEN)], nextCursor: null }),
    },
    { read: 'cannot be asked for, with a damaged date', row: { createdAt: '' }, again: null },
  ]) {
    test(`a repeat stays refused, with the reason as typed, when the read after it ${read}`, async ({
      page,
      mockBackend,
    }) => {
      let reads = 0;
      const list = apiOk({ items: [review({ ...HIDDEN, ...row })], nextCursor: null });
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': SALONS,
        'GET /admin/masters': MASTERS,
        [REVIEWS]: () => (reads++ === 0 ? list : again!),
        'POST /admin/reviews/r1/unhide': apiError(409, 'REVIEW_NOT_HIDDEN'),
      });
      await signIn(page, ADMIN, '/reviews?salonId=s1');

      await page.getByTestId('review-unhide').click();
      await page.getByTestId('reason-input').fill('Помилково приховано');
      await page.getByTestId('reason-confirm').click();

      await expect(page.getByTestId('reason-confirm')).toBeEnabled();
      // Told once, whatever the read itself was refused with.
      await expect(toasts(page)).toHaveCount(1);
      await expect(toasts(page)).toContainText('Відгук не приховано. Оновіть сторінку.');
      await expect(page.getByTestId('reason-dialog')).toBeVisible();
      await expect(page.getByTestId('reason-input')).toHaveValue('Помилково приховано');
      await expect(page.getByTestId('review-state')).toHaveText('Прихований');
      await expect.poll(() => mock.bodies['POST /admin/reviews/r1/unhide']).toHaveLength(1);
      await expect.poll(() => mock.bodies[REVIEWS]).toHaveLength(again ? 2 : 1);
    });
  }

  test('returns a hidden review, and the reason is optional there', async ({ page, mockBackend }) => {
    const mock = await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({
        items: [review({ hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Образи' })],
        nextCursor: null,
      }),
      'POST /admin/reviews/r1/unhide': apiOk(review()),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');

    await expect(page.getByTestId('review-state')).toHaveText('Прихований');
    await page.getByTestId('review-unhide').click();
    // Returning a review only undoes the platform's own decision, so it is owed no explanation.
    await expect(page.getByTestId('reason-confirm')).toBeEnabled();
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('review-state')).toHaveText('Видимий');
    expect(mock.bodies['POST /admin/reviews/r1/unhide']).toEqual([{}]);
  });

  for (const { code, name } of LANGUAGES) {
    test(`says that a review has been hidden, and that it has been returned: ${name}`, async ({
      page,
      mockBackend,
    }) => {
      const hidden = { hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Образи' };
      await page.addInitScript((it) => localStorage.setItem('bookme.admin.language', it), code);
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': SALONS,
        'GET /admin/masters': MASTERS,
        [REVIEWS]: apiOk({ items: [review()], nextCursor: null }),
        'POST /admin/reviews/r1/hide': apiOk(review(hidden)),
        'POST /admin/reviews/r1/unhide': apiOk(review()),
      });
      await signIn(page, ADMIN, '/reviews?salonId=s1');
      const told = page.locator('.p-toast-message');

      await page.getByTestId('review-hide').click();
      await page.getByTestId('reason-input').fill('Образи');
      await page.getByTestId('reason-confirm').click();
      await expect(told).toHaveText([MODERATED[code].hidden]);

      await page.getByTestId('review-unhide').click();
      await page.getByTestId('reason-confirm').click();
      await expect(told.filter({ hasText: MODERATED[code].returned })).toHaveCount(1);
    });
  }

  test('the names stay on the row after «Приховати» and after «Повернути»', async ({
    page,
    mockBackend,
  }) => {
    const names = { salonName: 'Beauty Lab', masterName: 'Ion Popa' };
    const hidden = { hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Образи' };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({ items: [review(names)], nextCursor: null }),
      'POST /admin/reviews/r1/hide': apiOk(review({ ...names, ...hidden })),
      'POST /admin/reviews/r1/unhide': apiOk(review(names)),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');
    const expectNamed = async () => {
      await expect(page.getByTestId('review-salon')).toHaveText('Салон: Beauty Lab');
      await expect(page.getByTestId('review-master')).toHaveText('Майстер: Ion Popa');
    };
    await expectNamed();

    await page.getByTestId('review-hide').click();
    await page.getByTestId('reason-input').fill('Образи');
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('review-state')).toHaveText('Прихований');
    await expectNamed();

    await page.getByTestId('review-unhide').click();
    await page.getByTestId('reason-confirm').click();
    await expect(page.getByTestId('review-state')).toHaveText('Видимий');
    await expectNamed();
  });

  for (const { language, both, own, toSalon, toMaster, notice } of [
    {
      language: 'Українська',
      both: 'рейтинг Салону й Майстра буде перераховано',
      own: 'рейтинг Майстра буде перераховано',
      toSalon:
        'Власник і Адміністратори, яким відкрито профіль Салону, отримають сповіщення з причиною — саме так, як ви її напишете. Окремо Майстра й Клієнта не сповіщають.',
      toMaster:
        'Майстер отримає сповіщення з причиною — саме так, як ви її напишете. Клієнта не сповіщають.',
      notice: /сповіщ/i,
    },
    {
      language: 'Русский',
      both: 'рейтинг Салона и Мастера будет пересчитан',
      own: 'рейтинг Мастера будет пересчитан',
      toSalon:
        'Владелец и Администраторы, которым открыт профиль Салона, получат уведомление с причиной — ровно так, как вы её напишете. Отдельно Мастера и Клиента не уведомляют.',
      toMaster:
        'Мастер получит уведомление с причиной — ровно так, как вы её напишете. Клиента не уведомляют.',
      notice: /уведом/i,
    },
    {
      language: 'Română',
      both: 'ratingul Salonului și al Maestrului va fi recalculat',
      own: 'ratingul Maestrului va fi recalculat',
      toSalon:
        'Proprietarul și Administratorii care au acces la profilul Salonului vor primi o notificare cu motivul, exact așa cum îl scrieți. Maestrul și Clientul nu sunt anunțați separat.',
      toMaster:
        'Maestrul va primi o notificare cu motivul, exact așa cum îl scrieți. Clientul nu este anunțat.',
      notice: /notific|anunț/i,
    },
  ]) {
    test(`the dialogs say whose rating moves and who reads the reason: ${language}`, async ({
      page,
      mockBackend,
    }) => {
      const hidden = { hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Образи' };
      // Both kinds of visit in one list, as a Майстер who has left a Салон has them.
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': SALONS,
        'GET /admin/masters': MASTERS,
        [REVIEWS]: apiOk({
          items: [
            review({ reviewId: 'r1' }),
            review({ reviewId: 'r2', salonId: null }),
            review({ reviewId: 'r3', ...hidden }),
            review({ reviewId: 'r4', salonId: null, ...hidden }),
          ],
          nextCursor: null,
        }),
      });
      await signIn(page, ADMIN, '/reviews?masterId=m9');
      await expect(page.getByTestId('review-row')).toHaveCount(4);
      await choose(page.getByTestId('language-switcher'), language);

      const message = page.getByTestId('reason-message');
      const open = (row: number) =>
        page
          .getByTestId('review-row')
          .nth(row)
          .getByTestId(/^review-(un)?hide$/)
          .click();
      const close = async () => {
        await page.getByTestId('reason-cancel').click();
        await expect(message).toHaveCount(0);
      };

      await open(0);
      await expect(message).toContainText(both);
      await expect(message).toContainText(toSalon);
      await close();

      await open(1);
      await expect(message).toContainText(own);
      await expect(message).toContainText(toMaster);
      await expect(message).not.toContainText(/салон|salon/i);
      await close();

      // The return of a review is told to nobody.
      await open(2);
      await expect(message).toContainText(both);
      await expect(message).not.toContainText(notice);
      await close();

      await open(3);
      await expect(message).toContainText(own);
      await expect(message).not.toContainText(/салон|salon/i);
      await expect(message).not.toContainText(notice);
    });
  }

  test('names the author who deleted the account in the language of the panel, also in the dialogs', async ({
    page,
    mockBackend,
  }) => {
    const erased = { clientName: 'Видалений клієнт', clientDeleted: true };
    const hidden = { hiddenAt: '2026-09-22T09:00:00.000Z', hiddenReason: 'Insulte' };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({
        items: [review(erased), review({ reviewId: 'r2' })],
        nextCursor: null,
      }),
      'POST /admin/reviews/r1/hide': apiOk(review({ ...erased, ...hidden })),
      'POST /admin/reviews/r1/unhide': apiOk(review(erased)),
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1');
    const authors = page.getByTestId('review-client');
    const message = page.getByTestId('reason-message');
    await expect(authors).toHaveText(['Видалений клієнт', 'Maria Client']);

    for (const [language, name] of [
      ['Русский', 'Удалённый клиент'],
      ['Română', 'Client șters'],
    ]) {
      await switchLanguage(page, language);
      await expect(authors).toHaveText([name, 'Maria Client']);

      await page.getByTestId('review-hide').first().click();
      await expect(message).toContainText(name);
      await expect(message).not.toContainText('Видалений клієнт');
      await page.getByTestId('reason-input').fill('Insulte');
      await page.getByTestId('reason-confirm').click();
      await expect(message).toHaveCount(0);

      // The row is drawn from the answer now.
      await expect(authors).toHaveText([name, 'Maria Client']);
      await page.getByTestId('review-unhide').click();
      await expect(message).toContainText(name);
      await expect(message).not.toContainText('Видалений клієнт');
      await page.getByTestId('reason-confirm').click();
      await expect(message).toHaveCount(0);
      await expect(authors).toHaveText([name, 'Maria Client']);
    }
  });

  test('pages the feed and says so when a filtered page comes back empty', async ({ page, mockBackend }) => {
    let call = 0;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': SALONS,
      'GET /admin/masters': MASTERS,
      [REVIEWS]: () => {
        call += 1;
        return call === 1
          ? apiOk({ items: [], nextCursor: 'cursor-1' })
          : apiOk({ items: [review({ reviewId: 'r2' })], nextCursor: null });
      },
    });
    await signIn(page, ADMIN, '/reviews?salonId=s1&state=hidden');

    // A rare filter may legitimately answer an empty page that still has rows below it.
    await expect(page.getByTestId('reviews-empty')).toHaveText(
      'На цій сторінці нічого не знайшлось — спробуйте показати давніші.',
    );
    await page.getByTestId('reviews-more').click();

    await expect(page.getByTestId('review-row')).toHaveCount(1);
    await expect(page.getByTestId('reviews-more')).toHaveCount(0);
  });
});

test.describe('вибір профілю для відгуків', () => {
  const SALON = (SALONS.body as { data: { items: [Record<string, unknown>] } }).data.items[0];
  const MASTER = (MASTERS.body as { data: { items: [Record<string, unknown>] } }).data.items[0];
  const listOf = (items: unknown[]) => apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items });

  for (const { testId, list, search, row, call, idOf, item } of [
    {
      testId: 'reviews-scope-master',
      list: '/independent-masters',
      search: 'masters-search',
      row: 'master-row',
      call: 'GET /admin/masters',
      idOf: 'masterId',
      item: MASTER,
    },
    {
      testId: 'reviews-scope-salon',
      list: '/salons',
      search: 'salons-search',
      row: 'salon-row',
      call: 'GET /admin/salons',
      idOf: 'salonId',
      item: SALON,
    },
  ]) {
    test(`${testId} tells namesakes apart, and finds whom ${list} finds`, async ({
      page,
      mockBackend,
    }) => {
      const seen: URLSearchParams[] = [];
      const profile = (id: string, overrides: Record<string, unknown>) => ({
        ...item,
        name: 'Studio Ștefan',
        [idOf]: id,
        ...overrides,
      });
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        'GET /admin/salons': listOf([]),
        'GET /admin/masters': listOf([]),
        [call]: listOf([
          profile('p3', { name: 'Zoe Studio', email: 'zoe@bookme.md' }),
          profile('p2', { email: 'second@bookme.md', phone: '+37379000600' }),
          profile('p1', { email: 'first@bookme.md', phone: '+37360024008' }),
          profile('p0', { email: 'gone@bookme.md', phone: '+37360024008', status: 'deleted' }),
        ]),
        [REVIEWS]: (url) => {
          seen.push(url.searchParams);
          return apiOk({ items: [], nextCursor: null });
        },
      });
      const searches = [
        ['+373 600 24 008', ['first@bookme.md']],
        ['079000600', ['second@bookme.md']],
        ['second@', ['second@bookme.md']],
        ['stefan studio', ['first@bookme.md', 'second@bookme.md']],
      ] as const;

      await signIn(page, ADMIN, '/reviews');
      await expect(page.getByTestId('reviews-scope-empty')).toBeVisible();
      const picker = page.getByTestId(testId);
      await openSelect(picker);
      expect(await optionNames(picker)).toEqual([
        'Studio Ștefan · Chișinău · first@bookme.md · +37360024008',
        'Studio Ștefan · Chișinău · second@bookme.md · +37379000600',
        `Zoe Studio · Chișinău · zoe@bookme.md · ${item['phone']}`,
      ]);
      for (const [typed, found] of searches) {
        await searchOf(picker).fill(typed);
        await expectOnly(optionsOf(picker), found);
      }

      // The one of the two whose phone the support request names: the відгуки read are his.
      await choose(
        picker,
        'Studio Ștefan · Chișinău · second@bookme.md · +37379000600',
        '79 000 600',
      );
      await expect.poll(() => seen.at(-1)?.get(idOf)).toBe('p2');

      await page.goto(`${list}?sort=name&dir=asc`);
      await expect(page.getByTestId(row)).toHaveCount(3);
      for (const [typed, found] of searches) {
        await page.getByTestId(search).fill(typed);
        await expectOnly(page.getByTestId(row), found);
      }
    });
  }

  test('a Видалений profile named by the address stays chosen, marked as one', async ({
    page,
    mockBackend,
  }) => {
    const erased = { name: '', email: '', phone: '', city: '', status: 'deleted' };
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': listOf([
        { ...SALON, salonId: 's0', name: 'Closed Doors', status: 'deleted' },
        SALON,
      ]),
      'GET /admin/masters': listOf([
        { ...MASTER, ...erased, masterId: 'm-gone' },
        { ...MASTER, ...erased, masterId: 'm-left' },
        MASTER,
      ]),
      [REVIEWS]: apiOk({ items: [], nextCursor: null }),
    });

    await signIn(page, ADMIN, '/reviews?salonId=s0');
    await expect(page.getByTestId('reviews-scope-salon').getByRole('combobox')).toHaveText(
      'Closed Doors · Видалений · Chișinău · s1@bookme.md · +37360000000',
    );

    // A deletion takes a Майстер's name, phone and email: his id is all there is to call him by.
    await page.goto('/reviews?masterId=m-gone');
    await expect(page.getByTestId('reviews-scope-master').getByRole('combobox')).toHaveText(
      'm-gone · Видалений',
    );
    await expect(page.getByTestId('reviews-empty')).toBeVisible();
    const picker = page.getByTestId('reviews-scope-master');
    await openSelect(picker);
    expect(await optionNames(picker)).toEqual([
      'Ion Popa · Chișinău · m9@bookme.md · +37360000002',
      'm-gone · Видалений',
    ]);
  });

  test('a profile of the address whom no list holds still shows as a chosen one', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': apiError(500, 'INTERNAL_SERVER_ERROR'),
      'GET /admin/masters': MASTERS,
      [REVIEWS]: apiOk({ items: [], nextCursor: null }),
    });
    const salon = page.getByTestId('reviews-scope-salon').getByRole('combobox');
    const master = page.getByTestId('reviews-scope-master').getByRole('combobox');

    await signIn(page, ADMIN, '/reviews?salonId=s1');
    await expect(salon).toHaveText('Невідомий Салон');
    await expect(master).toHaveText('Оберіть Майстра');

    // A Майстер салону: the picker offers only the Незалежні майстри.
    await page.goto('/reviews?masterId=m1');
    await expect(master).toHaveText('Невідомий Майстер');
    await expect(salon).toHaveText('Оберіть Салон');
  });

  test('a profile no list holds is called as its own відгуки name it', async ({
    page,
    mockBackend,
  }) => {
    let left = [
      review({ masterName: null }),
      review({ reviewId: 'r2', salonName: 'Beauty Lab', masterName: 'Olga Left' }),
    ];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': apiError(500, 'INTERNAL_SERVER_ERROR'),
      'GET /admin/masters': MASTERS,
      [REVIEWS]: ({ searchParams }) =>
        apiOk({
          items:
            searchParams.get('masterId') === 'm9'
              ? [review({ masterId: 'm9', masterName: 'Ion Popa' })]
              : left,
          nextCursor: null,
        }),
    });
    const salon = page.getByTestId('reviews-scope-salon').getByRole('combobox');
    const master = page.getByTestId('reviews-scope-master').getByRole('combobox');

    await signIn(page, ADMIN, '/reviews?salonId=s1');
    await expect(salon).toHaveText('Beauty Lab');
    await expect(master).toHaveText('Оберіть Майстра');

    await page.goto('/reviews?masterId=m1');
    await expect(master).toHaveText('Olga Left');
    await expect(salon).toHaveText('Оберіть Салон');

    await choose(
      page.getByTestId('reviews-scope-master'),
      'Ion Popa · Chișinău · m9@bookme.md · +37360000002',
    );
    await expect(page.getByTestId('review-row')).toHaveCount(1);

    // Never by the name in the rows of the one chosen before.
    left = [];
    await page.goBack();
    await expect(page.getByTestId('reviews-empty')).toBeVisible();
    await expect(master).toHaveText('Невідомий Майстер');
  });

  const REFUSED = apiError(503, 'INTERNAL_SERVER_ERROR');
  const PICKERS = [
    {
      testId: 'reviews-scope-salon',
      call: 'GET /admin/salons',
      other: 'GET /admin/masters',
      item: SALON,
      before: { ...SALON, salonId: 's0', name: 'Alpha Nails' },
      chosen: 'salonId=s1',
      unknown: 'Невідомий Салон',
      name: 'Beauty Lab · Chișinău · s1@bookme.md · +37360000000',
    },
    {
      testId: 'reviews-scope-master',
      call: 'GET /admin/masters',
      other: 'GET /admin/salons',
      item: MASTER,
      before: { ...MASTER, masterId: 'm0', name: 'Ana Rusu' },
      chosen: 'masterId=m9',
      unknown: 'Невідомий Майстер',
      name: 'Ion Popa · Chișinău · m9@bookme.md · +37360000002',
    },
  ];

  for (const { testId, call, other, item, before, chosen, unknown, name } of PICKERS) {
    test(`${testId} says that its list did not load, and reads it when it is opened again`, async ({
      page,
      mockBackend,
    }) => {
      let answers = false;
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [other]: REFUSED,
        [call]: () => (answers ? listOf([item]) : REFUSED),
      });
      const picker = page.getByTestId(testId);

      await signIn(page, ADMIN, '/reviews');
      await openList(picker);
      await expect(notLoadedIn(picker)).toBeVisible();
      await searchOf(picker).fill('studio');
      await expect(notLoadedIn(picker)).toHaveCount(1);
      await expect(nothingFoundIn(picker)).toHaveCount(0);

      await closeList(picker);
      answers = true;
      await openSelect(picker);
      expect(await optionNames(picker)).toEqual([name]);
      await expect(notLoadedIn(picker)).toHaveCount(0);
      await searchOf(picker).fill('studio');
      await expect(nothingFoundIn(picker)).toBeVisible();
      // The other list did not load either: it waits for its own picker.
      expect(mock.bodies[other]).toHaveLength(1);
    });

    test(`${testId} says it once also under the one the address chooses`, async ({
      page,
      mockBackend,
    }) => {
      let answers = false;
      await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        [other]: REFUSED,
        [call]: () => (answers ? listOf([before, item]) : REFUSED),
        [REVIEWS]: apiOk({ items: [review()], nextCursor: null }),
      });
      const picker = page.getByTestId(testId);

      await signIn(page, ADMIN, `/reviews?${chosen}`);
      await expect(page.getByTestId('review-row')).toHaveCount(1);
      await openList(picker);
      await expect(notLoadedIn(picker)).toBeVisible();
      expect(await optionNames(picker)).toEqual([unknown]);
      // A search that leaves no option: the list then says it itself, not the line under it.
      await searchOf(picker).fill('studio');
      await expect(optionsOf(picker)).toHaveCount(0);
      await expect(notLoadedIn(picker)).toHaveCount(1);

      await closeList(picker);
      answers = true;
      await openSelect(picker);
      await expect(picker.getByRole('combobox')).toHaveText(name);
      await expect(notLoadedIn(picker)).toHaveCount(0);
      // The keyboard still stands on the chosen one, not on whoever comes first now.
      await expect(optionsOf(picker)).toHaveCount(2);
      await expect(activeOptionOf(picker)).toHaveAccessibleName(name);
      await expect(page).toHaveURL(new RegExp(`${chosen}$`));
      await expect(page.getByTestId('review-row')).toHaveCount(1);
    });
  }

  test('a list still on its way does not open, and is never one in which nothing was found', async ({
    page,
    mockBackend,
  }) => {
    const salons = holdResponse(SALONS);
    const masters = holdAfterFirst((_, call) => (call === 0 ? REFUSED : MASTERS));
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons': salons.respond,
      'GET /admin/masters': masters.respond,
    });
    const salon = page.getByTestId('reviews-scope-salon');
    const master = page.getByTestId('reviews-scope-master');

    await signIn(page, ADMIN, '/reviews');
    await salons.requested;
    await expect(spinnerOf(salon)).toBeVisible();
    await salon.getByRole('combobox').click();
    await page.keyboard.press('Enter');
    await expect(salon.getByRole('combobox')).toBeFocused();
    await salons.release();
    await expect(spinnerOf(salon)).toHaveCount(0);
    await expect(salon.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
    await openSelect(salon);
    await closeList(salon);

    // A repeat goes on under the open list, and its options come into it.
    await expect(spinnerOf(master)).toHaveCount(0);
    await openList(master);
    await expect.poll(() => masters.held.length).toBe(1);
    await expect(loadingIn(master)).toBeVisible();
    await searchOf(master).fill('popa');
    await expect(loadingIn(master)).toHaveCount(1);
    await expect(nothingFoundIn(master)).toHaveCount(0);
    await masters.held[0].release();
    await expectOnly(optionsOf(master), ['Ion Popa']);
    await expect(loadingIn(master)).toHaveCount(0);
    expect(masters.held).toHaveLength(1);
  });
});

test.describe('вкладка «Відгуки» картки', () => {
  // Far from the salon's zone on purpose: a card prints — and filters on — the venue's clock.
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('reads the Салон’s own feed and says the text cannot be edited', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      [REVIEWS]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: [review()], nextCursor: null });
      },
    });

    await signIn(page, ADMIN, '/salons/s1/reviews');

    await expect(page.getByTestId('review-row')).toHaveCount(1);
    await expect(page.getByTestId('reviews-readonly')).toContainText('змінити неможливо');
    // The Салон's clock, not the platform's and not the browser's: 10:00Z is 13:00 in Chișinău.
    await expect(page.getByTestId('review-when')).toContainText('13:00');
    expect(seen.at(-1)?.get('salonId')).toBe('s1');
    expect(seen.at(-1)?.has('masterId')).toBe(false);
    await expect(ratingField(page)).toContainText(RATING_OF.uk.salon);
  });

  /**
   * The day filters of a card are cut on the venue's clock too. A Салон two hours behind the
   * platform would otherwise lose the reviews of its own last evening off the end of the window.
   */
  test('cuts the day filters on the Салон’s clock, not the platform’s', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard({ timezone: 'Europe/Lisbon' })),
      [REVIEWS]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: [], nextCursor: null });
      },
    });

    await signIn(page, ADMIN, '/salons/s1/reviews');
    await page.getByTestId('reviews-filter-from').fill('2026-09-01');

    await expect
      .poll(() => seen.at(-1)?.get('from'))
      // Midnight in Lisbon on 1 September, not in Chișinău (21:00Z the day before).
      .toBe('2026-08-31T23:00:00.000Z');
  });

  test('a Майстер салону is read inside his Салон — what he earned here', async ({ page, mockBackend }) => {
    const seen: URLSearchParams[] = [];
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/masters/m1': apiOk(salonMasterCard()),
      [REVIEWS]: (url) => {
        seen.push(url.searchParams);
        return apiOk({ items: [review()], nextCursor: null });
      },
    });

    await signIn(page, ADMIN, '/salons/s1/masters/m1/reviews');

    await expect(page.getByTestId('review-row')).toHaveCount(1);
    expect(seen.at(-1)?.get('salonId')).toBe('s1');
    expect(seen.at(-1)?.get('masterId')).toBe('m1');
    // Of the two scores of such a visit the filter counts his own.
    await expect(ratingField(page)).toContainText(RATING_OF.uk.master);
  });

  test('the Салон’s names the Майстер of each row, a Власник-майстер too', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': apiOk(salonCard()),
      'GET /admin/salons/s1/masters/s1': apiOk(
        salonMasterCard({ masterId: 's1', masterName: 'Ana Rusu' }),
      ),
      [REVIEWS]: apiOk({
        items: [
          review({ salonName: 'Beauty Lab', masterName: 'Ion Popa' }),
          review({
            reviewId: 'r2',
            masterId: 's1',
            salonName: 'Beauty Lab',
            masterName: 'Ana Rusu',
          }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/salons/s1/reviews');

    const masters = page.getByTestId('review-master');
    await expect(masters).toHaveText(['Майстер: Ion Popa', 'Майстер: Ana Rusu']);
    await masters.last().getByRole('link', { name: 'Ana Rusu' }).click();
    await expect(page).toHaveURL(/\/salons\/s1\/masters\/s1\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Ana Rusu');
  });

  test('a Незалежний майстер’s names the former Салон of a visit made there', async ({
    page,
    mockBackend,
  }) => {
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk({
        ...salonCard({ name: 'Ion Popa' }),
        masterId: 'm1',
        specialization: 'barber',
        salon: null,
      }),
      'GET /admin/salons/s7': apiOk(salonCard({ salonId: 's7', name: 'Former Studio' })),
      [REVIEWS]: apiOk({
        items: [
          review({ salonId: null, salonName: null, masterName: 'Ion Popa' }),
          review({
            reviewId: 'r2',
            salonId: 's7',
            salonName: 'Former Studio',
            masterName: 'Ion Popa',
          }),
        ],
        nextCursor: null,
      }),
    });
    await signIn(page, ADMIN, '/independent-masters/m1/reviews');

    const rows = page.getByTestId('review-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByTestId('review-salon')).toHaveCount(0);
    await expect(rows.last().getByTestId('review-salon')).toHaveText('Салон: Former Studio');
    await expect(
      rows.last().getByTestId('review-master').getByRole('link', { name: 'Ion Popa' }),
    ).toHaveAttribute('href', '/salons/s7/masters/m1');
    await rows.last().getByRole('link', { name: 'Former Studio' }).click();
    await expect(page).toHaveURL(/\/salons\/s7\/profile$/);
    await expect(page.getByTestId('card-title')).toHaveText('Former Studio');
  });

  test('a review hidden in another tab shows that tab’s reason, and «Профіль» the «Рейтинг» it left', async ({
    page,
    mockBackend,
  }) => {
    let hidden = false;
    await mockBackend(ADMIN, {
      'GET /admin/me': ME,
      'GET /admin/salons/s1': () => apiOk(salonCard({ rating: hidden ? 4.9 : 3.1 })),
      [REVIEWS]: listed(() => [review(hidden ? { ...HIDDEN, hiddenReason: 'Спам' } : {})]),
      'POST /admin/reviews/r1/hide': () => {
        hidden = true;
        return apiError(409, 'REVIEW_ALREADY_HIDDEN');
      },
    });
    await signIn(page, ADMIN, '/salons/s1/profile');
    const rating = page.getByTestId('field-rating');
    const openTab = (label: string) =>
      page.getByTestId('card-tab').filter({ hasText: label }).click();
    await expect(rating).toContainText('3,1');

    await openTab('Відгуки');
    await page.getByTestId('review-hide').click();
    await page.getByTestId('reason-input').fill('Образи');
    await page.getByTestId('reason-confirm').click();

    await expect(page.getByTestId('review-state')).toHaveText('Прихований');
    await expect(page.getByTestId('review-hidden-reason')).toHaveText('Причина: Спам');
    await expect(toasts(page)).toHaveText(['Відгук уже приховано.']);
    await openTab('Профіль');
    await expect(rating).toContainText('4,9');
  });

  /** One card of each kind that shows a «Рейтинг». */
  for (const { name, path, card, routes } of [
    {
      name: 'Салон',
      path: '/salons/s1',
      card: 'GET /admin/salons/s1',
      routes: (rating: () => number) => ({
        'GET /admin/salons/s1': () => apiOk(salonCard({ rating: rating() })),
      }),
    },
    {
      name: 'Незалежний майстер',
      path: '/independent-masters/m1',
      card: 'GET /admin/masters/m1',
      routes: (rating: () => number) => ({
        'GET /admin/masters/m1': () =>
          apiOk({
            ...salonCard({ name: 'Ion Popa', rating: rating() }),
            masterId: 'm1',
            specialization: 'barber',
            salon: null,
          }),
      }),
    },
    {
      name: 'Майстер салону',
      path: '/salons/s1/masters/m1',
      card: 'GET /admin/salons/s1/masters/m1',
      routes: (rating: () => number) => ({
        'GET /admin/salons/s1': apiOk(salonCard()),
        'GET /admin/salons/s1/masters/m1': () => apiOk(salonMasterCard({ rating: rating() })),
      }),
    },
  ]) {
    test(`${name}: «Профіль» shows the «Рейтинг» a hidden or returned review leaves`, async ({
      page,
      mockBackend,
    }) => {
      let hidden = false;
      const state = () => review(hidden ? { hiddenAt: '2026-09-22T09:00:00.000Z' } : {});
      const turn = (next: boolean) => () => {
        hidden = next;
        return apiOk(state());
      };
      const mock = await mockBackend(ADMIN, {
        'GET /admin/me': ME,
        ...routes(() => (hidden ? 4.9 : 3.1)),
        [REVIEWS]: () => apiOk({ items: [state()], nextCursor: null }),
        'POST /admin/reviews/r1/hide': turn(true),
        'POST /admin/reviews/r1/unhide': turn(false),
      });
      await signIn(page, ADMIN, `${path}/profile`);
      const rating = page.getByTestId('field-rating');
      const openTab = (label: string) =>
        page.getByTestId('card-tab').filter({ hasText: label }).click();
      await expect(rating).toContainText('3,1');

      await openTab('Відгуки');
      await page.getByTestId('review-hide').click();
      await page.getByTestId('reason-input').fill('Образи');
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('review-unhide')).toBeVisible();
      await openTab('Профіль');
      await expect(rating).toContainText('4,9');

      await openTab('Відгуки');
      await page.getByTestId('review-unhide').click();
      await page.getByTestId('reason-confirm').click();
      await expect(page.getByTestId('review-hide')).toBeVisible();
      await openTab('Профіль');
      await expect(rating).toContainText('3,1');
      // Once to open the card, and once after each of the two actions.
      await expect.poll(() => mock.bodies[card]).toHaveLength(3);
    });
  }
});
