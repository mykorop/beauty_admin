import { effect, inject, Injectable, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { I18nService } from './i18n.service';

const PANEL_NAME = 'BookMe Admin';

/**
 * Names the page in the title of the browser tab, in the panel's language, also after a switch. The
 * `title` of a route is a dictionary key; the nearest one above the address counts, so a card has
 * the title of its section whichever of its tabs is open.
 *
 * Text the dictionaries do not hold is not shown: the browser keeps titles in its history, where the
 * name of a Салон, a Майстер or a Клієнт must not end up.
 */
@Injectable()
export class PageTitleStrategy extends TitleStrategy {
  private readonly key = signal('');

  constructor() {
    super();
    const i18n = inject(I18nService);
    const title = inject(Title);

    effect(() => {
      const page = i18n.optional(this.key());
      title.setTitle(page ? `${page} · ${PANEL_NAME}` : PANEL_NAME);
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.key.set(this.buildTitle(snapshot) ?? '');
  }
}
