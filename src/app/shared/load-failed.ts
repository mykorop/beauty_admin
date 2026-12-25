import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  type WritableSignal,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { type MonoTypeOperatorFunction, type Observable, retry, tap } from 'rxjs';
import { TranslatePipe } from '../i18n/translate.pipe';

/**
 * What stands in the place of anything whose read failed — a card, a tab, a list, an opened Запис:
 * that it was not loaded, and the button that reads it again. After `retry` the place shows its
 * loading text once more. A profile or a Запис that is gone would fail for ever: that is said
 * without a button, and not by this component.
 */
@Component({
  selector: 'app-load-failed',
  imports: [ButtonDirective, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'content-state flex flex-wrap items-center gap-x-4 gap-y-2' },
  template: `
    <p class="text-danger" [attr.role]="alert() ? 'alert' : null" [attr.data-testid]="testId()">
      {{ 'card.failed' | t }}
    </p>
    <button
      pButton
      type="button"
      severity="secondary"
      size="small"
      [attr.data-testid]="testId() + '-retry'"
      [label]="'common.retry' | t"
      (click)="askAgain()"
    ></button>
  `,
})
export class LoadFailed {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** On the text; `<testId>-retry` on the button. */
  readonly testId = input.required<string>();
  /** Makes the text an alert. Not where the screen announces the failure itself: said twice. */
  readonly alert = input(false, { transform: booleanAttribute });

  readonly retry = output<void>();

  protected askAgain(): void {
    // The button is about to go, and the focus would fall to the top of the panel.
    this.host.closest('main')?.focus({ preventScroll: true });
    this.retry.emit();
  }
}

/**
 * For the read that fills a place. When it is refused, `failed` is set, and the next of `retries`
 * takes that back and sends the read again; while one is on its way, `retries` do nothing. The
 * interceptor has already worded the refusal as a toast.
 */
export function retriedOn<T>(
  retries: Observable<void>,
  failed: WritableSignal<boolean>,
): MonoTypeOperatorFunction<T> {
  return retry({
    delay: () => {
      failed.set(true);
      return retries.pipe(tap(() => failed.set(false)));
    },
  });
}
