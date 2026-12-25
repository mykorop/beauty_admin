import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ApiError } from '../core/api/api-error';
import type { TranslationKey } from '../i18n/translations';
import { isMarked } from './marked-field';
import { markRefused, refusalIn } from './refused-fields';

const refusal = (body: Record<string, string[]>): ApiError =>
  new ApiError('VALIDATION_ERROR', 'Validation failed', 422, { body });

describe('markRefused', () => {
  let form: FormGroup<{
    name: FormControl<string>;
    city: FormControl<string>;
    postalCode: FormControl<string>;
  }>;

  const said = () =>
    Object.fromEntries(
      Object.entries(form.controls).map(([field, control]) => [field, refusalIn(control)]),
    );

  beforeEach(() => {
    const field = (value: string) =>
      new FormControl(value, { nonNullable: true, validators: Validators.required });
    form = new FormGroup({
      name: field('Ana'),
      city: field('0100000'),
      postalCode: field('MD-2012'),
    });
  });

  it('marks the field the refusal names, typed into or not, and no other', () => {
    expect(markRefused(form, refusal({ name: ['Links are not allowed in a name'] }))).toBeTrue();

    expect(said()).toEqual({ name: 'field.error.noLinks', city: null, postalCode: null });
    expect(form.controls.name.dirty).toBeFalse();
    expect(isMarked(form.controls.name)).toBeTrue();
    expect(isMarked(form.controls.city)).toBeFalse();
    expect(isMarked(form)).toBeTrue();
  });

  it('takes every mark away once any field of the form changes', () => {
    markRefused(
      form,
      refusal({
        name: ['Links are not allowed in a name'],
        postalCode: ['addressZipCode must belong to addressCityCode'],
      }),
    );

    form.controls.city.setValue('0300000');

    expect(said()).toEqual({ name: null, city: null, postalCode: null });
    expect(isMarked(form)).toBeFalse();
    expect(form.valid).toBeTrue();
  });

  it('leaves a field to its own rules after that', () => {
    markRefused(form, refusal({ name: ['Links are not allowed in a name'] }));

    form.controls.name.markAsDirty();
    form.controls.name.setValue('');

    expect(refusalIn(form.controls.name)).toBeNull();
    expect(isMarked(form.controls.name)).toBeTrue();
  });

  it('reads a path by its first part', () => {
    markRefused(form, refusal({ 'city.1.code': ['must identify a supported Moldova city'] }));

    expect(refusalIn(form.controls.city)).toBe('field.error.cityCodeUnlisted');
  });

  it('marks nothing when the refusal names no field of the form, or none at all', () => {
    for (const error of [
      refusal({ _root: ['at least one profile field is required'], timezone: ['Required'] }),
      new ApiError('BAD_REQUEST', 'Bad request', 400),
      new ApiError('SALON_DELETED', 'Deleted', 409, { salonId: 's1' }),
      new Error('Not a refusal'),
    ]) {
      expect(markRefused(form, error)).toBeFalse();
      expect(isMarked(form)).toBeFalse();
    }
  });

  it('leaves out a disabled field: it is not sent, and its mark could not be taken away', () => {
    form.controls.city.disable();

    expect(markRefused(form, refusal({ city: ['Required'] }))).toBeFalse();
    expect(isMarked(form)).toBeFalse();
  });

  const sentences: [string[], TranslationKey][] = [
    [
      ['Invisible or line-breaking characters are not allowed in a name'],
      'field.error.noInvisibleChars',
    ],
    [['Links are not allowed in a name'], 'field.error.noLinks'],
    [['A name may not use the BookMe brand'], 'field.error.noBrandName'],
    [['Phone numbers are not allowed in a name'], 'field.error.noPhoneInName'],
    [['Salon name must not contain HTML tags'], 'field.error.noHtmlTags'],
    [['Salon description must not contain HTML tags'], 'field.error.noHtmlTags'],
    [['Only Instagram, Facebook or TikTok links are allowed'], 'field.error.onlySocialLinks'],
    [['A link or handle may not use the BookMe brand'], 'field.error.noBrandInLink'],
    [
      ['Line breaks, tabs and other control characters are not allowed in an address'],
      'field.error.noControlCharsInAddress',
    ],
    [['Links and handles are not allowed in an address'], 'field.error.noLinksInAddress'],
    [['An address may not use the BookMe brand'], 'field.error.noBrandInAddress'],
    [['Phone numbers are not allowed in an address'], 'field.error.noPhoneInAddress'],
    [['must identify a supported Moldova city'], 'field.error.cityCodeUnlisted'],
    [['Unsupported Moldova city'], 'field.error.cityCodeUnlisted'],
    [['addressZipCode must belong to addressCityCode'], 'field.error.postalCodeOfAnotherCity'],
    [['Postal code does not belong to the selected city'], 'field.error.postalCodeOfAnotherCity'],
    [['phone must be a full Moldovan or Ukrainian number'], 'field.error.phone'],
    // A rule the panel does not know, or one said in other words since.
    [['String must contain at most 60 character(s)'], 'field.error.checkValue'],
    [[], 'field.error.checkValue'],
    // Of several the first one it knows.
    [
      [
        'String must contain at most 60 character(s)',
        'Links are not allowed in a name',
        'A name may not use the BookMe brand',
      ],
      'field.error.noLinks',
    ],
  ];
  for (const [messages, key] of sentences) {
    it(`words [${messages.join('; ')}] as ${key}`, () => {
      markRefused(form, refusal({ name: messages }));

      expect(refusalIn(form.controls.name)).toBe(key);
    });
  }
});
