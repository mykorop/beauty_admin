import {
  DEFAULT_STATS_CHOICE,
  parseStatsChoice,
  type StatsChoice,
  toQueryParams,
} from './detailed-stats-choice';

const params = (values: Record<string, string | null>) => ({
  get: (name: string) => values[name] ?? null,
});
const choice = (overrides: Partial<StatsChoice>): StatsChoice => ({
  ...DEFAULT_STATS_CHOICE,
  ...overrides,
});

describe('parseStatsChoice', () => {
  it('reads a bare address as 90 days, by day, everyone', () => {
    expect(parseStatsChoice(params({}))).toEqual({ period: '90', step: 'day', attention: [] });
  });

  it('reads the period, the step and the filters from the address', () => {
    expect(
      parseStatsChoice(
        params({ period: '30', step: 'week', attention: 'noServices,inDeletedSalon' }),
      ),
    ).toEqual({ period: '30', step: 'week', attention: ['noServices', 'inDeletedSalon'] });
  });

  it('reads what a hand-edited address got wrong as not set, each value on its own', () => {
    expect(
      parseStatsChoice(params({ period: '31', step: 'month', attention: 'asleep,,noservices' })),
    ).toEqual(DEFAULT_STATS_CHOICE);
    expect(
      parseStatsChoice(params({ period: 'all', step: '', attention: 'asleep,noSchedule' })),
    ).toEqual(choice({ period: 'all', attention: ['noSchedule'] }));
  });
});

describe('toQueryParams', () => {
  it('writes the defaults as null so the router leaves them out', () => {
    expect(toQueryParams(DEFAULT_STATS_CHOICE)).toEqual({
      period: null,
      step: null,
      attention: null,
    });
  });

  it('writes the same filters the same way, whichever was pressed first', () => {
    const written = (attention: StatsChoice['attention']) =>
      toQueryParams(choice({ attention })).attention;
    expect(written(['inDeletedSalon', 'noServices'])).toBe('noServices,inDeletedSalon');
    expect(written(['noServices', 'inDeletedSalon'])).toBe('noServices,inDeletedSalon');
  });

  it('round-trips through parse', () => {
    const state = choice({ period: '365', step: 'week', attention: ['noRecentAppointments'] });
    expect(parseStatsChoice(params(toQueryParams(state)))).toEqual(state);
  });
});
