import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Message } from 'primeng/message';
import { ApiError, EDIT_CONFLICT_CODE } from '../../core/api/api-error';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { AnswerInView } from '../answer-in-view';
import { focusFirstField, focusReload, onceGone } from '../edit-focus';

/** The save was refused because something else is stored by now than its form was filled with. */
export const isEditConflict = (error: unknown): boolean =>
  error instanceof ApiError && error.code === EDIT_CONFLICT_CODE;

/**
 * What a form of the Робочий графік says when somebody else has changed the week or the Ротація
 * since the form was filled, and the button that fills it anew. The host reads what is stored now,
 * and saves nothing while this stands. It comes only after a refused save, and takes the focus to its
 * button; once it goes, the focus is on the first field of the form.
 */
@Component({
  selector: 'app-edit-conflict',
  imports: [ButtonDirective, Message, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [AnswerInView],
  host: { class: 'block' },
  template: `
    <p-message class="block" severity="warn" icon="pi pi-exclamation-triangle">
      <div class="flex flex-wrap items-center gap-3" [attr.data-testid]="testId() + '-stale'">
        <span>{{ 'salon.edit.conflict' | t }}</span>
        <button
          pButton
          type="button"
          size="small"
          severity="warn"
          [attr.data-testid]="testId() + '-reload'"
          [label]="'salon.edit.reload' | t"
          [disabled]="busy()"
          [loading]="busy()"
          (click)="reload.emit()"
        ></button>
      </div>
    </p-message>
  `,
})
export class EditConflictView {
  /** The reload is on its way: a second press would only send another. */
  readonly busy = input(false);
  /** `<testId>-stale` on the sentence, `<testId>-reload` on the button. */
  readonly testId = input.required<string>();

  readonly reload = output<void>();

  constructor() {
    const view = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let form: HTMLElement | null = null;

    afterNextRender(() => {
      form = view.closest('form');
      if (form) {
        focusReload(form, view.querySelector('button'));
      }
    });
    onceGone(() => form && focusFirstField(form));
  }
}
