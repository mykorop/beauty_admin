import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CardScope } from '../../shared/profile-card/card-scope';
import { SILENT_ERROR_CODES } from './admin-api.interceptor';
import { adminApiUrl, type AdminPath } from './admin-api-url';
import { withReason } from './reason-body';
import { EDIT_CONFLICT_CODE, PROFILE_NOT_BLOCKED_CODE } from './api-error';

/** Laying a Блокування, or lifting it: the request of either is called by it. */
export type BlockDirection = 'block' | 'unblock';

/**
 * Refusals of a Блокування, or of its lifting, by the state of the profile: it is already as asked,
 * under another Блокування than the one to lift, or Видалений. `block` and `unblock` leave these to
 * the caller, which reads the profile anew before it words them.
 */
export const BLOCK_STATE_CODES: readonly string[] = [
  'PROFILE_ALREADY_BLOCKED',
  PROFILE_NOT_BLOCKED_CODE,
  'BLOCK_CHANGED',
  'SALON_DELETED',
  'MASTER_DELETED',
  'CLIENT_DELETED',
];

const stateUnsaid = (context = new HttpContext()): HttpContext =>
  context.set(SILENT_ERROR_CODES, BLOCK_STATE_CODES);

/** How the profile of a card is read, whichever its kind. */
export type ProfileReadOptions = {
  /** Nobody waits for the answer: no refusal is told, and nobody is sent to another card by it. */
  inBackground?: boolean;
};

/** A profile that is not there is the card's own screen, not a toast: `NOT_FOUND` is left to it. */
export const profileReadContext = ({ inBackground }: ProfileReadOptions = {}): HttpContext =>
  new HttpContext().set(SILENT_ERROR_CODES, inBackground ? 'all' : ['NOT_FOUND']);

/**
 * A profile as a whole — whichever kind, at its own path: its Блокування and the edit of its
 * Профіль. Every answer is the whole profile, which the card then shows.
 */
@Injectable({ providedIn: 'root' })
export class ProfileClient {
  private readonly http = inject(HttpClient);

  /**
   * Блокування, and its lifting — both heavy actions, so both carry a mandatory reason. A refusal
   * is an ordinary toast (a Майстер on a Ростер), but for those of `BLOCK_STATE_CODES`.
   */
  block<P>(scope: CardScope, reason: string, context?: HttpContext): Observable<P> {
    return this.http.post<P>(
      adminApiUrl(`${scope.base}/block`),
      { reason },
      { context: stateUnsaid(context) },
    );
  }

  /**
   * Lifts the Блокування laid at `blockedAt`, exactly as the profile was read with it: if another one
   * stands by now, with a reason the administrator has not seen, the backend refuses.
   */
  unblock<P>(
    scope: CardScope,
    lifting: { reason: string; blockedAt: string },
    context?: HttpContext,
  ): Observable<P> {
    return this.http.post<P>(adminApiUrl(`${scope.base}/unblock`), lifting, {
      context: stateUnsaid(context),
    });
  }

  /**
   * Only the fields that changed, under the `updatedAt` the administrator saw (`null` for a link
   * nobody has edited yet): if the owner saved since, the backend refuses with `EDIT_CONFLICT` —
   * the form's own message, so it is left to the caller.
   */
  update<P>(
    path: AdminPath,
    request: { updatedAt: string | null; patch: object; reason?: string },
    context = new HttpContext(),
  ): Observable<P> {
    const { updatedAt, patch, reason } = request;
    return this.http.patch<P>(
      adminApiUrl(path),
      { updatedAt, ...patch, ...withReason(reason) },
      { context: context.set(SILENT_ERROR_CODES, [EDIT_CONFLICT_CODE]) },
    );
  }
}
