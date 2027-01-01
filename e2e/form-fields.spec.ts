import type { Locator, Page } from '@playwright/test';
import { apiError, apiOk, holdResponse, type MockRoutes } from './fixtures/api-mock';
import { ADMIN, expect, signIn, test } from './fixtures/app.fixture';
import { fillDay } from './fixtures/date-field';
import { expectMarked, expectUnmarked, paste } from './fixtures/field';

/**
 * What every form of the panel owes its fields, whatever it edits: a reason longer than the Журнал
 * takes is not cut, but marked and held back; and while a save is on its way nothing in the form can
 * be changed, for it would be lost with the answer, nor does the focus go anywhere. Once refused, the
 * form is as open as before. In the forms of one record a field that the refusal names is marked,
 * until any field changes.
 *
 * What each form says under its own fields its own suite covers.
 */

const ME = apiOk({ adminId: 'e2e-user-sub', email: ADMIN.email });
const SEEN = '2026-05-02T11:30:00.000Z';

const PROFILE = {
  name: 'Beauty Lab',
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
};

const SALON_MASTER = {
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
};

const SERVICE = {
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
};
const COPY = { ...SERVICE, catalog: { durationMinutes: 30, price: 500, isActive: true } };

const open = (dayOfWeek: number) => ({
  dayOfWeek,
  isOpen: true,
  slots: [{ start: '09:00', end: '18:00' }],
});
const closed = (dayOfWeek: number) => ({ dayOfWeek, isOpen: false, slots: [] });
const WEEK = [closed(0), open(1), open(2), open(3), open(4), open(5), closed(6)];

/** `from`, the Monday the calendar starts on, is the venue's today. */
const schedule = (url: URL) =>
  apiOk({
    weeklyHours: WEEK,
    schedulePattern: null,
    timeOff: [],
    appointments: [],
    todayDate: url.searchParams.get('from') ?? '',
    timezone: 'Europe/Chisinau',
  });

const salonRoutes: MockRoutes = {
  'GET /admin/me': ME,
  'GET /admin/salons/s1': apiOk({ ...PROFILE, salonId: 's1', ownerName: 'Ana Rusu' }),
  'GET /admin/dictionaries': apiOk({
    serviceCategories: ['haircut', 'styling'],
    specializations: ['barber', 'cosmetologist'],
    serviceCurrencies: ['MDL'],
  }),
};
const salonMasterRoutes: MockRoutes = {
  ...salonRoutes,
  'GET /admin/salons/s1/masters/m2': apiOk(SALON_MASTER),
  'GET /admin/salons/s1/hours': apiOk({ days: WEEK }),
  'GET /admin/salons/s1/masters/m2/schedule': schedule,
};

type FormCase = {
  name: string;
  path: string;
  routes: MockRoutes;
  /** The route of the save. */
  save: string;
  /**
   * Opens the form and changes it, so that it can be saved. A change that gives the form more fields
   * waits for them: they are drawn a moment after it, and would look like a change made later.
   */
  change: (page: Page) => Promise<void>;
  form: string;
  reason: string;
  saveButton: string;
  /**
   * The field `change` types into, and its name in the body. Only of the forms that mark what the
   * backend has refused: the week, the Ротація and the Відсутність say it in the form as a whole.
   * `hint` describes it all the same, after the text of a refusal.
   */
  refused?: { field: string; sentAs: string; hint?: string };
};

