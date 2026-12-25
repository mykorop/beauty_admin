import { DOCUMENT } from '@angular/common';
import { afterNextRender, ElementRef, inject, Injector } from '@angular/core';
import { focusIsFree, moveFocus } from '../edit-focus';

/**
 * For a Запис that is about to go to another place of its list. The browser takes the focus from
 * whatever is moved in the page, a field of a dialog open there included: it gets it back once the
 * list is drawn. If the Запис is open, the page goes after its details, no farther than it takes to
 * have them on the screen together with their row.
 *
 * Made where the list provides its `AppointmentInteraction`, and called before the list is drawn.
 */
export function followedMove(): (move: { isOpen: boolean }) => void {
  const document = inject(DOCUMENT);
  const injector = inject(Injector);
  const list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  return ({ isOpen }) => {
    const held = focusIsFree(document) ? null : (document.activeElement as HTMLElement);
    afterNextRender(
      () => {
        if (held?.isConnected && focusIsFree(document)) {
          moveFocus(held, { preventScroll: true });
        }
        if (isOpen) {
          list.querySelector('.appointment-details-panel')?.scrollIntoView({ block: 'nearest' });
        }
      },
      { injector },
    );
  };
}
