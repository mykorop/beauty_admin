import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Message } from 'primeng/message';
import type { ApiError } from '../../core/api/api-error';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { toQueryParams } from '../../shared/appointments/appointment-filters';
import { countFormat } from '../../shared/count';
import { masterCardLink } from '../../shared/profile-card-link';
import { activeAppointments, activeAppointmentsFilters, nameDays } from './active-appointments';

/**
 * A removal from the Ростер refused over active Записи, in its dialog: how many there are, on which
 * days, and the link to the «Записи» of the Майстер opened on them, where each is cancelled. Following
 * it closes the dialog and drops the typed reason; opened in a new tab, it keeps both.
 */
@Component({
  selector: 'app-active-appointments',
  imports: [Message, RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <p-message class="block" severity="error" icon="pi pi-times-circle">
      {{ sentence() }}
      <a
        class="underline underline-offset-4"
        data-testid="active-appointments-link"
        [routerLink]="link()"
        [queryParams]="queryParams()"
        >{{ 'salonMaster.remove.openAppointments' | t }}</a
      >
    </p-message>
  `,
})
export class ActiveAppointmentsView {
  private readonly i18n = inject(I18nService);

  readonly refusal = input.required<ApiError>();
  readonly salonId = input.required<string>();
  readonly masterId = input.required<string>();

  private readonly named = computed(() => activeAppointments(this.refusal()));

  protected readonly sentence = computed(() => {
    const named = this.named();
    if (!named) {
      return this.i18n.errorMessage(this.refusal().code);
    }
    const locale = this.i18n.locale();
    return this.i18n.t('salonMaster.remove.hasAppointments', {
      count: countFormat(locale)(named.count),
      dates: nameDays(named.days, locale),
    });
  });

  protected readonly link = computed(() => [
    ...masterCardLink(this.masterId(), this.salonId()),
    'appointments',
  ]);
  /** None where no day is named: «Записи» then opens as it does by its tab. */
  protected readonly queryParams = computed(() => {
    const named = this.named();
    return named && toQueryParams(activeAppointmentsFilters(named.days));
  });
}
