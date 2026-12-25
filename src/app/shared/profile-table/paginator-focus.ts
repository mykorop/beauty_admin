import { DOCUMENT } from '@angular/common';
import { afterEveryRender, ElementRef, inject } from '@angular/core';

/**
 * Keeps the keyboard in the paginator of the page that calls this. PrimeNG (20.4) fails it twice.
 *
 * It disables «previous», «next» and «last» where they lead nowhere, but only greys out «first»: Tab
 * would stop on a button that does nothing and does not say so. Here «first» is disabled as well.
 *
 * And a button that reaches the last or the first page is disabled by its own press, which would drop
 * the focus to the top of the page. Here the number of the page just reached takes it, and the page
 * does not scroll to it.
 */
export function keepPaginatorFocus(): void {
  const page = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const document = inject(DOCUMENT);

  afterEveryRender(() => {
    const paginator = page.querySelector('.p-paginator');
    const first = paginator?.querySelector('.p-paginator-first');
    first?.toggleAttribute('disabled', first.classList.contains('p-disabled'));

    // The browser takes the focus from a disabled button only after the render.
    const focused = document.activeElement;
    if (paginator?.contains(focused) && focused?.matches(':disabled')) {
      paginator.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
    }
  });
}
