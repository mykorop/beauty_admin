import { ATTENTION_FLAGS, type AttentionFlag } from '../../core/api/stats.client';
import { oneOf } from '../../shared/one-of';
import { STATS_PERIODS, type StatsPeriod } from './detailed-stats-view';

export const GROWTH_STEPS = ['day', 'week'] as const;
export type GrowthStep = (typeof GROWTH_STEPS)[number];

/** What is chosen in the Детальна статистика, as the address holds it. */
export type StatsChoice = {
  period: StatsPeriod;
  step: GrowthStep;
  /** The filters of «Потребують уваги»; none chosen shows everyone. */
  attention: readonly AttentionFlag[];
};

/** What the bare address shows. */
export const DEFAULT_STATS_CHOICE: StatsChoice = { period: '90', step: 'day', attention: [] };

type ParamReader = { get(name: string): string | null };

/**
 * The flags `chosen` names, without what is none of them, and in the order of `ATTENTION_FLAGS`
 * whatever theirs was: one choice has one address.
 */
const knownFlags = (chosen: readonly string[]): AttentionFlag[] =>
  ATTENTION_FLAGS.filter((flag) => chosen.includes(flag));

/** Anything a hand-edited address got wrong reads as "not set" rather than as a refusal. */
export function parseStatsChoice(params: ParamReader): StatsChoice {
  return {
    period: oneOf(STATS_PERIODS, params.get('period')) ?? DEFAULT_STATS_CHOICE.period,
    step: oneOf(GROWTH_STEPS, params.get('step')) ?? DEFAULT_STATS_CHOICE.step,
    attention: knownFlags(params.get('attention')?.split(',') ?? []),
  };
}

/** `null` makes the router drop the parameter, so the defaults keep a bare address. */
export function toQueryParams({
  period,
  step,
  attention,
}: StatsChoice): Record<keyof StatsChoice, string | null> {
  return {
    period: period === DEFAULT_STATS_CHOICE.period ? null : period,
    step: step === DEFAULT_STATS_CHOICE.step ? null : step,
    attention: knownFlags(attention).join(',') || null,
  };
}
