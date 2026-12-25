import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';

/** Marks an element that takes the focus of what an action has removed from it. */
const REGION = '[data-focus-region]';

/**
 * Where the focus goes when a dialog closes: back to what opened it. A successful action may take
 * that button away with it; then the nearest region round the button gets the focus, or the page
 * (`main`) where there is none, or none any more: another list or card may stand there by then. The
 * page does not scroll for either of them.
 *
 * The region stays when the button goes, and carries `data-focus-region` and `tabindex="-1"`. The next
 * Tab goes on from its place on the page. Made in an injection context.
 */
export function returnedFocus(): {
  /** The dialog opens: called while the focus is still on what opens it. */
  remember(): void;
  /** The dialog has closed. Once for each opening: a second call finds nothing to give back. */
  giveBack(): void;
} {
  const document = inject(DOCUMENT);
  let opener: HTMLElement | null = null;
  /** The nearest first. Found at the opening: a button that has gone stands in none. */
  let regions: (HTMLElement | null)[] = [];

  return {
    remember: () => {
      const { activeElement } = document;
      opener = activeElement instanceof HTMLElement ? activeElement : null;
      regions = opener ? [opener.closest<HTMLElement>(REGION), opener.closest('main')] : [];
    },
    giveBack: () => {
      const target = [opener, ...regions].find((element) => element?.isConnected);
      target?.focus({ preventScroll: regions.includes(target) });
      opener = null;
      regions = [];
    },
  };
}
