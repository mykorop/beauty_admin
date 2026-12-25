import type { SalonService } from '../../core/api/salon-services.client';
import type { I18nService } from '../../i18n/i18n.service';
import { serviceCategoryLabel } from '../../shared/service-category';
import { shownName } from '../../shared/shown-name';

/** A послуга of the Каталог as the form of a new Копія offers it. */
export type ServiceOption = {
  value: string;
  /** The first line of the option, and what the closed field shows. */
  name: string;
  /** In the panel's language: the search looks in it beside the name. */
  category: string;
  /**
   * The line under the name: what tells two of one name apart. The closed field leaves it to the
   * tooltip and a screen reader.
   */
  details: string;
  /** Both lines as one: the name a screen reader says. */
  label: string;
};

/** The options for these services, in the order they are given in. */
export function serviceOptions(
  services: readonly SalonService[],
  i18n: I18nService,
): ServiceOption[] {
  const format = new Intl.NumberFormat(i18n.locale());
  return services.map((service) => {
    const name = shownName(service.name);
    const category = serviceCategoryLabel(i18n, service.category);
    const price = `${format.format(service.price)}\u00a0${service.currency}`;
    const details = [
      ...(service.isActive ? [] : [i18n.t('services.active.no')]),
      category,
      i18n.t('services.value.minutes', { count: service.durationMinutes }),
      service.priceUnit === 'PER_HOUR' ? `${price} ${i18n.t('services.value.perHour')}` : price,
    ].join(' · ');
    return { value: service.serviceId, name, category, details, label: `${name} · ${details}` };
  });
}
