import { DOCUMENT } from '@angular/common';
import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  type Navigation,
  NavigationEnd,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';

/** What a navigation asks of the scroll, as its `info`. One that asks nothing leaves it alone. */
export const SCROLL_TO = {
  /**
   * Where the address was left, for a way back that is a link: «До списку …» of a card. The top, if
   * the way here did not start there.
   */
  placeLeft: 'scrollTo:placeLeft',
  /** The top: a section of the menu, another page of a list, the Записи of a day in the calendar. */
  top: 'scrollTo:top',
} as const;

/**
 * Keeps the place of every page of the shell, so that Back, Forward and «До списку …» show the rows
 * that were on the screen when it was left.
 *
 * It stands on the element that holds the page, inside the one that scrolls: that one keeps its
 * size, this one grows with the rows. They arrive later than the page, so the page is held at its
 * place through every change of its height, until the person scrolls, clicks or types, or goes on.
 * With fewer rows than there were, it is held at its end.
 *
 * A place belongs to an address, not to an entry of the history: «До списку …» makes an entry of
 * its own, with the address the list was left at (`ListAddress`). The places go with the shell at a
 * sign-out, together with the searches in their addresses.
 */
@Directive({ selector: '[appKeptScroll]' })
export class KeptScroll {
  private readonly page = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);

  /** How far down each address was left. */
  private readonly places = new Map<string, number>();
  /**
   * The addresses left since the section was entered. A link returns to the place of these alone, as
   * `ListAddress` has it: a card opened from another section leads to its list from the top.
   */
  private readonly leftInSection = new Set<string>();
  /** The address on the screen: the router has the next one before the page changes. */
  private shown: string | null = null;
  /** The navigation that opens the page on its way. */
  private opening: Navigation | null = null;

  /** The place the page is held at. */
  private held: number | null = null;
  /** How far down, and how high, the page was when it was last put there. */
  private lastPut: { top: number; height: number } | null = null;
  private readonly resized = new ResizeObserver(() => this.putInPlace());

  constructor() {
    // The browser would move the window as well, where the window is what scrolls.
    history.scrollRestoration = 'manual';

    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.leave();
      } else if (event instanceof NavigationEnd) {
        this.arrive();
      } else if (
        event instanceof NavigationSkipped &&
        this.router.currentNavigation()?.extras.info === SCROLL_TO.top
      ) {
        // The section pressed in the menu is the one on the screen, at this very address.
        this.scroller().scrollTop = 0;
      }
    });

    const listening = new AbortController();
    // While capturing: a handler of the page may stop the event on its way up.
    const options = { capture: true, passive: true, signal: listening.signal };
    this.document.addEventListener('pointerdown', () => this.letGo(), options);
    this.document.addEventListener('keydown', () => this.letGo(), options);
    this.document.addEventListener('wheel', (event) => this.onWheel(event), options);
    this.document.addEventListener('scroll', () => this.onScroll(), options);

    inject(DestroyRef).onDestroy(() => {
      listening.abort();
      this.letGo();
    });
  }

  private leave(): void {
    // «Записи» of a card writes the period it shows into its address as it opens. The page left has
    // gone by then and was measured before, and what was asked of the one that opens still stands.
    if (this.shown !== null && this.shown !== this.router.url) {
      return;
    }
    this.opening = this.router.currentNavigation();
    if (this.shown !== null) {
      // A page still held may not have all its rows yet: its place stays the one it is held at.
      if (this.held === null) {
        this.places.set(this.shown, this.scroller().scrollTop);
      }
      this.leftInSection.add(this.shown);
    }
  }

  private arrive(): void {
    this.letGo();
    const address = this.router.url;
    if (this.shown === null || sectionOf(this.shown) !== sectionOf(address)) {
      this.leftInSection.clear();
    }
    this.shown = address;

    const asked = this.opening?.extras.info;
    if (
      this.opening?.trigger === 'popstate' ||
      (asked === SCROLL_TO.placeLeft && this.leftInSection.has(address))
    ) {
      this.hold(this.places.get(address));
    } else if (asked === SCROLL_TO.placeLeft || asked === SCROLL_TO.top) {
      this.scroller().scrollTop = 0;
    }
  }

  private hold(place: number | undefined): void {
    if (place !== undefined) {
      this.held = place;
      // It is told the present height first, then every other one.
      this.resized.observe(this.page);
    }
  }

  private letGo(): void {
    this.held = null;
    this.lastPut = null;
    this.resized.disconnect();
  }

  private putInPlace(): void {
    if (this.held !== null) {
      const scroller = this.scroller();
      scroller.scrollTop = this.held;
      this.lastPut = { top: scroller.scrollTop, height: this.page.offsetHeight };
    }
  }

  /** A swipe sideways scrolls a table, or is itself the way back. */
  private onWheel({ deltaX, deltaY }: WheelEvent): void {
    if (Math.abs(deltaY) > Math.abs(deltaX)) {
      this.letGo();
    }
  }

  /**
   * A page moved by something else than the events above — the scrollbar of the window, the search
   * of the browser, a screen reader — is let go as well. A change of its height moves it too, but
   * then it is about to be put in place again.
   */
  private onScroll(): void {
    if (
      this.lastPut !== null &&
      this.lastPut.height === this.page.offsetHeight &&
      Math.abs(this.lastPut.top - this.scroller().scrollTop) > 1
    ) {
      this.letGo();
    }
  }

  /** The workspace of the shell or, where the menu stands above it, the window (styles.css). */
  private scroller(): Element {
    const workspace = this.page.parentElement!;
    return getComputedStyle(workspace).overflowY === 'visible'
      ? this.document.documentElement
      : workspace;
  }
}

/** The first segment of an address: `clients` of `/clients/c1/profile`. */
const sectionOf = (address: string): string => address.split(/[/?]/)[1];
