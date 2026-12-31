import { DOCUMENT } from '@angular/common';
import { afterNextRender, ElementRef, inject, Injector } from '@angular/core';
import { focusIsFree, moveFocus } from '../edit-focus';
import { KeptFocus } from '../kept-focus';

/**
 * For a list in which a Запис is about to go to another place, or may, as in one read again. The
 * browser takes the focus from whatever is moved in the page, a field of a dialog open there
 * included: it gets it back once the list is drawn. A button disabled by then, as an hour of
 * «Перенести» while the hours are read again, gets it once it is enabled. With `pageFollows` the page
 * goes after the details of the open Запис, no farther than it takes to have them on the screen
 * together with their row.
 *
 * Made where the list provides its `AppointmentInteraction`, and called before the list is drawn.
 */
export function followedMove(): (move: { pageFollows: boolean }) => void {
  const document = inject(DOCUMENT);
  const injector = inject(Injector);
  const keptFocus = inject(KeptFocus);
  const list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  return ({ pageFollows }) => {
    const held = focusIsFree(document) ? null : (document.activeElement as HTMLElement);
    afterNextRender(
      () => {
        if (held?.isConnected && focusIsFree(document)) {
          moveFocus(held, { preventScroll: true });
          if (held instanceof HTMLButtonElement) {
            // Its dialog holds the focus till then: left free, it would go to the «×», which the
            // browser focuses by itself whenever the dialog is put into the page (`autofocus`).
            keptFocus.waitFor(held, held.closest<HTMLElement>('[role="dialog"]'));
          }
        }
        if (pageFollows) {
          list.querySelector('.appointment-details-panel')?.scrollIntoView({ block: 'nearest' });
        }
      },
      { injector },
    );
  };
}
