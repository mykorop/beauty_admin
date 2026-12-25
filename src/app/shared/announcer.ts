import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { I18nService } from '../i18n/i18n.service';
import type { TranslationKey } from '../i18n/translations';

/**
 * How long the region stays empty before a text. A screen reader that sees the same text put back
 * at once takes it for no change.
 */
const EMPTY_MS = 100;

/**
 * Tells a screen reader, and nobody else, what has changed on the screen without the focus moving.
 *
 * `App` keeps one hidden `role="status"` on every page: a region that comes together with its text
 * is not announced by many screen readers. Of the texts that come at once, the last one of each
 * speaker is said, and a text that several of them say is said once.
 */
@Injectable({ providedIn: 'root' })
export class Announcer {
  private readonly text = signal('');
  /** What the region holds. */
  readonly said = this.text.asReadonly();
  /** What is still to be said, by its speaker. */
  private readonly waiting = new Map<object, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `speaker` is whatever stands for the part of the screen the text is about. */
  say(text: string, speaker: object): void {
    this.waiting.set(speaker, text);
    clearTimeout(this.timer);
    this.text.set('');
    this.timer = setTimeout(() => {
      this.text.set([...new Set(this.waiting.values())].join(' '));
      this.waiting.clear();
    }, EMPTY_MS);
  }
}

/**
 * Says how each load of a screen ends. `outcome` is what to say, `null` while the answer is on its
 * way: `announce.loaded` once there is something to show, or else the text of the failure on the
 * screen — unless that one is a `role="alert"`, which is announced by itself. What changes in a
 * list after its load is not said, nor is anything when the language is switched.
 *
 * Made in the injection context of the screen, and ends with it.
 */
export function announceLoads(outcome: () => TranslationKey | null): void {
  const announcer = inject(Announcer);
  const i18n = inject(I18nService);
  // Rows change after a load too; only another outcome is news.
  const news = computed(outcome);

  effect(() => {
    const key = news();
    if (key) {
      untracked(() => announcer.say(i18n.t(key), news));
    }
  });
}
