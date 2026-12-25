import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { UnsavedChanges } from '../core/navigation/unsaved-changes';
import { TranslatePipe } from '../i18n/translate.pipe';
import { KEPT_KEYBOARD } from '../shared/kept-keyboard';

/**
 * «Є незбережені зміни»: the question of `UnsavedChanges`, in the look of the «дія з причиною»
 * dialog. Everything but «Піти без збереження» stays: Escape, the «×» and a click beside it.
 */
@Component({
  selector: 'app-unsaved-changes-dialog',
  imports: [ButtonDirective, Dialog, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'onEscape($event)' },
  template: `
    <p-dialog
      [modal]="true"
      [draggable]="false"
      [resizable]="false"
      [dismissableMask]="true"
      [closeOnEscape]="false"
      [closeAriaLabel]="'common.close' | t"
      [header]="'unsavedChanges.title' | t"
      styleClass="reason-dialog"
      [pt]="keptKeyboard"
      [focusOnShow]="false"
      (onShow)="stay()?.nativeElement?.focus()"
      (onHide)="restoreFocus()"
      [visible]="unsaved.asked()"
      (visibleChange)="$event || unsaved.answer(false)"
    >
      <p id="unsaved-changes-text" class="text-sm text-ink" data-testid="unsaved-text">
        {{ 'unsavedChanges.text' | t }}
      </p>
      <ng-template #footer>
        <button
          #stay
          pButton
          type="button"
          severity="secondary"
          data-testid="unsaved-stay"
          aria-describedby="unsaved-changes-text"
          [text]="true"
          [label]="'unsavedChanges.stay' | t"
          (click)="unsaved.answer(false)"
        ></button>
        <button
          pButton
          type="button"
          severity="danger"
          data-testid="unsaved-leave"
          [label]="'unsavedChanges.leave' | t"
          (click)="unsaved.answer(true)"
        ></button>
      </ng-template>
    </p-dialog>
  `,
})
export class UnsavedChangesDialog {
  protected readonly unsaved = inject(UnsavedChanges);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly keptKeyboard = KEPT_KEYBOARD;
  protected readonly stay = viewChild<ElementRef<HTMLButtonElement>>('stay');
  /** What had the focus when the question came: a link, «Вийти» or, after Back, a field. */
  private opener: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const { activeElement } = this.document;
      if (
        this.unsaved.asked() &&
        activeElement instanceof HTMLElement &&
        !this.host.contains(activeElement)
      ) {
        this.opener = activeElement;
      }
    });
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    this.unsaved.answer(false);
  }

  /**
   * Whoever stays goes on in the form, or in the dialog that stands over it. Whoever leaves is at
   * the link again, or at the top of the new page if the link has gone with the old one.
   */
  protected restoreFocus(): void {
    const { activeElement, body } = this.document;
    const takenElsewhere = activeElement !== body && !this.host.contains(activeElement);
    if (this.unsaved.asked() || takenElsewhere) return;

    const goesOnInForm = this.unsaved.typed() && !this.opener?.closest('[role="dialog"]');
    const target = goesOnInForm ? this.unsaved.field() : this.opener;
    if (target?.isConnected) {
      target.focus();
    } else {
      this.document.querySelector('main')?.focus({ preventScroll: true });
    }
  }
}
