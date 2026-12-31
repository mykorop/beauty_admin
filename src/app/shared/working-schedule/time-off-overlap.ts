import { ApiError, TIME_OFF_OVERLAPS_CODE } from '../../core/api/api-error';
import type { TimeOffGroup } from '../../core/api/master-schedule.model';
import type { I18nService } from '../../i18n/i18n.service';
import { formatPeriod, timeOffHours, timeOffTypeKey } from './time-off';

/** The Відсутності that stand on the dates of a new one, and the dates they share with it. */
export type TimeOffOverlap = { dates: string[]; timeOff: TimeOffGroup[] };

/**
 * What a new Відсутність would replace, when that is why it was refused. The same request confirms
 * it with the `groupId` of each one named here (`replaceGroupIds`), so that one filed in the
 * meantime is asked about too.
 */
export function timeOffOverlap(error: unknown): TimeOffOverlap | null {
  if (!(error instanceof ApiError) || error.code !== TIME_OFF_OVERLAPS_CODE) {
    return null;
  }
  const details = error.details as Partial<TimeOffOverlap> | undefined;
  return { dates: details?.dates ?? [], timeOff: details?.timeOff ?? [] };
}

/**
 * Відсутності in one line, each by its type, its hours and its period: «Особливі години
 * 06:00 – 09:00, 5 січ. 2027 р». It goes at the end of a sentence, which brings its own full stop:
 * the one that a date ends with in some languages is left out.
 */
export function nameAbsences(i18n: I18nService, absences: readonly TimeOffGroup[]): string {
  return absences
    .map((absence) => {
      const kind = [i18n.t(timeOffTypeKey(absence)), timeOffHours(absence)].filter(Boolean);
      return `${kind.join(' ')}, ${formatPeriod(absence.fromDate, absence.toDate, i18n.locale())}`;
    })
    .join('; ')
    .replace(/\.$/, '');
}
