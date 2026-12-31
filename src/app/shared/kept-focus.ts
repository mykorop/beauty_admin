import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { focusIsFree } from './edit-focus';

/**
 * Gives the focus back to the element that lost it by being disabled, once it is enabled again.
 *
 * A button is disabled while its request runs. The browser then takes the focus from it and leaves
 * it with nothing, so after the answer the keyboard would start from the top of the page. Here the
 * button gets it back, if it is still on the page, nothing else has taken the focus and the pointer
 * was not pressed meanwhile. The page does not scroll to it.
 *
 * It watches the whole document from the start of the app (`app.config.ts`): a button needs nothing
 * for it, and a screen that moves the focus itself is left alone.
 */
@Injectable({ providedIn: 'root' })
export class KeptFocus {
  private readonly document = inject(DOCUMENT);
  /** Is to get the focus once it is enabled: it was disabled while it had it, or see `waitFor`. */
  private waiting: HTMLElement | null = null;
  /** Has the focus while `waiting` waits, if `waitFor` was given such a place. */
  private place: HTMLElement | null = null;

  constructor() {
    const forget = () => (this.waiting = null);
    // While capturing: a handler of the page may stop the event on its way up.
    this.document.addEventListener('focusin', forget, true);
    this.document.addEventListener('pointerdown', forget, true);
    // Told at the end of the task that changed the attribute: the browser has not taken the focus
    // from a disabled element yet, and what the screen focuses in the same render has it already.
    const observer = new MutationObserver(() => this.onDisabledChange());
    observer.observe(this.document, { subtree: true, attributeFilter: ['disabled'] });

    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('focusin', forget, true);
      this.document.removeEventListener('pointerdown', forget, true);
      observer.disconnect();
    });
  }

  /**
   * Has `button` get the focus once it is enabled, as if it had lost it: for a control that leaves
   * the page while the request it has sent keeps the button disabled, or for a button that was moved
   * in the page and disabled at once. Until then `place` has the focus, if given: a dialog left
   * without it would lose the keyboard.
   */
  waitFor(button: HTMLButtonElement, place: HTMLElement | null = null): void {
    if (button.isConnected && button.disabled && focusIsFree(this.document)) {
      place?.focus({ preventScroll: true });
      this.waiting = button;
      this.place = place;
    }
  }

  private onDisabledChange(): void {
    const { activeElement } = this.document;
    if (activeElement instanceof HTMLElement && activeElement.matches(':disabled')) {
      this.waiting = activeElement;
    } else if (this.waiting && !this.waiting.matches(':disabled')) {
      const enabled = this.waiting;
      this.waiting = null;
      if (focusIsFree(this.document) || activeElement === this.place) {
        enabled.focus({ preventScroll: true });
      }
    }
  }
}
