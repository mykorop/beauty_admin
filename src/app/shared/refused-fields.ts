import type { AbstractControl } from '@angular/forms';
import { take } from 'rxjs';
import { ApiError } from '../core/api/api-error';
import type { TranslationKey } from '../i18n/translations';

/** The error of a field the backend has refused. It holds the key of the words, not the words. */
const REFUSED = 'refused';

/**
 * The backend's own messages (`packages/shared`: `utils/validators.ts`, `schemas/salon.schema.ts`,
 * `constants/moldova-locations.ts`, `services/moldova-address.service.ts` and
 * `services/profile-phone-change.service.ts`) → the sentence for each, in the words of BookMe
 * Business where it has them. Only the rules the backend alone judges: `field-rules.ts` holds a
 * field to the others before it is sent.
 */
const SENTENCES: Partial<Record<string, TranslationKey>> = {
  'Invisible or line-breaking characters are not allowed in a name': 'field.error.noInvisibleChars',
  'Links are not allowed in a name': 'field.error.noLinks',
  'A name may not use the BookMe brand': 'field.error.noBrandName',
  'Phone numbers are not allowed in a name': 'field.error.noPhoneInName',
  'Salon name must not contain HTML tags': 'field.error.noHtmlTags',
  'Salon description must not contain HTML tags': 'field.error.noHtmlTags',
  'Only Instagram, Facebook or TikTok links are allowed': 'field.error.onlySocialLinks',
  'A link or handle may not use the BookMe brand': 'field.error.noBrandInLink',
  'Line breaks, tabs and other control characters are not allowed in an address':
    'field.error.noControlCharsInAddress',
  'Links and handles are not allowed in an address': 'field.error.noLinksInAddress',
  'An address may not use the BookMe brand': 'field.error.noBrandInAddress',
  'Phone numbers are not allowed in an address': 'field.error.noPhoneInAddress',
  'must identify a supported Moldova city': 'field.error.cityCodeUnlisted',
  'Unsupported Moldova city': 'field.error.cityCodeUnlisted',
  'addressZipCode must belong to addressCityCode': 'field.error.postalCodeOfAnotherCity',
  'Postal code does not belong to the selected city': 'field.error.postalCodeOfAnotherCity',
  'phone must be a full Moldovan or Ukrainian number': 'field.error.phone',
};

/** Of several broken rules, the first there are words for; a field is marked without them too. */
const sentenceFor = (messages: readonly string[]): TranslationKey =>
  messages.map((message) => SENTENCES[message]).find((key) => key !== undefined) ??
  'field.error.checkValue';

/** What the refusal says of each field it names, `{}` when it names none. */
const refusedBody = (error: unknown): Record<string, string[]> =>
  (error instanceof ApiError
    ? (error.details as { body?: Record<string, string[]> } | undefined)?.body
    : undefined) ?? {};

/**
 * Marks the fields of the form that a refused save names in `details.body`, typed into or not: a
 * new city is refused at the postal code that was stored. The backend judged the fields together,
 * so the marks go as soon as any field of the form changes, not only the marked one.
 *
 * Answers whether there was a field to mark.
 */
export function markRefused(form: AbstractControl, error: unknown): boolean {
  const refused: AbstractControl[] = [];
  for (const [path, messages] of Object.entries(refusedBody(error))) {
    const field = form.get(path.split('.')[0]);
    // A disabled field runs no validator, so its mark would stay for good. It is not sent either.
    if (field?.enabled) {
      field.setErrors({ ...field.errors, [REFUSED]: sentenceFor(messages) });
      refused.push(field);
    }
  }
  if (refused.length > 0) {
    // The validators know nothing of the refusal, so running them leaves only their own errors.
    form.valueChanges
      .pipe(take(1))
      .subscribe(() =>
        refused.forEach((field) => field.updateValueAndValidity({ emitEvent: false })),
      );
  }
  return refused.length > 0;
}

/** How the backend has refused what stands in the field, in words to say under it. */
export const refusalIn = (field: AbstractControl | null): TranslationKey | null =>
  field?.getError(REFUSED) ?? null;
