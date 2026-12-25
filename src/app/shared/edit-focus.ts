import {
  afterNextRender,
  DestroyRef,
  Directive,
  ElementRef,
  EnvironmentInjector,
  inject,
  input,
} from '@angular/core';

/** What is filled in: of a group of radios the chosen one, of a select its closed field. */
const FIELD = 'input:not([type="radio"]:not(:checked)), textarea, [role="combobox"]';
const DISABLED = ':disabled, [aria-disabled="true"]';
/** A table the keyboard can stand on. */
const TABLE = '[role="region"][tabindex="0"]';

/** Whatever had the focus has left the page or was disabled, and nothing else has taken it. */
export const focusIsFree = ({ activeElement, body }: Document): boolean =>
  activeElement === null || activeElement === body;

/**
 * Runs `then` when what calls this has left the page and what comes in its place is drawn. In an
 * injection context.
 */
export function onceGone(then: () => void): void {
  // Of the environment: the injector of the element goes with it.
  const injector = inject(EnvironmentInjector);
  inject(DestroyRef).onDestroy(() => afterNextRender(then, { injector }));
}

/**
 * Puts the focus where the screen, and not the person, wants it. The Enter that led there may still
 * be held down, and its repeats would press what they land on, or send the form around it: they do
 * nothing until a key is pressed anew.
 */
export function moveFocus(target: HTMLElement, options?: FocusOptions): void {
  target.focus(options);
  const document = target.ownerDocument;
  const holdBack = (event: KeyboardEvent): void => {
    if (event.repeat) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      document.removeEventListener('keydown', holdBack, true);
    }
  };
  document.addEventListener('keydown', holdBack, true);
}

/** On the first field of `form` that can be used, once it is drawn, if nothing has the focus. */
export function focusFirstField(form: HTMLElement): void {
  const fields = form.matches(FIELD)
    ? [form]
    : Array.from(form.querySelectorAll<HTMLElement>(FIELD));
  const first = fields.find((field) => !field.matches(DISABLED));
  if (first?.isConnected && focusIsFree(form.ownerDocument)) {
    moveFocus(first);
  }
}

/**
 * On «Перезавантажити» of a form whose save was refused because somebody else had saved first, once
 * it is drawn: «Зберегти» stays disabled until it is pressed. Not when the focus has left the form.
 */
export function focusReload(
  form: HTMLElement,
  reload = form.querySelector<HTMLElement>('#edit-reload'),
): void {
  const document = form.ownerDocument;
  if (reload && (focusIsFree(document) || form.contains(document.activeElement))) {
    moveFocus(reload);
  }
}

/**
 * Back on the control with this `id` in `place`. If it has gone or is disabled, on the table there,
 * or else on the table or the page around it. Nothing happens once `place` has been left, or when
 * something else has the focus. The page scrolls to the control only where the focus is seen on it:
 * not after a click.
 */
export function returnFocus(place: HTMLElement, id: string): void {
  if (!place.isConnected || !focusIsFree(place.ownerDocument)) {
    return;
  }
  const target =
    place.querySelector<HTMLElement>(`#${CSS.escape(id)}:not(:disabled)`) ??
    place.querySelector<HTMLElement>(TABLE) ??
    place.closest<HTMLElement>(`${TABLE}, main`);
  if (target) {
    moveFocus(target, { preventScroll: true });
    if (target.matches(':focus-visible')) {
      target.scrollIntoView({ block: 'nearest' });
    }
  }
}

/**
 * Stands on an edit form that takes the place of the control it is opened by. The browser drops the
 * focus with that control, and again with the form, and the keyboard would start from the top of the
 * page both times. So the form opens on its first field, and when it goes, saved or cancelled, the
 * focus is back on the control: a new element by then, found by its `id`. On a row it holds the id
 * of the record.
 *
 * On a single field, as the reason asked for in a row, it does the same for that field.
 */
@Directive({ selector: '[appEditFocus]' })
export class EditFocus {
  /** The `id` of the control that opens the form, drawn where the form stands. */
  readonly openedBy = input.required<string>({ alias: 'appEditFocus' });

  constructor() {
    const form = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let place: HTMLElement | null = null;

    // Before a form that closes as this one opens gives the focus back: that one runs a phase later.
    afterNextRender({
      write: () => {
        place = form.parentElement;
        focusFirstField(form);
      },
    });
    onceGone(() => place && returnFocus(place, this.openedBy()));
  }
}
