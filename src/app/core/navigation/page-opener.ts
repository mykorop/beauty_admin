import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Router, type UrlTree } from '@angular/router';
import { UnsavedChanges } from './unsaved-changes';

/**
 * Opens a page in place of one that must not stay: the sign-in form once the code is accepted, the
 * panel once its session has ended.
 *
 * The router keeps the old page when a file of the new one does not come, and in some browsers it
 * fails again at every try until a reload. So then the panel itself is loaded anew at the same
 * address. If the file is gone from the server, that brings the new release; without a connection
 * the browser says so on a page of its own, whose reload goes on to the address.
 */
@Injectable({ providedIn: 'root' })
export class PageOpener {
  private readonly router = inject(Router);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly document = inject(DOCUMENT);
  /** This page is being loaded anew. */
  private reopening = false;

  /**
   * Opens `url` in place of this page, in the history too. Settles as the router does, but never
   * fails: once the full load has begun the promise stays open, so whoever waits for it stays busy
   * until this page is gone.
   */
  async open(url: string): Promise<void> {
    // The failure is told and reported already: `tellPageNotLoaded`.
    await this.router.navigateByUrl(url, { replaceUrl: true }).catch(() => this.load(url));
  }

  /**
   * The same for the end of a session: people's data goes off the screen before the load begins, and
   * nothing is asked about what is typed on it.
   */
  async leaveFor(url: string | UrlTree): Promise<void> {
    // A request of the old page can still find that there is no session. In some browsers the load
    // would then bring the address it leads to, with a reason nobody is to be told here.
    if (this.reopening) {
      return new Promise<never>(() => undefined);
    }
    this.unsaved.forget();
    await this.router.navigateByUrl(url).catch(() => {
      this.document.body.hidden = true;
      return this.load(url);
    });
  }

  /**
   * Loads this page anew because the session it was opened with has gone, with people's data off the
   * screen first. Nothing is asked about what is typed on it.
   */
  openAnew(): void {
    this.reopening = true;
    this.unsaved.forget();
    this.document.body.hidden = true;
    this.document.location.reload();
  }

  private load(url: string | UrlTree): Promise<never> {
    const { location, defaultView } = this.document;
    // As the router writes it: a path of the panel, whatever `url` looks like.
    const address = this.router.serializeUrl(
      typeof url === 'string' ? this.router.parseUrl(url) : url,
    );
    // Older entries of the history are of this page too. A browser that keeps it in its memory would
    // show it as it was when Back leads to one of them.
    defaultView?.addEventListener('pageshow', ({ persisted }) => {
      if (persisted) {
        location.reload();
      }
    });
    // Not `assign`: that would leave the entry this page is at, and Back leads there first.
    location.replace(address);
    return new Promise<never>(() => undefined);
  }
}
