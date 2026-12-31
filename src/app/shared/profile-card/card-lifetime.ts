import { inject, Injectable } from '@angular/core';
import { ApiError } from '../../core/api/api-error';
import { RequestScope } from '../request-scope';

/** Why an opening — of a card, or of a Запис in its list — has nothing to show. */
export type CardFailure = 'notFound' | 'failed';

/** Any refusal but `NOT_FOUND` has already been worded as a toast by the interceptor. */
export function cardFailure(error: unknown): CardFailure {
  return error instanceof ApiError && error.code === 'NOT_FOUND' ? 'notFound' : 'failed';
}

/**
 * The openings of one profile card, and the requests each of them sent: the top level of the
 * request scope (`RequestScope`).
 *
 * The router reuses a card between two profiles, and between two visits to the same one, so the
 * profile an answer is about cannot tell whether the answer still belongs on the card — only the
 * opening that asked for it can. A new opening drops every request of the last one, and of every
 * list and element its tabs showed in it: no answer, no refusal and no `done` of theirs reaches the
 * card again, and the state the card keeps per opening starts over. An action sent by `sentActions`
 * is not dropped: it goes on to its end and is told wherever the administrator is by then.
 *
 * Provided by the card (`ProfileCard`) next to its own state, so it lives as long as the card does.
 */
@Injectable()
export class CardLifetime extends RequestScope {
  // Its own, so the injector does not try to supply the outer level the scope's constructor takes.
  constructor() {
    super();
  }
}

/**
 * The level of a list, a tab or a form: inside the opening of the card it is shown on, so a new
 * opening drops what the list asked — or a level of its own on a screen that is no card. Made in the
 * injection context of the list, the tab or the form, and ends with it. A save goes on past that end
 * (`sentSaves`).
 */
export function listLevel(): RequestScope {
  return inject(CardLifetime, { optional: true })?.nested() ?? new RequestScope();
}

/**
 * The level an action of the card, or the reload of an edit, is bound to: the opening of the card it
 * is taken on itself, not a level inside it — after a new opening the card does not take the answer
 * in, while a tab left in the meantime changes nothing, so the card still takes in what the backend
 * did. On a screen that is no card, a level of its own, made in the injection context of whoever acts
 * and ending with it.
 */
export function actionLevel(): RequestScope {
  return inject(CardLifetime, { optional: true }) ?? new RequestScope();
}
