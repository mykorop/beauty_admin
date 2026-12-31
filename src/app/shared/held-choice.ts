import { Directive, input } from '@angular/core';

/**
 * Keeps a checkbox or a radio, a native one or PrimeNG's, as it is while the form is being saved.
 * It is what `readonly` does for a text field, and does not for these. They are not disabled for it:
 * that would take the focus from the one that has it.
 */
@Directive({
  selector: '[appHeldChoice]',
  host: { '(click)': 'onClick($event)' },
})
export class HeldChoice {
  readonly held = input.required<boolean>({ alias: 'appHeldChoice' });

  /** Every way of choosing ends in a click: the pointer, a key, the label. */
  protected onClick(event: Event): void {
    if (this.held()) {
      event.preventDefault();
    }
  }
}
