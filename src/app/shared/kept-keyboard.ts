import type { DialogPassThrough } from 'primeng/dialog';
import { DomHandler } from 'primeng/dom';

/** Leaves out PrimeNG's own stops at both ends of a dialog, which only send the focus on. */
const SKIP_TRAP_ENDS = ':not(.p-hidden-focusable)';

/**
 * Tab on the panel itself, after a click on its text: the first control, with Shift the last. They
 * are looked up at the press: which ones are there and enabled changes while the dialog is open.
 */
export function tabFromPanel(event: KeyboardEvent): void {
  const panel = event.currentTarget as HTMLElement;
  if (event.key !== 'Tab' || event.target !== panel) {
    return;
  }
  event.preventDefault();
  const controls: HTMLElement[] = DomHandler.getFocusableElements(panel, SKIP_TRAP_ENDS);
  controls.at(event.shiftKey ? -1 : 0)?.focus();
}

/**
 * The `[pt]` of every `p-dialog`: keeps the keyboard in the open dialog wherever in it one clicks.
 *
 * A click on plain text gives the focus to the nearest element around it that can take it. PrimeNG's
 * panel cannot, so that would be the `main` of the page behind: Escape would not reach the dialog,
 * and Tab would walk the page, since PrimeNG's trap only stops a Tab that leaves the dialog from
 * inside. So the panel takes the focus itself, and Tab goes on from it into the dialog.
 */
export const KEPT_KEYBOARD: DialogPassThrough = {
  root: { tabindex: -1, onkeydown: tabFromPanel },
};