const FORMS: FormCase[] = [
  {
    name: 'профіль Салону',
    path: '/salons/s1/profile',
    routes: salonRoutes,
    save: 'PATCH /admin/salons/s1/profile',
    change: async (page) => {
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('15');
    },
    form: 'profile-form',
    reason: 'edit-reason',
    saveButton: 'edit-save',
    refused: { field: 'edit-bufferMinutes', sentAs: 'bufferMinutes' },
  },
  {
    name: 'профіль Незалежного майстра',
    path: '/independent-masters/m1/profile',
    routes: {
      'GET /admin/me': ME,
      'GET /admin/masters/m1': apiOk({
        ...PROFILE,
        masterId: 'm1',
        specialization: 'barber',
        salon: null,
      }),
    },
    save: 'PATCH /admin/masters/m1',
    change: async (page) => {
      await page.getByTestId('profile-edit').click();
      await page.getByTestId('edit-bufferMinutes').fill('15');
    },
    form: 'profile-form',
    reason: 'edit-reason',
    saveButton: 'edit-save',
    refused: { field: 'edit-bufferMinutes', sentAs: 'bufferMinutes' },
  },
  {
    name: 'Майстер салону',
    path: '/salons/s1/masters/m2/profile',
    routes: salonMasterRoutes,
    save: 'PATCH /admin/salons/s1/masters/m2',
    change: async (page) => {
      await page.getByTestId('master-edit').click();
      await page.getByTestId('edit-commissionPercent').fill('50');
    },
    form: 'master-form',
    reason: 'edit-reason',
    saveButton: 'edit-save',
    refused: {
      field: 'edit-commissionPercent',
      sentAs: 'commissionPercent',
      hint: 'Нову Комісію має погодити Майстер; доти діє поточна.',
    },
  },
  {
    name: 'позиція Каталогу послуг',
    path: '/salons/s1/services',
    routes: {
      ...salonRoutes,
      'GET /admin/salons/s1/services': apiOk({ items: [SERVICE], bookingCounts: {} }),
    },
    save: 'PATCH /admin/salons/s1/services/svc1',
    change: async (page) => {
      await page.getByTestId('service-edit').click();
      await page.getByTestId('service-price').fill('600');
    },
    form: 'service-form',
    reason: 'service-reason',
    saveButton: 'service-save',
    refused: { field: 'service-price', sentAs: 'price' },
  },
  {
    name: 'Копія майстра',
    path: '/salons/s1/masters/m2/services',
    routes: {
      ...salonMasterRoutes,
      'GET /admin/salons/s1/services': apiOk({ items: [SERVICE], bookingCounts: {} }),
      'GET /admin/salons/s1/masters/m2/services': apiOk({ items: [COPY], bookingCounts: {} }),
    },
    save: 'PATCH /admin/salons/s1/masters/m2/services/svc1',
    change: async (page) => {
      await page.getByTestId('copy-edit').click();
      await page.getByTestId('copy-price').fill('600');
    },
    form: 'copy-form',
    reason: 'copy-reason',
    saveButton: 'copy-save',
    refused: { field: 'copy-price', sentAs: 'price' },
  },
  {
    name: 'тижневі години',
    path: '/salons/s1/masters/m2/schedule',
    routes: salonMasterRoutes,
    save: 'PUT /admin/salons/s1/masters/m2/hours',
    change: async (page) => {
      await page.getByTestId('hours-edit').click();
      await page.getByTestId('hours-end').first().fill('17:00');
    },
    form: 'hours-form',
    reason: 'hours-reason',
    saveButton: 'hours-save',
  },
  {
    name: 'Ротація',
    path: '/salons/s1/masters/m2/schedule',
    routes: salonMasterRoutes,
    save: 'PUT /admin/salons/s1/masters/m2/schedule-pattern',
    change: async (page) => {
      await page.getByTestId('rotation-edit').click();
      await page.getByTestId('rotation-length').fill('5');
      await expect(page.getByTestId('rotation-day')).toHaveCount(5);
    },
    form: 'rotation-form',
    reason: 'rotation-reason',
    saveButton: 'rotation-save',
  },
  {
    name: 'Відсутність',
    path: '/salons/s1/masters/m2/schedule',
    routes: salonMasterRoutes,
    save: 'POST /admin/salons/s1/masters/m2/time-off',
    change: async (page) => {
      const today = await page.getByTestId('calendar-day').first().getAttribute('data-date');
      await page.getByTestId('time-off-add').click();
      await page.getByTestId('time-off-type-CUSTOM_HOURS').check();
      await expect(page.getByTestId('time-off-end')).toBeVisible();
      await fillDay(page.getByTestId('time-off-from'), today!);
      await fillDay(page.getByTestId('time-off-to'), today!);
    },
    form: 'time-off-form',
    reason: 'time-off-audit-reason',
    saveButton: 'time-off-save',
  },
];

