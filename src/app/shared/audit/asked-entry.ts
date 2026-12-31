import {
  afterNextRender,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import type { AuditEntry } from '../../core/api/audit.client';
import type { Feed } from '../feed';

/** The parameter of an address that asks for one entry of the Журнал дій, by its `auditId`. */
export const ENTRY_PARAM = 'entry';

/** As the backend makes it (`randomUUID`). */
const AUDIT_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

/** How many pages are read for the entry by themselves, after the first one. */
const PAGES_MORE = 4;

/** The entry an address asks for; anything that is no `auditId` reads as "not set". */
export function parseEntryId(params: { get(name: string): string | null }): string | null {
  const id = params.get(ENTRY_PARAM);
  return id !== null && AUDIT_ID.test(id) ? id : null;
}

/**
 * Brings the entry the address asks for on the screen, in «Історія» of a card and in the Журнал дій
 * alike: `log` is read on until the entry comes, a few pages at most, and the page is scrolled to it.
 * If it does not come, the list looks as if none was asked for; should «Ще» bring it later, it is
 * shown then. It is brought once for each time an address asks for it: «Оновити» starts a new list
 * from its top, as ever.
 *
 * Answers whether an entry is the one asked for. The screen marks it with `aria-current="true"`,
 * which frames it (moderation.css) and is what the page is scrolled to. `found` is called with it
 * before it is drawn. Made in the injection context of the component that draws the list.
 */
export function askedEntry(
  log: Feed<AuditEntry>,
  found?: (entry: AuditEntry) => void,
): (entry: AuditEntry) => boolean {
  const list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const router = inject(Router);
  const injector = inject(Injector);
  const asked = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map(parseEntryId)), {
    requireSync: true,
  });
  const brought = linkedSignal({ source: asked, computation: () => false });
  const pagesLeft = linkedSignal({ source: asked, computation: () => PAGES_MORE });

  const scrollToEntry = (): void => {
    // Whoever goes Back or Forward wants the place the page was left at: the scroll is left alone.
    const navigation = router.currentNavigation() ?? router.lastSuccessfulNavigation;
    if (navigation?.trigger !== 'popstate') {
      afterNextRender(() => list.querySelector('[aria-current="true"]')?.scrollIntoView(), {
        injector,
      });
    }
  };

  // Runs for every page that lands. A refused one lands nothing, so the next is up to «Ще».
  effect(() => {
    const entries = log.items();
    const auditId = asked();
    untracked(() => {
      if (entries === null || auditId === null || brought()) {
        return;
      }
      const entry = entries.find((read) => read.auditId === auditId);
      if (entry) {
        brought.set(true);
        found?.(entry);
        scrollToEntry();
      } else if (pagesLeft() > 0) {
        pagesLeft.update((pages) => pages - 1);
        log.loadMore();
      }
    });
  });

  return ({ auditId }) => auditId === asked();
}
