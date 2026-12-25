import { computed, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type AbstractControl, FormArray, FormGroup } from '@angular/forms';

/**
 * A field is marked, has its text under it and holds «Зберегти» back by this one rule: it was typed
 * into, and what stands there breaks a rule of the field. A stored value nobody touched does none
 * of the three, whatever it is: an edit sends only what changed, and the backend checks only that.
 *
 * Of a form: whether any of its fields is marked. Its own `invalid` and `dirty` do not say it, they
 * may come from two different fields.
 */
export function isMarked(control: AbstractControl): boolean {
  return control instanceof FormGroup || control instanceof FormArray
    ? Object.values<AbstractControl>(control.controls).some(isMarked)
    : control.invalid && control.dirty;
}

/** `isMarked`, followed as the field or the form is typed into. */
export function markedIn(control: AbstractControl): Signal<boolean> {
  const typed = toSignal(control.valueChanges);
  return computed(() => {
    typed();
    return isMarked(control);
  });
}

/**
 * Typing into one of `fields` checks them all: for fields the backend judges together, the stored
 * ones with the one that is sent.
 */
export function typedTogether(fields: readonly AbstractControl[]): void {
  for (const field of fields) {
    // By the field that has changed and not by the others: a form is reset one field at a time.
    field.valueChanges.subscribe(() => {
      if (field.dirty) {
        fields.forEach((other) => other.markAsDirty());
      }
    });
  }
}

/** Every marked field says so to a screen reader, which is also how the first one is found. */
export function focusFirstMarked(form: HTMLElement): void {
  form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
