import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Popover } from 'primeng/popover';

/** One name behind a count, and where it leads. */
export type NameListItem = {
  id: string;
  label: string;
  /** What sets this one apart, muted after the name and read with it: «недоступна для запису». */
  note?: string;
  link: readonly unknown[];
};

/** Long enough to cross the gap between the count and its list without the list closing. */
const LEAVE_DELAY_MS = 250;

/** The list opened last, until it closes, whichever count it belongs to: the next one closes it. */
let openList: NameList | undefined;

/**
 * A count that names what it counts: hovering it lists the names, each a link to its own card, with
 * its note, if it has one, inside the link. A press opens the same list and moves focus into it, so
 * the keyboard reaches the links too. It closes by Escape, by Tab past either end, by a click
 * elsewhere, when the pointer leaves, when the page scrolls or the window changes size, and when
 * another list opens. A list that closes with the focus in it gives it back to its count. Nothing to
 * name, and the count is plain text.
 *
 * The list is a `p-popover` appended to the page, not to the cell: the tables scroll sideways, and
 * anything positioned inside them is cut off at the last row. It closes without PrimeNG's fade, so
 * it is never seen beside the next one and does not hold the focus while it goes.
 */
@Component({
  selector: 'app-name-list',
  imports: [Popover, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length > 0) {
      <button
        #trigger
        type="button"
        class="cursor-pointer underline decoration-dotted underline-offset-4"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="label() + ': ' + count()"
        [attr.data-testid]="testId() + '-trigger'"
        (mouseenter)="hover($event)"
        (mouseleave)="leave()"
        (click)="press($event)"
      >
        {{ count() }}
      </button>
      <p-popover
        styleClass="name-list-popover"
        hideTransitionOptions="0s"
        [ariaLabel]="label()"
        [focusOnShow]="false"
        (onShow)="shown()"
        (onHide)="hidden()"
      >
        <ul
          #list
          class="max-h-72 min-w-48 overflow-y-auto px-3 py-2"
          [attr.data-testid]="testId() + '-list'"
          (mouseenter)="stay()"
          (mouseleave)="leave()"
          (keydown)="tab($event)"
        >
          @for (item of items(); track item.id) {
            <li class="py-1">
              <a class="hover:underline" [routerLink]="item.link" (click)="close()">
                {{ item.label }}
                @if (item.note) {
                  <span class="text-muted">· {{ item.note }}</span>
                }
              </a>
            </li>
          }
        </ul>
      </p-popover>
    } @else {
      {{ count() }}
    }
  `,
})
export class NameList {
  readonly count = input.required<number>();
  readonly items = input.required<readonly NameListItem[]>();
  /** What the names are, for a screen reader: «Майстри з Копією». */
  readonly label = input.required<string>();
  readonly testId = input.required<string>();

  protected readonly open = signal(false);
  private readonly popover = viewChild(Popover);
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly document = inject(DOCUMENT);
  private leaving: ReturnType<typeof setTimeout> | undefined;
  /** Opened by a press rather than a hover: the list takes focus once it is on screen. */
  private focusWhenShown = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stay();
      this.forgetOpenList();
    });
  }

  /** Hovering shows the list but leaves focus where it is. */
  protected hover(event: MouseEvent): void {
    this.stay();
    if (!this.open()) {
      this.focusWhenShown = false;
      this.show(event);
    }
  }

  /** A press keeps a hovered list open rather than toggling it shut, and takes focus into it. */
  protected press(event: MouseEvent): void {
    this.stay();
    if (this.open()) {
      this.focusFirst();
    } else {
      this.focusWhenShown = true;
      this.show(event);
    }
  }

  protected shown(): void {
    this.open.set(true);
    // The same `<ul>` is shown each time, and leaving it by Tab made it inert.
    this.setReachable(true);
    if (this.focusWhenShown) {
      this.focusFirst();
    }
  }

  /** Whatever closed it. A focus that is elsewhere, after a hover or a click, stays there. */
  protected hidden(): void {
    this.open.set(false);
    this.forgetOpenList();
    if (this.list()?.nativeElement.contains(this.document.activeElement)) {
      this.focusTrigger();
    }
  }

  /**
   * The list stands at the end of the page, so Tab from its last name would lead out of the page and
   * Shift+Tab from its first to whatever ends the page. Both go on from the count instead: forwards
   * the browser moves on from there itself, backwards the count is where to stop. Between the names
   * the focus is moved here too: Safari's Tab passes links over, and would leave from any name.
   */
  protected tab(event: KeyboardEvent): void {
    // Not `keydown.tab`, which is Tab alone: Shift+Tab comes here too, and Safari's Option+Tab.
    if (event.key !== 'Tab') return;
    const links = Array.from(this.list()?.nativeElement.querySelectorAll('a') ?? []);
    const from = links.findIndex((link) => link === event.target);
    const next = links[from + (event.shiftKey ? -1 : 1)];
    if (next || event.shiftKey) event.preventDefault();
    if (next) {
      next.focus();
      return;
    }
    this.focusTrigger();
    // The list is still on the page when the browser moves on, and after the last count of the page
    // its first name would be the next stop.
    this.setReachable(false);
    this.close();
  }

  protected leave(): void {
    this.stay();
    this.leaving = setTimeout(() => this.close(), LEAVE_DELAY_MS);
  }

  protected stay(): void {
    clearTimeout(this.leaving);
    this.leaving = undefined;
  }

  protected close(): void {
    this.stay();
    this.popover()?.hide();
  }

  private show(event: MouseEvent): void {
    if (openList !== this) openList?.close();
    openList = this;
    this.popover()?.show(event);
  }

  private forgetOpenList(): void {
    if (openList === this) openList = undefined;
  }

  private focusFirst(): void {
    this.list()?.nativeElement.querySelector('a')?.focus();
  }

  /** Without scrolling: a list closed by a scroll would take the page back. */
  private focusTrigger(): void {
    this.trigger()?.nativeElement.focus({ preventScroll: true });
  }

  private setReachable(reachable: boolean): void {
    const list = this.list()?.nativeElement;
    if (list) list.inert = !reachable;
  }
}
