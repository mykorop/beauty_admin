import { SALON_MODULES, type SalonAdministrator } from '../../core/api/salons.client';
import type { I18nService } from '../../i18n/i18n.service';

/**
 * What an Адміністратор may do in the Салон, in one line, worded as the business app words it for
 * the Власник (`describeGrant` there): the modules edited, those only seen, the client phones.
 */
export function administratorRightsLine(
  i18n: I18nService,
  { rights, clientPhones }: Pick<SalonAdministrator, 'rights' | 'clientPhones'>,
): string {
  const modulesAt = (level: 'view' | 'edit'): string =>
    SALON_MODULES.filter((module) => rights[module] === level)
      .map((module) => i18n.t(`administrators.rights.module.${module}`))
      .join(', ');
  const edited = modulesAt('edit');
  const seen = modulesAt('view');

  return [
    edited && i18n.t('administrators.rights.summary.edit', { modules: edited }),
    seen && i18n.t('administrators.rights.summary.view', { modules: seen }),
    !edited && !seen && i18n.t('administrators.rights.summary.none'),
    clientPhones && i18n.t('administrators.rights.clientPhones'),
  ]
    .filter(Boolean)
    .join(' · ');
}