const openToChange = (locator: Locator): Locator => locator.and(locator.page().locator(':enabled'));
const textsOf = (form: Locator): Locator =>
  openToChange(
    form.locator(
      'input:not([type="checkbox"], [type="radio"], [role]), app-date-field input, textarea',
    ),
  );
const choicesOf = (form: Locator): Locator =>
  openToChange(form.locator('input[type="checkbox"], input[type="radio"]'));
const listsOf = (form: Locator): Locator =>
  form.locator('.p-select:not(.p-disabled)').getByRole('combobox');

/** Everything a form holds, as a person sees it. */
const heldBy = async (form: Locator): Promise<unknown> => ({
  texts: await textsOf(form).evaluateAll((fields) =>
    fields.map((field) => (field as HTMLInputElement).value),
  ),
  choices: await choicesOf(form).evaluateAll((boxes) =>
    boxes.map((box) => (box as HTMLInputElement).checked),
  ),
  drawn: await form.locator('.p-checkbox-checked').count(),
  lists: await listsOf(form).allTextContents(),
});

test.describe('поля форм', () => {
  for (const form of FORMS) {
    test(`${form.name}: a reason too long for the Журнал stays whole, is marked and holds the save back`, async ({
      page,
      mockBackend,
    }) => {
      const mock = await mockBackend(ADMIN, {
        ...form.routes,
        [form.save]: apiError(500, 'INTERNAL_SERVER_ERROR'),
      });
      await signIn(page, ADMIN, form.path);
      await form.change(page);
      const reason = page.getByTestId(form.reason);
      const save = page.getByTestId(form.saveButton);
      await expect(save).toBeEnabled();

      await paste(reason, 'a'.repeat(501));

      await expect(reason).toHaveValue('a'.repeat(501));
      await expectMarked(reason, 'Не більше 500 символів.');
      await expect(save).toBeDisabled();
      await reason.press('Enter');

      await paste(reason, 'a'.repeat(500));
      await expectUnmarked(reason);
      await save.click();
      await expect
        .poll(() => mock.bodies[form.save]?.map((body) => (body as { reason: string }).reason))
        .toEqual(['a'.repeat(500)]);
    });

    test(`${form.name}: takes nothing while it is being saved, and everything again once refused`, async ({
      page,
      mockBackend,
    }) => {
      const refusal = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
      await mockBackend(ADMIN, { ...form.routes, [form.save]: refusal.respond });
      await signIn(page, ADMIN, form.path);
      await form.change(page);
      const fields = page.getByTestId(form.form);
      const reason = page.getByTestId(form.reason);
      await reason.fill('Owner asked');
      const sent = await heldBy(fields);

      // An Enter does nothing while the button is still drawn disabled.
      await expect(page.getByTestId(form.saveButton)).toBeEnabled();
      await reason.press('Enter');
      await refusal.requested;

      await expect(page.getByTestId(form.saveButton)).toBeDisabled();
      await expect(reason).toBeFocused();
      const [texts, choices, lists] = await Promise.all(
        [textsOf, choicesOf, listsOf].map((of) => of(fields).all()),
      );
      // A date is picked as well as typed.
      const calendars = await fields.locator('app-date-field button').all();
      for (const calendar of calendars) {
        await expect(calendar).toBeDisabled();
      }
      for (const field of texts) {
        await expect(field).not.toBeEditable();
        await field.focus();
        await page.keyboard.press('ArrowUp');
        await page.keyboard.insertText('7');
        await expect(field).toBeFocused();
      }
      for (const choice of choices) {
        // Compared after each press: a second one would undo the first.
        for (const press of ['Space', 'ArrowDown', 'click']) {
          await choice.focus();
          await (press === 'click' ? choice.click() : page.keyboard.press(press));
          expect(await heldBy(fields), press).toEqual(sent);
          // An arrow goes on to the next radio, as it always does.
          if (press !== 'ArrowDown') {
            await expect(choice).toBeFocused();
          }
        }
      }
      for (const list of lists) {
        await list.click();
        await page.keyboard.press('ArrowDown');
      }
      await expect(page.locator('.p-select-overlay')).toHaveCount(0);
      expect(await heldBy(fields)).toEqual(sent);

      await reason.focus();
      await refusal.release();
      await expect(page.getByTestId(form.saveButton)).toBeEnabled();
      await expect(reason).toBeFocused();
      for (const field of texts) {
        await expect(field).toBeEditable();
      }
      for (const calendar of calendars) {
        await expect(calendar).toBeEnabled();
      }
      // One press each, as none of those made meanwhile is left to undo.
      for (const choice of choices) {
        const checked = await choice.isChecked();
        await choice.click();
        await expect(choice).toBeChecked({
          checked: (await choice.getAttribute('type')) === 'radio' || !checked,
        });
      }
    });
  }

  for (const form of FORMS) {
    test(`${form.name}: what is pressed right after «Зберегти» is in neither the form nor what is saved`, async ({
      page,
      mockBackend,
    }) => {
      const refusal = holdResponse(apiError(500, 'INTERNAL_SERVER_ERROR'));
      const mock = await mockBackend(ADMIN, { ...form.routes, [form.save]: refusal.respond });
      await signIn(page, ADMIN, form.path);
      await form.change(page);
      const fields = page.getByTestId(form.form);
      const reason = page.getByTestId(form.reason);
      await reason.fill('Owner asked');
      await expect(page.getByTestId(form.saveButton)).toBeEnabled();
      const sent = await heldBy(fields);

      // From the page itself, once the form has taken the save: a key sent by the test would come
      // before the next redraw only by chance.
      await fields.evaluate((form) => {
        addEventListener(
          'submit',
          () => {
            document.execCommand('insertText', false, '7');
            form
              .querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]')
              .forEach((choice) => choice.click());
          },
          { once: true },
        );
      });
      await reason.press('Enter');
      await refusal.requested;

      expect(await heldBy(fields)).toEqual(sent);
      expect(mock.bodies[form.save]).toEqual([expect.objectContaining({ reason: 'Owner asked' })]);
      await refusal.release();
      await expect(page.getByTestId(form.saveButton)).toBeEnabled();
      expect(await heldBy(fields)).toEqual(sent);
    });
  }

  for (const { name, refused, ...form } of FORMS) {
    if (!refused) {
      continue;
    }
    test(`${name}: a field the backend refuses is marked and has the focus, one it does not have changes nothing`, async ({
      page,
      mockBackend,
    }) => {
      const refusals = ['_root', refused.sentAs];
      const { hint = '' } = refused;
      const mock = await mockBackend(ADMIN, {
        ...form.routes,
        // Of a field too: a rule the panel has no words for.
        [form.save]: () =>
          apiError(422, 'VALIDATION_ERROR', 'Validation failed', {
            body: { [refusals.shift()!]: ['Said in words the panel does not know'] },
          }),
      });
      await signIn(page, ADMIN, form.path);
      await form.change(page);
      const field = page.getByTestId(refused.field);
      const save = page.getByTestId(form.saveButton);
      const typed = await field.inputValue();

      await save.click();
      await expect(page.locator('.p-toast-message')).toContainText('Дані не пройшли перевірку.');
      await expect(save).toBeEnabled();
      await expectUnmarked(field, hint);
      await expect(page.getByTestId(form.form).locator('app-field-error')).toHaveCount(0);

      await save.click();
      await expectMarked(field, `Перевірте значення. ${hint}`.trim());
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(typed);
      await expect(save).toBeDisabled();

      await field.fill('20');
      await expectUnmarked(field, hint);
      await expect(save).toBeEnabled();
      expect(mock.bodies[form.save]).toHaveLength(2);
    });
  }
});
