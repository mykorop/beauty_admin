import { DOCUMENT } from '@angular/common';
import { ApplicationRef, DestroyRef, inject } from '@angular/core';

/**
 * Renders at the press of Escape, not up to a frame later.
 *
 * PrimeNG closes a list at once, but the overlay the list stands in hears of it in the next render. If
 * the opening of the list ends before that, the overlay still takes the list for open and opens it
 * again, and the Escape is lost (`Overlay.onOverlayContentAnimationDone`, 20.4).
 *
 * It listens to the whole document from the start of the app (`app.config.ts`).
 */
export function renderOnEscape(): void {
  const document = inject(DOCUMENT);
  const app = inject(ApplicationRef);

  const onKeydown = ({ key, target }: KeyboardEvent) => {
    if (key === 'Escape') {
      // On the element that has the focus, after PrimeNG's listener there: that one stops the event.
      target?.addEventListener('keydown', () => app.tick(), { once: true });
    }
  };
  document.addEventListener('keydown', onKeydown, true);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('keydown', onKeydown, true));
}
