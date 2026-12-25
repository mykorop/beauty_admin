import type { ApiError } from '../../core/api/api-error';
import type { I18nService } from '../../i18n/i18n.service';
import { shownName } from '../shown-name';
import { weekdayName } from '../weekday';
import { hoursRefusals } from './week-hours';

/** One sentence of a refusal, and the Майстер it is about when his own week stands in the way. */
export type WordedRefusal = { text: string; master?: { id: string; name: string } };

/**
 * A refusal about hours, rule by rule, in the administrator's language — the week editor and the
 * Відсутність form word the same domain law the same way. A refusal that names no rule falls back
 * to the general sentence of its code.
 */
export function wordHoursRefusals(i18n: I18nService, error: ApiError): WordedRefusal[] {
  const locale = i18n.locale();
  const worded = hoursRefusals(error).map((refusal): WordedRefusal => {
    const { key, dayOfWeek, masterId, masterName, masterHours, slot, bounds } = refusal;
    const day = dayOfWeek === undefined ? '' : weekdayName(locale, dayOfWeek);
    if (masterId === undefined) {
      // The day opens the sentence.
      const opening = day.charAt(0).toLocaleUpperCase(locale) + day.slice(1);
      return { text: i18n.t(key, { day: opening, slot, bounds }) };
    }
    const master = { id: masterId, name: shownName(masterName) };
    const when = masterHours ? `${day}, ${masterHours}` : day;
    return { text: i18n.t(key, { day: when, master: master.name }), master };
  });
  return worded.length > 0 ? worded : [{ text: i18n.errorMessage(error.code) }];
}
