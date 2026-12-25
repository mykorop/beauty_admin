import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { LoadFailed } from '../load-failed';
import { AppointmentInteraction } from './appointment-interaction';

/**
 * Stands under a row of Записи in the place of the details that were not read: with a way to read
 * them again, unless the Запис itself is gone.
 */
@Component({
  selector: 'app-appointment-details-failed',
  imports: [LoadFailed, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (interaction.opened()?.failure === 'notFound') {
      <p class="text-muted" data-testid="appointment-details-gone">{{ 'error.NOT_FOUND' | t }}</p>
    } @else {
      <app-load-failed testId="appointment-details-failed" (retry)="interaction.retry()" />
    }
  `,
})
export class AppointmentDetailsFailed {
  protected readonly interaction = inject(AppointmentInteraction);
}
