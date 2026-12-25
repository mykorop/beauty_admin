import { HttpContext } from '@angular/common/http';
import { inject } from '@angular/core';
import { MessageService } from 'primeng/api';
import type { Observable } from 'rxjs';
import {
  REFUSAL_ABOUT,
  refusalMessage,
  type RefusalWords,
} from '../core/api/admin-api.interceptor';
import { AuthService } from '../core/auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { type DoneToast, doneToasts } from './done-toast';
import type { RequestScope, ScopedAnswer } from './request-scope';
import { shownName } from './shown-name';

/** What the asker does with the answer to its action. */
export type ActionAnswer<T> = ScopedAnswer<T> & {
  /**
   * The answer in place of `next`, once the opening that asked for it is over: there is nothing left
   * for it to change, only to be told.
   */
  late?: (value: T) => void;
};

/** One action on its way, from the press that sends it to its last answer. */
export type SentAction = {
  /**
   * For each request of the action, a new one every time: the interceptor names the refusal by it.
   * A client adds to it the codes it leaves unsaid.
   */
  context(): HttpContext;
  /** Sends `request`, which nothing drops any more; see `sentActions` for who hears of the answer. */
  run<T>(request: Observable<T>, answer: ActionAnswer<T>): void;
  /** Tells a success. */
  tell(toast: DoneToast): void;
  /**
   * Words a refusal that the client has left unsaid (`SILENT_ERROR_CODES`), as the interceptor would
   * its code, or in words of its own.
   */
  refuse(refusal: string | RefusalWords): void;
};

/**
 * Actions that go on to their end wherever the administrator is by then. A change the backend was
 * asked for is not undone by leaving the page, and a request that still waits for its token would not
 * even be sent.
 *
 * Each belongs to the opening of `level` it is sent from. While that lasts, the asker hears of the
 * answer as `RequestScope.run` lets it, and the toasts name nobody: the page does. Once it is over —
 * another profile, the same one opened again, other filters, another page — the page shown by then is
 * none of the action's business: it hears `late` alone, to tell the outcome, and every toast, a
 * refusal's too, carries the name the action was sent with.
 *
 * It does not outlive the session: after a sign-out nothing more of it is sent, answered or told.
 *
 * Made in an injection context. `about` is whom the action is about as its page names him at the
 * press — by the time of the answer a card names the next profile. `null`, or an empty name, where
 * the sentence is enough.
 */
export function sentActions(level: RequestScope): (about: string | null) => SentAction {
  const auth = inject(AuthService);
  const messages = inject(MessageService);
  const i18n = inject(I18nService);
  const tell = doneToasts();

  return (about) => {
    const openingLasts = level.thisOpening();
    const sessionLasts = auth.thisSession();
    const nameOnceLeft = (): string | null =>
      openingLasts() ? null : shownName(about, '') || null;

    return {
      context: () => new HttpContext().set(REFUSAL_ABOUT, nameOnceLeft),
      run: (request, answer) => {
        const heard = (): boolean => sessionLasts() && openingLasts();
        request.subscribe({
          next: (value) => {
            if (heard()) {
              answer.next?.(value);
            } else if (sessionLasts()) {
              answer.late?.(value);
            }
          },
          error: (error: unknown) => {
            if (heard()) {
              answer.error?.(error);
              answer.done?.();
            }
          },
          complete: () => {
            if (heard()) {
              answer.done?.();
            }
          },
        });
      },
      tell: (toast) => {
        if (sessionLasts()) {
          tell(toast, nameOnceLeft());
        }
      },
      refuse: (refusal) => {
        if (sessionLasts()) {
          messages.add(refusalMessage(i18n, refusal, nameOnceLeft()));
        }
      },
    };
  };
}
