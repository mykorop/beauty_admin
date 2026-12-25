import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AuditEntry } from '../../core/api/audit.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { profileCardLink } from '../profile-card-link';
import { shownName } from '../shown-name';

/**
 * The Салон a Журнал дій entry about a Майстер was made in, named by its id where the backend has no
 * name for it. `null` for an entry whose answer does not carry the name at all: of a Незалежний
 * майстер, of any other target, and of a backend older than the name.
 */
export const auditSalonOf = ({
  salonId,
  salonName,
}: Pick<AuditEntry, 'salonId' | 'salonName'>): { name: string; link: string[] } | null =>
  salonId && salonName !== undefined
    ? { name: shownName(salonName, salonId), link: profileCardLink('salon', salonId) }
    : null;

/**
 * What kind of target a Журнал дій entry is about and, for a Майстер changed inside a Салон, which
 * one, with a link to its card: his name reads the same there and as a Незалежний майстер. Shared by
 * the «Журнал дій» screen and the «Історія» tab of a card, so the two cannot word it differently.
 */
@Component({
  selector: 'app-audit-target-kind',
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    {{ kind() }}
    @if (salon(); as salon) {
      ·
      <a
        class="font-medium text-accent hover:underline"
        data-testid="audit-salon"
        [routerLink]="salon.link"
        >{{ 'audit.inSalon' | t: { name: salon.name } }}</a
      >
    }
  `,
})
export class AuditTargetKind {
  private readonly i18n = inject(I18nService);

  readonly entry = input.required<Pick<AuditEntry, 'targetType' | 'salonId' | 'salonName'>>();

  protected readonly kind = computed(() => {
    const { targetType } = this.entry();
    return this.i18n.optional(`audit.targetType.${targetType}`) ?? targetType;
  });

  protected readonly salon = computed(() => auditSalonOf(this.entry()));
}
