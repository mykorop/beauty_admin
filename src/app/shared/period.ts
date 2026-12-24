import { parseCalendarDay } from './calendar-day';

/** A period as a filter holds it: calendar days, both inclusive; either end may stand open. */
export type Period = { from: string | null; to: string | null };

/** What became of a period that is not shown as it was asked for. */
export type PeriodNote =
  // The end was trimmed or replaced: `to` is the day shown instead, `from` the start shown.
  | { kind: 'tooLong'; to: string }
  | { kind: 'reversed'; from: string; to: string }
  // The dates named were left out.
  | { kind: 'endLeftOut'; to: string }
  | { kind: 'startLeftOut'; from: string }
  | { kind: 'bothLeftOut'; from: string; to: string };

type ParamReader = { get(name: string): string | null };

/** The period an address names; an end that is not a day reads as not set. */
export function askedPeriod(params: ParamReader): Period {
  return { from: parseCalendarDay(params.get('from')), to: parseCalendarDay(params.get('to')) };
}

/** Whether the period ends before it starts. */
export const isReversed = (period: Period): period is { from: string; to: string } =>
  period.from !== null && period.to !== null && period.to < period.from;

/** The period to read a feed by: an end before the start is left out. */
export function readPeriod(params: ParamReader): Period {
  const asked = askedPeriod(params);
  return isReversed(asked) ? { from: asked.from, to: null } : asked;
}

/** What `readPeriod` left out, for the screen to say. */
export function readPeriodNote(params: ParamReader): PeriodNote | null {
  const asked = askedPeriod(params);
  return isReversed(asked) ? { kind: 'endLeftOut', to: asked.to } : null;
}
