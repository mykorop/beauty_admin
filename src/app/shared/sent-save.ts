import { ChangeDetectorRef, inject } from '@angular/core';
import { type RefusalWords, UNSAID_REFUSAL } from '../core/api/admin-api.interceptor';
import { type ApiError, EDIT_CONFLICT_CODE } from '../core/api/api-error';
import { I18nService } from '../i18n/i18n.service';
import { LOADED_CARD } from './profile-card/loaded-card';
import type { RequestScope } from './request-scope';
import { type SentAction, sentActions } from './sent-action';

/** One save on its way. Its refusals are told by the form, or by `context` once the form is gone. */
export type SentSave = Omit<SentAction, 'refuse'> & {
  /** Tells a refusal that came while the form still stood, which was left before it could be told. */
  refuse(refusal: ApiError): void;
};

/**
 * The saves of a form on a card, and the changes a tab makes at once, as «Деактивувати» does: each
 * goes on to its end when the form is left, and the rest of `sentActions` holds for it too. It
 * belongs to the opening of `level`, the form's own (`listLevel`): another tab of the same card is
 * reason enough to name the profile of the card, for the form that said what was saved is gone.
 *
 * A form words some refusals itself, so its client leaves them unsaid (`SILENT_ERROR_CODES`). Once the
 * form is gone, any of them is a toast too: that the changes are not saved, the name, and why —
 * `reasonOnceLeft` of the refusal, or what its code says elsewhere. A conflict has its words here.
 *
 * `run` draws the form before it sends: its fields are held by what is drawn (`[readonly]`,
 * `[appHeldChoice]`), and a key pressed before the next redraw would change the form and not what is
 * saved. So the form says that it is busy first, and calls `run` after.
 *
 * Made in the injection context of the form's component; the name is taken at each call, when
 * «Зберегти» is pressed.
 */
export function sentSaves(
  level: RequestScope,
  reasonOnceLeft: (refusal: ApiError) => string | null = () => null,
): () => SentSave {
  const send = sentActions(level);
  const card = inject(LOADED_CARD, { optional: true });
  const i18n = inject(I18nService);
  const form = inject(ChangeDetectorRef, { optional: true });

  const notSaved = (refusal: ApiError): RefusalWords => ({
    title: i18n.t('salon.edit.notSaved'),
    reason:
      refusal.code === EDIT_CONFLICT_CODE
        ? // What the code says elsewhere speaks of a form that is no longer there.
          i18n.t('salon.edit.changedMeanwhile')
        : (reasonOnceLeft(refusal) ?? i18n.errorMessage(refusal.code)),
  });

  return () => {
    const sent = send(card?.subject() ?? null);
    const formStands = level.thisOpening();
    return {
      run: (request, answer) => {
        form?.detectChanges();
        sent.run(request, answer);
      },
      tell: sent.tell,
      context: () =>
        sent.context().set(UNSAID_REFUSAL, (refusal) => (formStands() ? null : notSaved(refusal))),
      refuse: (refusal) => sent.refuse(notSaved(refusal)),
    };
  };
}
