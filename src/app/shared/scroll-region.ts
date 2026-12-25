import {
  afterNextRender,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';

/**
 * A frame that cuts its content in a narrow window only, and may stand on a page many times, as
 * under every entry of «Історія». While the content is cut, the frame is a named region and a stop
 * of the keyboard, where the arrows scroll it. Otherwise there is nothing to do in it, so it is
 * neither. It holds one element, as `scroll-cue.css` has it.
 */
@Directive({
  selector: '[appScrollRegion]',
  host: {
    '[attr.role]': "cut() ? 'region' : null",
    '[attr.tabindex]': 'cut() ? 0 : null',
    '[attr.aria-label]': 'cut() ? name() : null',
  },
})
export class ScrollRegion {
  /** What the region is called. */
  readonly name = input.required<string>({ alias: 'appScrollRegion' });

  protected readonly cut = signal(false);

  constructor() {
    const frame = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      // It is told the present sizes first, then every other one.
      const observer = new ResizeObserver(() =>
        this.cut.set(frame.scrollWidth > frame.clientWidth),
      );
      observer.observe(frame);
      observer.observe(frame.firstElementChild!);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
