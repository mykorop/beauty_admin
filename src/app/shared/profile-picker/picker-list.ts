import { computed, effect, inject, type Signal, untracked } from '@angular/core';
import type { Observable } from 'rxjs';
import { I18nService } from '../../i18n/i18n.service';
import { listLevel } from '../profile-card/card-lifetime';
import type { PickableProfile } from './profile-options';

/** A list a picker offers, as the picker draws it. */
export type PickerList = {
  /** `null` until the first answer; an empty one when the list could not be read. */
  readonly profiles: Signal<readonly PickableProfile[] | null>;
  /**
   * What an open list says of itself, so that nobody takes it for one in which nothing was found:
   * that it did not load, or, until it has answered, that it is loading. `''` once it is read.
   */
  readonly note: Signal<string>;
  /** The picker has been opened: a list that did not load is read again. */
  opened(): void;
};

/**
 * Reads the list a picker offers. It is a convenience over what the page shows, so a list that did
 * not load leaves the page, the other pickers and the one already chosen standing. The interceptor
 * words the refusal as a toast; the open list says it too, and opening it is the way to repeat.
 *
 * `read` makes the request, or `null` where there is no list. It is read reactively: when a signal
 * in it changes, as the Салон of a Ростер does, the list starts over, and the answer for the one
 * before is dropped. So it should read no more than it asks with: an id, not the whole profile.
 *
 * Made in the injection context of the screen that shows the picker, and ends with that screen.
 */
export function pickerList(read: () => Observable<PickableProfile[]> | null): PickerList {
  const i18n = inject(I18nService);
  const level = listLevel();
  const request = computed(read);
  const profiles = level.state<readonly PickableProfile[] | null>(null);
  const state = level.state<'reading' | 'failed' | 'read'>('reading');

  const send = (list: Observable<PickableProfile[]> | null): void => {
    if (!list) {
      return;
    }
    state.set('reading');
    level.run(list, {
      next: (answered) => {
        profiles.set(answered);
        state.set('read');
      },
      error: () => {
        profiles.set([]);
        state.set('failed');
      },
    });
  };

  effect(() => {
    const list = request();
    untracked(() => {
      level.renew();
      send(list);
    });
  });

  return {
    profiles: profiles.asReadonly(),
    note: computed(() => {
      switch (state()) {
        case 'reading':
          return i18n.t('common.loading');
        case 'failed':
          return i18n.t('list.options.failed');
        case 'read':
          return '';
      }
    }),
    opened: () => {
      if (state() === 'failed') {
        send(request());
      }
    },
  };
}
