import { Directive, effect, inject, untracked } from '@angular/core';
import { Select } from 'primeng/select';

/**
 * For a `p-select` whose options may come into its open list. PrimeNG knows the option the keyboard
 * stands on by its number alone: with new options that number is another profile, which Enter would
 * then choose. Here the keyboard goes back to the chosen one, where it also begins in a list that
 * is opened.
 */
@Directive({ selector: 'p-select[appFocusOnChosen]' })
export class FocusOnChosen {
  constructor() {
    const select = inject(Select);
    // The getter reads a signal, which changes only with what the options hold.
    const options = () => select.options;
    effect(() => {
      options();
      untracked(() => {
        if (select.overlayVisible) {
          select.focusedOptionIndex.set(select.findSelectedOptionIndex());
        }
      });
    });
  }
}
