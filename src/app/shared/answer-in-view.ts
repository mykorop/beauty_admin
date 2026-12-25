import { afterNextRender, Directive, ElementRef, inject } from '@angular/core';

/**
 * Stands on what an edit form answers a press of its button with: a question, a refusal, the news
 * that somebody else has saved first. The answer stands above the buttons and pushes them down, and
 * they are often at the edge of the window already. So as it appears the page moves, no farther than
 * it takes to have the whole of it on the screen, or its beginning if it is higher than the window.
 * What is on the screen already moves nothing, and neither does a change of its text.
 *
 * The focus is left alone. If it is by then on something outside the form, as a dialog or another
 * form, the person is busy there, and the page stays.
 */
@Directive({
  selector: '[appAnswerInView]',
  // Not flush with the edge of the window.
  host: { class: 'scroll-my-2' },
})
export class AnswerInView {
  constructor() {
    // The element itself: what a `p-message` draws in it slides in from above, and is higher now.
    const answer = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender({
      // The last phase: what moves the focus in this render, and the page with it, has done so.
      read: () => {
        if (!isBusyElsewhere(answer.closest('form') ?? answer)) {
          answer.scrollIntoView({ block: 'nearest' });
        }
      },
    });
  }
}

/** The focus is neither in `form` nor on what is around it, as `main` or, with no focus, the body. */
function isBusyElsewhere(form: HTMLElement): boolean {
  const { activeElement } = form.ownerDocument;
  return activeElement !== null && !form.contains(activeElement) && !activeElement.contains(form);
}
