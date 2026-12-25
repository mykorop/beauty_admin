/**
 * A percentage (35.5, not 0.355) as the panel's language writes it: «35,5%» in uk, «35,5 %» with
 * U+00A0 in ru and ro. Nothing is rounded: a Комісія may have any number of digits.
 */
export function formatPercent(locale: string, percent: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'percent',
    maximumFractionDigits: 20,
  }).format(percent);
}
