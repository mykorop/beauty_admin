import type { HttpContext } from '@angular/common/http';
import {
  afterNextRender,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type AbstractControl, type FormControl, FormResetEvent } from '@angular/forms';
import { filter, map, type Observable } from 'rxjs';
import { type ApiError, EDIT_CONFLICT_CODE, refusedWith } from '../core/api/api-error';
import { reportUnsaved } from '../core/navigation/unsaved-changes';
import type { TranslationKey } from '../i18n/translations';
import { type DoneToast, SAVED_TOAST } from './done-toast';
import { focusFirstField, focusReload } from './edit-focus';
import { reasonControl } from './field-rules';
import { focusFirstMarked, markedIn } from './marked-field';
import { holdsNoNumber } from './number-field';
import { actionLevel, listLevel } from './profile-card/card-lifetime';
import { markRefused, refusalIn } from './refused-fields';
import { sentSaves } from './sent-save';

const NOT_FOUND_CODE = 'NOT_FOUND';

export type ConcurrentEditSource<V, F, P extends object> = {
  /**
   * The form `current` is typed into: what it holds, and whether a field of it is marked
   * (`isMarked`), decide a save. It is filled by a reset, when it opens and in `fill`: that is how
   * what it was filled with is known.
   */
  form: AbstractControl<unknown, F>;
  /**
   * What the form is open on, as the backend last answered it — `null` for one not created yet. May
   * be replaced under the open form: the answer to an own Блокування is the whole fresh profile, and
   * after a refused save the card reads it again.
   */
  current: Signal<V | null>;
  /**
   * What was typed, as changes against `current`: the fields that differ, and those alone. Asked
   * about what the form was filled with, it tells which fields somebody else has changed since — so
   * it must find none in a form just filled with `current`, however that was stored.
   */
  changes: (current: V, typed: F) => P;
  /**
   * Sends the changes under the `updatedAt` of `current` — or, on a new one (`changes` is `null`),
   * creates it; `null` while there is nothing to send. The answer is what was saved. The request
   * takes `context`: it says what the form no longer can once it has been left.
   */
  save: (
    changes: P | null,
    reason: string | undefined,
    context: HttpContext,
  ) => Observable<V> | null;
  /** Reads `current` anew: what was saved meanwhile — `null` when it is not there any more. */
  reload: (current: V) => Observable<V | null>;
  /** Types `value` into the form — what a reload brought. */
  fill: (value: V) => void;
  /** Saved: the form is done with. */
  saved: (value: V) => void;
  /**
   * How a save is told, from what was saved, what was typed and the changes that were sent;
   * «Зміни збережено.» otherwise.
   */
  toast?: (saved: V, typed: F, changes: P | null) => DoneToast;
  /**
   * `current` was removed meanwhile — a save refused with `NOT_FOUND`, or a reload that no longer
   * finds it: there is nothing left to edit. Whoever gives it words that too, and has the save leave
   * the code unsaid (`SILENT_ERROR_CODES`). Without it `NOT_FOUND` is a refusal like any other.
   */
  gone?: (current: V) => void;
  /**
   * Why a save was refused, told once the form has been left, for a code the client leaves unsaid;
   * `null` for what the code says elsewhere. A conflict has its words already.
   */
  reasonOnceLeft?: (refusal: ApiError) => string | null;
};

/** A form edited under `updatedAt`, as its buttons and its conflict banner draw it. */
export type ConcurrentEdit<P, F = unknown> = {
  /** The optional reason typed beside the form; sent trimmed, or not at all. */
  readonly reason: FormControl<string>;
  /** The reason is longer than the Журнал takes. */
  readonly reasonMarked: Signal<boolean>;
  /** How the backend has refused a field, in words to say under it, until any field changes. */
  refusal(field: Extract<keyof F, string>): TranslationKey | null;
  /** What a save would send: the changes against `current` — `null` on a new one, sent whole. */
  readonly changes: Signal<P | null>;
  /** A save or a reload is on its way. The fields take nothing meanwhile: it would be lost. */
  readonly busy: Signal<boolean>;
  /**
   * Someone saved in between: a save was refused, or `current` holds another value of a field than
   * the form was filled with. The form offers a reload, and saves nothing while this stands.
   */
  readonly conflict: Signal<boolean>;
  /**
   * Nothing on its way, no conflict, and: an existing record is changed and no field is marked; a
   * new one has something typed, right or wrong — `save` then says what is missing.
   */
  readonly canSave: Signal<boolean>;
  save(): void;
  /** Drops what was typed and opens the form on what was saved meanwhile. */
  reload(): void;
};

/**
 * An edit of a record that someone else — the Власник салону, the Майстер — may save at the same
 * time: the profile of a Салон or of a Незалежний майстер, a Майстер салону, a service of a
 * Каталог послуг, a Копія майстра.
 *
 * Only what changed is sent, under the `updatedAt` the form is open on, so a save made in between
 * is refused with `EDIT_CONFLICT` instead of being overwritten: the form then says so, and saves
 * nothing more until it is reloaded — the reload drops what was typed and opens it on the fresh
 * record. The focus goes to that reload, and from it to the first field. Any other refusal leaves
 * everything as typed; the interceptor has already worded it, and the fields it names are marked
 * (`markRefused`), with the focus in the first. A save that lands is told, and the form is done with
 * it.
 *
 * On a new record a press over a wrong or an empty field sends nothing: it marks every such field
 * and moves the focus to the first.
 *
 * When `current` is replaced under the open form, the fresh `updatedAt` would let the old values of
 * the form through. So it is compared with what the form was filled with, field by field of the
 * form: while none has moved, the edit goes on under the fresh `updatedAt`; once one has, it is the
 * same conflict as after a refused save.
 *
 * What is typed and not saved is asked about before the page is left (`UnsavedChanges`).
 *
 * A save goes on to its end when the form is left, for another tab or another page: its outcome is
 * told there, with the name of the profile (`sentSaves`), and changes nothing on what is shown by
 * then. A reload is dropped once the card opens anew (`actionLevel`). Made in the form's injection
 * context, after the form itself.
 */
