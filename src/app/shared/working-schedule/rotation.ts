import type { SchedulePattern } from '../../core/api/master-schedule.model';
import { MAX_CYCLE_LENGTH, MIN_CYCLE_LENGTH } from '../field-limits';

/**
 * `working[n]` — whether day `n + 1` of the cycle is worked; it may be longer than the cycle. The
 * length is `null` while its field is empty or holds no whole number.
 */
export type RotationFormValue = {
  anchorDate: string;
  cycleLength: number | null;
  working: boolean[];
};

/** A master without a Ротація opens on the commonest one: «2 через 2», counted from today. */
export function toRotationForm(
  stored: SchedulePattern | null,
  todayDate: string,
): RotationFormValue {
  const pattern = stored ?? { anchorDate: todayDate, cycleLength: 4, workingOffsets: [0, 1] };
  return {
    anchorDate: pattern.anchorDate,
    cycleLength: pattern.cycleLength,
    working: Array.from({ length: pattern.cycleLength }, (_, offset) =>
      pattern.workingOffsets.includes(offset),
    ),
  };
}

/** Whether the form holds another cycle than it opened on. A day marked past its length is none. */
export function changesRotation(opened: RotationFormValue, typed: RotationFormValue): boolean {
  return (
    typed.anchorDate !== opened.anchorDate ||
    typed.cycleLength !== opened.cycleLength ||
    opened.working.some((worked, offset) => worked !== typed.working[offset])
  );
}

export type RotationField = keyof RotationFormValue;

const isCycleLength = (length: number | null): length is number =>
  length !== null &&
  Number.isInteger(length) &&
  length >= MIN_CYCLE_LENGTH &&
  length <= MAX_CYCLE_LENGTH;

const workingOffsetsOf = (cycleLength: number, working: readonly boolean[]): number[] =>
  working.slice(0, cycleLength).flatMap((worked, offset) => (worked ? [offset] : []));

/**
 * The fields that break a rule of the domain: a cycle counts from a date, takes 2–14 days, and has
 * at least one day worked and at least one day off. While its length is wrong there are no days to
 * judge yet.
 */
export function rotationIssues({
  anchorDate,
  cycleLength,
  working,
}: RotationFormValue): RotationField[] {
  const issues: RotationField[] = anchorDate ? [] : ['anchorDate'];
  if (!isCycleLength(cycleLength)) {
    return [...issues, 'cycleLength'];
  }
  const worked = workingOffsetsOf(cycleLength, working).length;
  return worked === 0 || worked === cycleLength ? [...issues, 'working'] : issues;
}

/** The Ротація the form describes, or `null` while a field of it breaks a rule. */
export function buildRotation(value: RotationFormValue): SchedulePattern | null {
  const { anchorDate, cycleLength, working } = value;
  return cycleLength === null || rotationIssues(value).length > 0
    ? null
    : { anchorDate, cycleLength, workingOffsets: workingOffsetsOf(cycleLength, working) };
}
