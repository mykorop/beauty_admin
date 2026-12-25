import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injectable,
  type Signal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  type CanDeactivateFn,
  type Event as RouterEvent,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
} from '@angular/router';
import { defer, filter, finalize, type Observable, of, Subject, take } from 'rxjs';

/** An open edit form: whether something typed into it would be lost, and where it is drawn. */
type OpenForm = { typed: Signal<boolean>; element: HTMLElement | null };

/** What is typed into, a checkbox and a radio with their inputs, a select with its closed field. */
const FIELD = 'input, textarea, [role="combobox"]';

/** The way out has ended, wherever it led. A redirect goes on with it. */
const endsWayOut = (event: RouterEvent): boolean =>
  event instanceof NavigationEnd ||
  event instanceof NavigationError ||
  event instanceof NavigationSkipped ||
  (event instanceof NavigationCancel && event.code !== NavigationCancellationCode.Redirect);

/**
 * What is typed into the open edit forms and not saved, and the question before it is lost.
 *
 * A form reports itself (`reportUnsaved`). While one of them holds something typed, a way out waits
 * for the answer: a navigation in `unsavedChangesGuard`, «Вийти» before it ends the session. The
 * shell draws the question (`UnsavedChangesDialog`). A reload, a closed tab and another address are
 * the browser's to ask about, in words of its own.
 *
 * One question for each way out: a newer one takes the question over, and one that ends without an
 * answer, as Back followed by Forward, takes it back.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly forms = signal<readonly OpenForm[]>([]);
  /** «Піти без збереження» was pressed, which holds until this way out has ended. */
  private readonly givenUp = signal(false);
  private readonly question = signal<Subject<boolean> | null>(null);
  private lastField: HTMLElement | null = null;

  /** Something typed would be lost with the page. */
  readonly typed = computed(() => !this.givenUp() && this.forms().some(({ typed }) => typed()));
  /** The question is open. */
  readonly asked = computed(() => this.question() !== null);

  constructor() {
    const window = inject(DOCUMENT).defaultView!;
    const ask = (event: BeforeUnloadEvent) => {
      // Looked at again: the listener is taken off a render later, and a full load begins at once.
      if (this.typed()) {
        event.preventDefault();
        // Chrome and Edge before 119 go by this one alone.
        event.returnValue = true;
      }
    };
    effect((onCleanup) => {
      if (this.typed()) {
        window.addEventListener('beforeunload', ask);
        onCleanup(() => window.removeEventListener('beforeunload', ask));
      }
    });
    inject(Router)
      .events.pipe(filter(endsWayOut), takeUntilDestroyed())
      .subscribe(() => this.givenUp.set(false));
  }

  /** Whether the page may be left: yes with nothing typed, or else asks and waits for an answer. */
  mayLeave(): Observable<boolean> {
    return defer(() => {
      if (!this.typed()) {
        return of(true);
      }
      const answer = new Subject<boolean>();
      const last = this.question();
      this.question.set(answer);
      last?.next(false);
      return answer.pipe(
        take(1),
        finalize(() => this.question.update((open) => (open === answer ? null : open))),
      );
    });
  }

  answer(leave: boolean): void {
    const question = this.question();
    if (question) {
      this.givenUp.set(leave);
      question.next(leave);
    }
  }

  /**
   * Nothing typed can be kept any more, so nothing is asked: the session has gone, or this page is
   * being loaded anew.
   */
  forget(): void {
    this.forms.set([]);
    this.question.set(null);
  }

  /**
   * The field to go on typing in: the last one that had the focus in an open form, or else the
   * first one of a form with something typed.
   */
  field(): HTMLElement | null {
    if (this.lastField?.isConnected) {
      return this.lastField;
    }
    const form = this.forms().find(({ typed }) => typed());
    return form?.element?.querySelector<HTMLElement>(FIELD) ?? null;
  }

  /** Follows a form until the function it answers with is called. */
  report(form: OpenForm): () => void {
    this.forms.update((forms) => [...forms, form]);
    form.element?.addEventListener('focusin', ({ target }) => {
      if (target instanceof HTMLElement && target.matches(FIELD)) {
        this.lastField = target;
      }
    });
    return () => this.forms.update((forms) => forms.filter((other) => other !== form));
  }
}

/**
 * For every edit form, in the injection context of its component: `typed` says that the form is
 * open and holds something that is neither saved nor on its way. A value put back is nothing typed,
 * and neither is the reason for the Журнал alone.
 */
export function reportUnsaved(typed: Signal<boolean>): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef, { optional: true });
  const closed = inject(UnsavedChanges).report({ typed, element: host?.nativeElement ?? null });
  inject(DestroyRef).onDestroy(closed);
}

/**
 * Asks before a page with something typed is left. It stands on the route of a card alone, which is
 * asked about its tabs too: a second one on the tabs would ask a second time.
 */
export const unsavedChangesGuard: CanDeactivateFn<unknown> = () =>
  inject(UnsavedChanges).mayLeave();
