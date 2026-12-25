import { type AbstractControl, FormControl, type ValidatorFn, Validators } from '@angular/forms';
import { REASON_MAX_LENGTH } from './field-limits';

/**
 * What the backend takes in a field, checked before it is asked. Only what is short to say under the
 * field is checked: what a name, a description or an address may contain, and which cities there
 * are, the backend says itself.
 */

/** A text is judged as it is sent, without its outer spaces: nothing but spaces is an empty field. */
const sent = (control: AbstractControl<unknown>): string => String(control.value ?? '').trim();

export const requiredText =
  (max: number): ValidatorFn =>
  (control) =>
    sent(control).length > 0 && sent(control).length <= max ? null : { text: true };

export const optionalText =
  (max: number): ValidatorFn =>
  (control) =>
    sent(control).length <= max ? null : { text: true };

export const numberWithin = ({ min, max }: { min: number; max: number }): ValidatorFn[] => [
  Validators.required,
  Validators.min(min),
  Validators.max(max),
];

const written =
  (pattern: RegExp): ValidatorFn =>
  (control) =>
    pattern.test(sent(control)) ? null : { pattern: true };

export const cityCode = written(/^\d{7}$/);
export const postalCode = written(/^MD-\d{4}$/);
export const brandColor = written(/^(#[0-9a-fA-F]{6})?$/);

/**
 * A new contact phone of a Салон or a Незалежний майстер: a full Moldovan or Ukrainian number, a
 * landline too. The country's code may stand without its «+», a Moldovan number without the code;
 * none opens with a zero. The backend strips the signs between the digits before matching, so the
 * form lets the administrator type them.
 */
export const phoneNumber: ValidatorFn = (control) =>
  /^(\+?373\d{8}|[1-9]\d{7}|\+?380\d{9})$/.test(sent(control).replace(/[\s\-().]/g, ''))
    ? null
    : { phone: true };

/** The field of a reason. Whether an empty one will do is for the form or the dialog to say. */
export const reasonControl = (max = REASON_MAX_LENGTH): FormControl<string> =>
  new FormControl('', { nonNullable: true, validators: [optionalText(max)] });
