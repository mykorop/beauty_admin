import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Message } from 'primeng/message';
import { TranslatePipe } from '../i18n/translate.pipe';
import type { TranslationKey } from '../i18n/translations';
import type { TableRunFollower, TableRunState } from './table-run';

/**
 * What a screen shows after a failed read of a run over the whole table: which read failed, in the
 * screen's own words, and the button that reads again. The button never starts a run, so it costs
 * nothing to press.
 */
@Component({
  selector: 'app-table-run-recheck',
  imports: [ButtonDirective, Message, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (failure(); as failure) {
      <p-message class="mb-4 block" severity="warn">
        <div [attr.data-testid]="testId() + failure.testIdSuffix">
          <p>{{ failure.messageKey | t }}</p>
          <button
            pButton
            type="button"
            class="mt-2"
            size="small"
            severity="warn"
            [attr.data-testid]="testId() + '-check-again'"
            [label]="'tableRun.checkAgain' | t"
            [loading]="runs().checking()"
            (click)="runs().checkAgain()"
          ></button>
        </div>
      </p-message>
    }
  `,
})
export class TableRunRecheck {
  private readonly document = inject(DOCUMENT);

  readonly runs = input.required<TableRunFollower<TableRunState>>();
  /** The first read of the state failed: nothing is on screen yet. */
  readonly loadFailedKey = input.required<TranslationKey>();
  /** A read failed while a run was followed. */
  readonly followFailedKey = input.required<TranslationKey>();
  /** Gets the focus when the message goes from under it. Needs a `tabindex`. */
  readonly focusAfter = input.required<HTMLElement>();
  /** `<testId>-load-failed` or `<testId>-follow-failed` on the message, `<testId>-check-again` on its button. */
  readonly testId = input.required<string>();

  protected readonly failure = computed(() => {
    if (this.runs().loadFailed()) {
      return { messageKey: this.loadFailedKey(), testIdSuffix: '-load-failed' };
    }
    if (this.runs().followFailed()) {
      return { messageKey: this.followFailedKey(), testIdSuffix: '-follow-failed' };
    }
    return null;
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // A component's effect runs before its template is updated: the button is still there. The
    // focus does not go to the button that starts a run, where one more Enter would start it.
    effect(() => {
      if (!this.failure() && host.contains(this.document.activeElement)) {
        this.focusAfter().focus({ preventScroll: true });
      }
    });
  }
}
