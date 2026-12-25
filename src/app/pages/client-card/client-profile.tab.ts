import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18nService } from '../../i18n/i18n.service';
import { appLanguageLabel } from '../../i18n/language.model';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { clientName } from '../../shared/client-name';
import { cardDates, loadedCard } from '../../shared/profile-card/loaded-card';
import { ShownNamePipe } from '../../shared/shown-name';
import { CLIENT_CARD } from './client-card';

/**
 * Профіль of the Клієнт — **read only, and there is no edit button anywhere on it**. The backend
 * has no endpoint behind one either: the panel looks a person up to answer a support request, and
 * changing someone else's personal data is not the platform's to do.
 *
 * Dates are the platform's clock, not the browser's: a Клієнт belongs to no venue.
 */
@Component({
  selector: 'app-client-profile-tab',
  imports: [ShownNamePipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let client = profile();
    <dl class="profile-fields">
      <dt class="text-muted">{{ 'client.field.name' | t }}</dt>
      <dd data-testid="field-name">{{ name() | shownName }}</dd>

      <dt class="text-muted">{{ 'client.field.email' | t }}</dt>
      <dd data-testid="field-email">{{ client.email || '—' }}</dd>

      <dt class="text-muted">{{ 'client.field.phone' | t }}</dt>
      <dd data-testid="field-phone">{{ client.phone || '—' }}</dd>

      <dt class="text-muted">{{ 'client.field.language' | t }}</dt>
      <dd data-testid="field-language">{{ language() }}</dd>

      <dt class="text-muted">{{ 'client.field.registeredAt' | t }}</dt>
      <dd data-testid="field-createdAt">{{ createdAt() }}</dd>

      @if (client.blockedAt) {
        <dt class="text-muted">{{ 'client.field.blockedAt' | t }}</dt>
        <dd data-testid="field-blockedAt">{{ blockedAt() }}</dd>

        <dt class="text-muted">{{ 'client.field.blockedReason' | t }}</dt>
        <dd data-testid="field-blockedReason">{{ client.blockedReason || '—' }}</dd>
      }
    </dl>
    <p class="mt-2 max-w-4xl text-xs text-muted" data-testid="client-readonly">
      {{ 'client.readonly' | t }}
    </p>
  `,
})
export class ClientProfileTab {
  private readonly i18n = inject(I18nService);
  private readonly dates = cardDates();
  protected readonly profile = loadedCard(CLIENT_CARD).profile;

  protected readonly name = computed(() =>
    clientName(this.i18n, this.profile().name, this.profile().status === 'deleted'),
  );
  protected readonly language = computed(() => appLanguageLabel(this.profile().language));
  protected readonly createdAt = computed(() => this.dates.dateTime(this.profile().createdAt));
  protected readonly blockedAt = computed(() => this.dates.dateTime(this.profile().blockedAt));
}