export function concurrentEdit<V, F, P extends object>(
  source: ConcurrentEditSource<V, F, P>,
): ConcurrentEdit<P, F> {
  const level = actionLevel();
  const send = sentSaves(listLevel(), source.reasonOnceLeft);
  const injector = inject(Injector);
  const host = inject<ElementRef<HTMLElement>>(ElementRef, { optional: true });
  const destroyRef = inject(DestroyRef);
  const busy = level.state(false);
  /** A save lost the race; only a reload gets over it. */
  const refused = level.state(false);
  const reason = reasonControl();
  const reasonMarked = markedIn(reason);
  const reasonTyped = toSignal(reason.valueChanges);

  const typed = toSignal(source.form.valueChanges, { initialValue: source.form.getRawValue() });
  const fieldMarked = markedIn(source.form);
  const changes = computed(() => {
    typed();
    const current = source.current();
    // Raw: a field disabled on an existing record still says what it holds.
    return current ? source.changes(current, source.form.getRawValue()) : null;
  });
  /** What the form was filled with last: the record it opened on, or what a reload brought. */
  const filledWith = toSignal(
    source.form.events.pipe(
      filter((event) => event instanceof FormResetEvent),
      map(() => source.form.getRawValue()),
    ),
    { initialValue: source.form.getRawValue() },
  );
  /** Somebody else has changed a field of the form since it was filled, and `current` has it. */
  const overtaken = computed(() => {
    const current = source.current();
    return current !== null && Object.keys(source.changes(current, filledWith())).length > 0;
  });
  const conflict = computed(() => refused() || overtaken());
  const canSave = computed(() => {
    if (busy() || conflict()) {
      return false;
    }
    // Of a new record `changes` says nothing new as it is typed, and the form is no signal.
    typed();
    const changed = changes();
    return changed === null
      ? source.form.dirty || !!reasonTyped()
      : Object.keys(changed).length > 0 && !fieldMarked() && !reasonMarked();
  });

  reportUnsaved(
    computed(() => {
      typed();
      const changed = changes();
      // What somebody else has changed since is a difference from `current` too, but nobody typed it
      // here: so the form differs from what it was filled with as well. A field left empty or typed
      // wrong may be no change to send, and would be lost all the same.
      const edited =
        JSON.stringify(source.form.getRawValue()) !== JSON.stringify(filledWith()) &&
        (changed === null || Object.keys(changed).length > 0 || fieldMarked());
      return !busy() && (edited || holdsNoNumber(source.form));
    }),
  );

  /** Once the marks are drawn: that is what the first one is found by. */
  const focusMarked = (element: HTMLElement): void => {
    afterNextRender(() => focusFirstMarked(element), { injector });
  };

  /** Tells what keeps a new record from being sent. */
  const markAll = (): void => {
    source.form.markAllAsDirty();
    if (host) {
      focusMarked(host.nativeElement);
    }
  };

  /**
   * Tells what the backend refused. The focus may have been taken out of the form since the save, as
   * by «Заблокувати»: it is not brought back then.
   */
  const showRefusedFields = (error: unknown): void => {
    if (markRefused(source.form, error) && host) {
      const element = host.nativeElement;
      const { activeElement, body } = element.ownerDocument;
      if (activeElement === body || element.contains(activeElement)) {
        focusMarked(element);
      }
    }
  };

  /** Once the banner of the conflict has come or gone, unless the form has been left by then. */
  const onceDrawn = (move: (form: HTMLElement) => void): void => {
    if (host && !destroyRef.destroyed) {
      afterNextRender(() => move(host.nativeElement), { injector });
    }
  };

  return {
    reason,
    reasonMarked,
    refusal: (field) => refusalIn(source.form.get(field)),
    changes,
    busy: busy.asReadonly(),
    conflict,
    canSave,
    save: () => {
      if (!canSave()) {
        return;
      }
      if (source.current() === null && (source.form.invalid || reason.invalid)) {
        markAll();
        return;
      }
      const asTyped = source.form.getRawValue();
      const patch = changes();
      const sent = send();
      const request = source.save(patch, reason.value.trim() || undefined, sent.context());
      if (!request) {
        return;
      }
      const tell = (saved: V): void =>
        sent.tell(source.toast?.(saved, asTyped, patch) ?? SAVED_TOAST);
      busy.set(true);
      sent.run(request, {
        next: (saved) => {
          tell(saved);
          source.saved(saved);
        },
        late: tell,
        error: (error) => {
          const current = source.current();
          if (source.gone && current && refusedWith(error, NOT_FOUND_CODE)) {
            source.gone(current);
            return;
          }
          refused.set(refusedWith(error, EDIT_CONFLICT_CODE));
          showRefusedFields(error);
          if (refused()) {
            onceDrawn(focusReload);
          }
        },
        done: () => busy.set(false),
      });
    },
    reload: () => {
      const current = source.current();
      if (!current || busy()) {
        return;
      }
      busy.set(true);
      level.run(source.reload(current), {
        next: (fresh) => {
          if (fresh === null) {
            source.gone?.(current);
            return;
          }
          source.fill(fresh);
          refused.set(false);
          onceDrawn(focusFirstField);
        },
        done: () => busy.set(false),
      });
    },
  };
}
