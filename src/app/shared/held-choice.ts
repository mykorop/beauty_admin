import { Directive, input, type Signal } from '@angular/core';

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

/**
 * For the `(click)` of a checkbox that is changed through a dialog: a press while it asks is ignored.
 * Until the dialog has taken the focus, a quick second Space still lands on the checkbox and would
 * ask for the opposite. The click is prevented, because a change merely not taken would leave the
 * checkbox out of step with what the dialog asks.
 *
 * `asking` is read at the press: `[appHeldChoice]` knows of the dialog only from the next redraw on.
 */
export const ignoredWhile =
  (asking: Signal<boolean>) =>
  (click: Event): void => {
    // Not `asking() && …`: Angular prevents a click whose listener returns `false`.
    if (asking()) {
      click.preventDefault();
    }
  };
