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

/** The price of a послуга or of a Копія as the tables print it: «1 250 MDL», «400 MDL / год». */
export function priceText(
  i18n: I18nService,
  { price, currency, priceUnit }: Pick<SalonService, 'price' | 'currency' | 'priceUnit'>,
): string {
  const amount = `${new Intl.NumberFormat(i18n.locale()).format(price)}\u00a0${currency}`;
  return priceUnit === 'PER_HOUR' ? `${amount} ${i18n.t('services.value.perHour')}` : amount;
}

/** The options for these services, in the order they are given in. */
export function serviceOptions(
  services: readonly SalonService[],
  i18n: I18nService,
): ServiceOption[] {
  return services.map((service) => {
    const name = shownName(service.name);
    const category = serviceCategoryLabel(i18n, service.category);
    const details = [
      ...(service.isActive ? [] : [i18n.t('services.active.no')]),
      category,
      i18n.t('services.value.minutes', { count: service.durationMinutes }),
      priceText(i18n, service),
    ].join(' · ');
    return { value: service.serviceId, name, category, details, label: `${name} · ${details}` };
  });
}
