import { Directive, ElementRef, forwardRef, inject, input } from '@angular/core';
import {
  type AbstractControl,
  type ControlValueAccessor,
  FormGroup,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  type ValidationErrors,
  type Validator,
} from '@angular/forms';
import { I18nService } from '../i18n/i18n.service';

/** A price, a duration, a count of days are `whole`; only a percentage has a fraction. */
export type NumberKind = 'whole' | 'decimal';

/**
 * Digits, or thousands with a space between them. A comma or a point is never read here: «1.000» is
 * a thousand to one person and one to another. Nor is a space in any other place: «150 50» may well
 * be a price with its bani. A tab is no space: it stands between two cells of a spreadsheet.
 */
const WHOLE = /^(?:\d+|\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+)$/;
/** One comma or one point, and either is the decimal sign. */
const DECIMAL = /^\d+(?:[.,]\d+)?$/;

/** The number that was typed, or `null` for a text that is not one, or one too large to be exact. */
export function readNumber(text: string, kind: NumberKind): number | null {
  const typed = text.trim();
  if (!(kind === 'whole' ? WHOLE : DECIMAL).test(typed)) {
    return null;
  }
  const value = Number(typed.replace(/\s/g, '').replace(',', '.'));
  return value <= Number.MAX_SAFE_INTEGER ? value : null;
}

/** A stored number as its field opens on it: the decimal sign of `locale`, no thousands set apart. */
export const writeNumber = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 }).format(value);

/**
 * A limit as the text under a `whole` field names it, its thousands set apart by a space in every
 * language: typed just so, it is read. The point Romanian writes there would be refused.
 */
export const writeLimit = (limit: number): string =>
  String(limit).replace(/\B(?=(?:\d{3})+$)/g, '\u00a0');

/** Whether a field of the form holds a text that is no number: its value is `null`, as if empty. */
export const holdsNoNumber = (form: AbstractControl): boolean =>
  form instanceof FormGroup &&
  Object.values<AbstractControl>(form.controls).some((field) => field.hasError('number'));

/**
 * A number typed into a form, meaning the same in every browser.
 *
 * It is a text input on purpose. A browser's own number input drops what is not part of a number in
 * the language of the browser, before the page can see it: in English «7,5» arrives as 75 and
 * «150,50» as 15050. In every language it hands over «1.000» as 1.
 *
 * Here the text stays as typed. While it is not a number of this `kind`, the control holds `null`
 * and is invalid with `number`; an empty field holds `null` as well and is left to
 * `Validators.required`. The limits are the form's: the `min` and `max` attributes do nothing here.
 */
@Directive({
  selector: 'input[appNumberField]',
  host: {
    '[attr.inputmode]': "kind() === 'whole' ? 'numeric' : 'decimal'",
    '(input)': 'onInput()',
    '(blur)': 'touched()',
  },
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => NumberField), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => NumberField), multi: true },
  ],
})
export class NumberField implements ControlValueAccessor, Validator {
  readonly kind = input.required<NumberKind>({ alias: 'appNumberField' });

  private readonly i18n = inject(I18nService);
  private readonly input = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;

  private changed: (value: number | null) => void = () => undefined;
  protected touched: () => void = () => undefined;

  writeValue(value: number | null): void {
    this.input.value = value === null ? '' : writeNumber(value, this.i18n.locale());
  }

  registerOnChange(changed: (value: number | null) => void): void {
    this.changed = changed;
  }

  registerOnTouched(touched: () => void): void {
    this.touched = touched;
  }

  setDisabledState(disabled: boolean): void {
    this.input.disabled = disabled;
  }

  /** By the text and not by the value: to the control an empty field and «abc» are both `null`. */
  validate(): ValidationErrors | null {
    const text = this.input.value;
    return text.trim() !== '' && readNumber(text, this.kind()) === null ? { number: true } : null;
  }

  protected onInput(): void {
    this.changed(readNumber(this.input.value, this.kind()));
  }
}
