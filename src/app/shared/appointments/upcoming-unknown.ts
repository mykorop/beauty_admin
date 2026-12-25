import { ChangeDetectionStrategy, Component, ElementRef, inject, input } from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { UpcomingCount } from './upcoming-count';

/**
 * What stands in the place of the number of future Записи while it is not known: that it is being
 * counted, or that it could not be read, with the button that reads it again. The interceptor's
 * toast tells why it could not, but not what is missing, and a missing number reads as «none».
 */
@Component({
  selector: 'app-upcoming-unknown',
  imports: [ButtonDirective, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-wrap items-center gap-x-4 gap-y-2' },
  template: `
    @if (upcoming().failed() && !upcoming().reading()) {
      <span class="font-medium" data-testid="upcoming-failed">{{ 'upcoming.failed' | t }}</span>
      <button
        pButton
        type="button"
        severity="secondary"
        size="small"
        data-testid="upcoming-failed-retry"
        [label]="'common.retry' | t"
        (click)="askAgain()"
      ></button>
    } @else {
      <span data-testid="upcoming-counting">{{ 'upcoming.counting' | t }}</span>
    }
  `,
})
export class UpcomingUnknown {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly upcoming = input.required<UpcomingCount>();

  protected askAgain(): void {
    // The button is about to go, and must not take the focus out of the dialog it may stand in.
    this.host.closest<HTMLElement>('[role="dialog"], main')?.focus({ preventScroll: true });
    this.upcoming().read();
  }
}
