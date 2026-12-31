import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  EnvironmentInjector,
  inject,
  input,
  type OnInit,
  untracked,
} from '@angular/core';
import type { Feed } from './feed';

/**
 * The button that reads a feed further, «Показати давніші». The rows it brings stand above it, so
 * the keyboard would go on from below them, or from the top of the page once the last page takes
 * the button away. With the focus on the button when they come, the first of them gets it, and the
 * page does not scroll.
 *
 * A page without rows leaves the focus on the button. If the button goes all the same, the last row
 * gets it: the end of the list, where the button was.
 */
@Directive({ selector: 'button[appFocusAddedRow]' })
export class FocusAddedRow implements OnInit {
  /** The element that holds the rows as its children, whatever else stands among them. */
  readonly list = input.required<HTMLElement>({ alias: 'appFocusAddedRow' });
  /** The feed the button reads further. */
  readonly feed = input.required<Feed<unknown>>();

  private readonly button = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(EnvironmentInjector);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    // Of the environment, not of the button. Its effect runs before the page is drawn, while the
    // button still has the focus, and its `afterNextRender` runs even if the button has gone then.
    const { injector } = this;
    const rowsChange = effect(
      () => {
        this.feed().items();
        untracked(() => {
          if (this.document.activeElement === this.button) {
            const list = this.list();
            const before = new Set(list.children);
            afterNextRender(() => this.focusFirstAdded(list, before), { injector });
          }
        });
      },
      { injector },
    );
    this.destroyRef.onDestroy(() => rowsChange.destroy());
  }

  private focusFirstAdded(list: HTMLElement, before: ReadonlySet<Element>): void {
    const rows = Array.from(list.children) as HTMLElement[];
    const row =
      rows.find((shown) => !before.has(shown)) ?? (this.button.isConnected ? null : rows.at(-1));
    if (row) {
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
    }
  }
}
