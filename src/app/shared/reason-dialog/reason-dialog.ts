import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { Dialog } from 'primeng/dialog';
import { Textarea } from 'primeng/textarea';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { FieldError } from '../field-error';
import { REASON_MAX_LENGTH } from '../field-limits';
import { reasonControl } from '../field-rules';
import { KEPT_KEYBOARD } from '../kept-keyboard';
import { markedIn } from '../marked-field';

let reasonInputSequence = 0;

/**
 * The «дія з причиною» dialog every heavy action goes through — removal from the Ростер, blocking,
 * hiding a review, cancelling a Запис. The reason is mandatory by default: confirming stays
 * disabled until there is one, and what comes out is already trimmed.
 *
 * `reasonRequired: false` is for the few actions that only close something that already happened —
 * marking a Запис «завершено» or «не з'явився» — and for a decision that takes nothing away from
 * anyone, such as turning a Салон's «SMS-сповіщення клієнтам» on or off. They still ask, because the
 * first cannot be undone and the second costs money, but an explanation is not owed to anyone the
 * way a cancellation's is. Nor is one owed for the removal of a Копія майстра, which is no heavy
 * action: it can be added again from the Каталог.
 *
 * The dialog does not perform the action, so it can ask for a reason without one. `reasonAction`
 * performs it: it keeps `busy` true meanwhile and closes the dialog (`visible`) on success; on a
 * refusal it stays open with the reason as typed. While `busy` the reason is read-only, not
 * disabled: the dialog keeps the focus on it.
 *
 * A dialog that stays in the page fades out over the answer. PrimeNG leaves the title and the buttons
 * as they were by then, but the text put into the dialog is its owner's and still follows the screen:
 * the owner keeps what the dialog was confirmed with (`upcomingInDialog`), so its words do not change.
 */
@Component({
  selector: 'app-reason-dialog',
  imports: [ReactiveFormsModule, ButtonDirective, Dialog, FieldError, Textarea, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'onEscape($event)' },
  template: `
    <p-dialog
      [modal]="true"
      [draggable]="false"
      [resizable]="false"
      [dismissableMask]="!busy()"
      [closable]="!busy()"
      [closeOnEscape]="false"
      [closeAriaLabel]="'common.close' | t"
      [header]="titleKey() | t"
      styleClass="reason-dialog"
      [pt]="keptKeyboard"
      [focusOnShow]="false"
      (onShow)="focusReason()"
      (onHide)="restoreFocus()"
      [visible]="visible()"
      (visibleChange)="onVisibilityChange($event)"
    >
      <div class="flex flex-col gap-3 text-sm" data-testid="reason-dialog">
        <div class="text-ink" data-testid="reason-message" [id]="messageId"><ng-content /></div>
        <label class="text-muted" [for]="reasonInputId">
          {{ (reasonRequired() ? 'reasonDialog.reason' : 'reasonDialog.reasonOptional') | t }}
        </label>
        <textarea
          pTextarea
          #reasonInput
          [id]="reasonInputId"
          data-testid="reason-input"
          rows="4"
          [formControl]="reason"
          [readonly]="busy()"
          [invalid]="tooLong()"
          [attr.aria-invalid]="tooLong()"
          [attr.aria-describedby]="errorId + ' ' + messageId"
          [attr.aria-required]="reasonRequired()"
        ></textarea>
        @if (tooLong()) {
          <app-field-error
            data-testid="reason-error"
            key="field.error.optionalText"
            [id]="errorId"
            [params]="reasonLimits"
          />
        }
      </div>
      <ng-template #footer>
        <button
          pButton
          type="button"
          severity="secondary"
          data-testid="reason-cancel"
          [text]="true"
          [label]="'reasonDialog.cancel' | t"
          [disabled]="busy()"
          (click)="visible.set(false)"
        ></button>
        <button
          pButton
          type="button"
          data-testid="reason-confirm"
          [severity]="confirmSeverity()"
          [label]="confirmLabelKey() | t"
          [disabled]="!canConfirm()"
          [loading]="busy()"
          (click)="confirm()"
        ></button>
      </ng-template>
    </p-dialog>
  `,
})
export class ReasonDialog {
  private readonly document = inject(DOCUMENT);
  private readonly reasonInput = viewChild<ElementRef<HTMLTextAreaElement>>('reasonInput');
  private returnFocus: HTMLElement | null = null;
  private returnRegion: HTMLElement | null = null;
  private dialogElement: Element | null = null;
  readonly visible = model(false);
  readonly titleKey = input.required<TranslationKey>();
  readonly confirmLabelKey = input.required<TranslationKey>();
  /** Most heavy actions take something away; lifting a Блокування does not. */
  readonly confirmSeverity = input<'danger' | 'primary'>('danger');
  /** The action is in flight: nothing can be confirmed twice or dismissed from under it. */
  readonly busy = input(false);
  /** `false` lets the action be confirmed with the field left blank — see the note above. */
  readonly reasonRequired = input(true);
  /** `false` holds the confirmation back: what it would do is not known yet, or nothing is left to do. */
  readonly confirmable = input(true);

