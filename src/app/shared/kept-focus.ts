import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';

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
  /** Was disabled while it had the focus, and is to get it back. */
  private waiting: HTMLElement | null = null;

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

  private onDisabledChange(): void {
    const { activeElement, body } = this.document;
    if (activeElement instanceof HTMLElement && activeElement.matches(':disabled')) {
      this.waiting = activeElement;
    } else if (this.waiting && !this.waiting.matches(':disabled')) {
      const enabled = this.waiting;
      this.waiting = null;
      if (activeElement === body) {
        enabled.focus({ preventScroll: true });
      }
    }
  }
}