  /** The trimmed reason; empty only when this dialog does not require one. */
  readonly confirmed = output<string>();

  protected readonly keptKeyboard = KEPT_KEYBOARD;
  protected readonly reasonLimits = { max: REASON_MAX_LENGTH };
  protected readonly reasonInputId = `reason-input-${++reasonInputSequence}`;
  // The dialog opens on the field, past its own text: both ids describe the field, so that a screen
  // reader reads the text with it — and first what is wrong with the reason, once something is.
  protected readonly messageId = `${this.reasonInputId}-message`;
  protected readonly errorId = `${this.reasonInputId}-error`;
  protected readonly reason = reasonControl();
  protected readonly tooLong = markedIn(this.reason);
  private readonly typed = toSignal(this.reason.valueChanges, { initialValue: '' });
  protected readonly canConfirm = computed(
    () =>
      this.confirmable() &&
      !this.busy() &&
      !this.tooLong() &&
      (!this.reasonRequired() || this.typed().trim().length > 0),
  );

  constructor() {
    // Conditional consumers destroy the component immediately, without PrimeNG's onHide.
    inject(DestroyRef).onDestroy(() => queueMicrotask(() => this.restoreFocus()));
    // Disabling the focused submit button would otherwise move focus out of the modal.
    effect(() => {
      if (this.visible() && this.busy()) this.reasonInput()?.nativeElement.focus();
    });
    // Every opening starts blank: a reason typed for one action must not leak into the next.
    effect(() => {
      if (this.visible()) {
        const active = this.document.activeElement;
        this.returnFocus = active instanceof HTMLElement ? active : null;
        this.returnRegion = this.returnFocus?.closest('main') ?? null;
        this.reason.reset();
      }
    });
  }

  protected focusReason(): void {
    this.dialogElement = this.reasonInput()?.nativeElement.closest('[role="dialog"]') ?? null;
    this.reasonInput()?.nativeElement.focus();
  }

  protected onVisibilityChange(visible: boolean): void {
    // PrimeNG binds Escape/backdrop listeners on opening; check live busy state on dismissal.
    if (!this.busy()) this.visible.set(visible);
  }

  protected onEscape(event: Event): void {
    // A toast can sit above the dialog without becoming the active keyboard context.
    event.stopPropagation();
    this.onVisibilityChange(false);
  }

  protected restoreFocus(): void {
    // A successful action may remove its trigger or navigate away. Never steal focus from
    // another dialog (for example the масове скасування, opened while the Блокування fades out).
    const anotherDialog = Array.from(this.document.querySelectorAll('[role="dialog"]')).some(
      (dialog) => dialog !== this.dialogElement,
    );
    if (anotherDialog) return;
    const target = this.returnFocus?.isConnected ? this.returnFocus : this.returnRegion;
    if (target?.isConnected) target.focus();
    this.returnFocus = null;
    this.returnRegion = null;
  }

  protected confirm(): void {
    if (this.canConfirm()) {
      this.confirmed.emit(this.reason.value.trim());
    }
  }
}
