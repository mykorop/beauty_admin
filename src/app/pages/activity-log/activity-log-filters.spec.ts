import { activityLogLink } from '../../shared/activity/activity-subject';
import {
  type ActivityLogFilters,
  activityPeriodNote,
  changeFilters,
  changeNote,
  isPeriodTooLong,
  NO_ACTIVITY_LOG_FILTERS,
  openPeriod,
  parseActivityLogFilters,
  takesTyped,
  toApiFilters,
  toQueryParams,
  type TypedFilter,
} from './activity-log-filters';

const params = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});
const filters = (overrides: Partial<ActivityLogFilters>): ActivityLogFilters => ({
  ...NO_ACTIVITY_LOG_FILTERS,
  ...overrides,
});

describe('parseActivityLogFilters', () => {
  it('reads an empty address as no filter at all', () => {
    expect(parseActivityLogFilters(params({}))).toEqual(NO_ACTIVITY_LOG_FILTERS);
  });

  it('reads the period from the address', () => {
    expect(parseActivityLogFilters(params({ from: '2026-09-01', to: '2026-09-21' }))).toEqual(
      filters({ from: '2026-09-01', to: '2026-09-21' }),
    );
  });

  it('keeps a period open on either side', () => {
    expect(parseActivityLogFilters(params({ from: '2026-09-01' }))).toEqual(filters({ from: '2026-09-01' }));
    expect(parseActivityLogFilters(params({ to: '2026-09-21' }))).toEqual(filters({ to: '2026-09-21' }));
  });

  it('keeps a one-day period', () => {
    expect(parseActivityLogFilters(params({ from: '2026-09-10', to: '2026-09-10' }))).toEqual(
      filters({ from: '2026-09-10', to: '2026-09-10' }),
    );
  });

  it('reads an end that is not a day as not set', () => {
    expect(parseActivityLogFilters(params({ from: '01.09.2026', to: '2026-02-31' }))).toEqual(
      NO_ACTIVITY_LOG_FILTERS,
    );
    expect(parseActivityLogFilters(params({ from: '2026-09-01', to: 'yesterday' }))).toEqual(
      filters({ from: '2026-09-01' }),
    );
  });

  it('reads a period that ends before it starts as no period at all', () => {
    expect(parseActivityLogFilters(params({ from: '2026-09-10', to: '2026-09-01', role: 'client' }))).toEqual(
      filters({ role: 'client' }),
    );
  });

  it('reads every filter from the address', () => {
    expect(
      parseActivityLogFilters(
        params({
          account: 'ana@example.com',
          place: 'salon-2',
          role: 'salon_admin',
          outcome: 'rejected',
          service: 'client-api',
          route: 'PATCH /client/appointments/{appointmentId}/cancel',
        }),
      ),
    ).toEqual(
      filters({
        account: 'ana@example.com',
        place: 'salon-2',
        role: 'salon_admin',
        outcome: 'rejected',
        service: 'client-api',
        route: 'PATCH /client/appointments/{appointmentId}/cancel',
      }),
    );
  });

  it('reads the Cognito actions and nobody signed in as filters too', () => {
    expect(parseActivityLogFilters(params({ role: 'anonymous', service: 'cognito', route: 'auth.code-sent' }))).toEqual(
      filters({ role: 'anonymous', service: 'cognito', route: 'auth.code-sent' }),
    );
  });

  it('takes an email as long as an address can be, and an id as long as the backend takes one', () => {
    const email = `${'a'.repeat(200)}@example.com`;

    expect(parseActivityLogFilters(params({ account: email })).account).toBe(email);
    expect(parseActivityLogFilters(params({ account: 'x'.repeat(129) })).account).toBeNull();
    expect(parseActivityLogFilters(params({ account: `${'a'.repeat(250)}@example.com` })).account).toBeNull();
  });

  it('trims an account and a Місце', () => {
    expect(parseActivityLogFilters(params({ account: '  client-sub-1 ', place: ' nina ' }))).toEqual(
      filters({ account: 'client-sub-1', place: 'nina' }),
    );
  });

  it('reads a value the filter does not have as not set', () => {
    expect(
      parseActivityLogFilters(
        params({
          account: 'two words',
          place: 'x'.repeat(129),
          role: 'owner',
          outcome: 'denied',
          service: 'search-api',
          route: 'cancel everything',
        }),
      ),
    ).toEqual(NO_ACTIVITY_LOG_FILTERS);
    expect(parseActivityLogFilters(params({ account: '   ', place: '', route: '' }))).toEqual(
      NO_ACTIVITY_LOG_FILTERS,
    );
  });

  it('ignores parameters that are not its own', () => {
    expect(parseActivityLogFilters(params({ targetType: 'salon', cursor: 'abc' }))).toEqual(
      NO_ACTIVITY_LOG_FILTERS,
    );
  });
});

describe('activityPeriodNote', () => {
  it('names both dates of a period that ends before it starts', () => {
    expect(activityPeriodNote(params({ from: '2026-09-10', to: '2026-09-01' }))).toEqual({
      kind: 'bothLeftOut',
      from: '2026-09-10',
      to: '2026-09-01',
    });
  });

  it('has nothing to say of a period read as asked', () => {
    expect(activityPeriodNote(params({ from: '2026-09-01', to: '2026-09-01' }))).toBeNull();
    expect(activityPeriodNote(params({ from: '2026-09-10' }))).toBeNull();
    expect(activityPeriodNote(params({}))).toBeNull();
  });
});

describe('changeFilters', () => {
  it('sets one end and keeps the other', () => {
    expect(changeFilters(filters({ from: '2026-09-01' }), { to: '2026-09-21' })).toEqual(
      filters({ from: '2026-09-01', to: '2026-09-21' }),
    );
    expect(changeFilters(filters({ from: '2026-09-01', to: '2026-09-21' }), { from: null })).toEqual(
      filters({ to: '2026-09-21' }),
    );
  });

  it('drops the other end rather than write a period that ends before it starts', () => {
    expect(changeFilters(filters({ from: '2026-09-10', to: '2026-09-21' }), { to: '2026-09-01' })).toEqual(
      filters({ to: '2026-09-01' }),
    );
    expect(changeFilters(filters({ from: '2026-09-01', to: '2026-09-10' }), { from: '2026-09-21' })).toEqual(
      filters({ from: '2026-09-21' }),
    );
  });

  it('reads a cleared input as not set', () => {
    expect(changeFilters(filters({ from: '2026-09-01', account: 'client-sub-1' }), { from: '', account: '' })).toEqual(
      NO_ACTIVITY_LOG_FILTERS,
    );
  });

  it('keeps the other filters as they are', () => {
    const current = filters({ from: '2026-09-01', role: 'client', route: 'POST /client/appointments' });

    expect(changeFilters(current, { outcome: 'failed' })).toEqual({ ...current, outcome: 'failed' });
    expect(changeFilters(current, { role: null })).toEqual({ ...current, role: null });
  });

  it('keeps what was typed as the address would read it back', () => {
    expect(changeFilters(NO_ACTIVITY_LOG_FILTERS, { account: ' Ana@Example.com ' })).toEqual(
      filters({ account: 'Ana@Example.com' }),
    );
    expect(changeFilters(filters({ place: 'salon-2' }), { place: 'two words' })).toEqual(NO_ACTIVITY_LOG_FILTERS);
  });
});

describe('changeNote', () => {
  const current = filters({ from: '2026-09-10', to: '2026-09-21' });

  it('names the end a typed one went past', () => {
    expect(changeNote(current, { to: '2026-09-01' })).toEqual({
      kind: 'startLeftOut',
      from: '2026-09-10',
    });
    expect(changeNote(current, { from: '2026-09-22' })).toEqual({
      kind: 'endLeftOut',
      to: '2026-09-21',
    });
  });

  it('has nothing to say of any other change', () => {
    expect(changeNote(current, { to: '2026-09-10' })).toBeNull();
    expect(changeNote(current, { from: '' })).toBeNull();
    expect(changeNote(current, { role: 'client' })).toBeNull();
    expect(changeNote(filters({ from: '2026-09-10' }), { to: '2026-09-21' })).toBeNull();
  });
});

describe('takesTyped', () => {
  const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  // Cognito's ids have the shape of a UUID and break its rules.
  const COGNITO_ID = 'f3c4a8e2-00d1-7025-1b9f-8e2d4c6a0b13';
  const takes = (name: TypedFilter, typed: string) =>
    takesTyped(NO_ACTIVITY_LOG_FILTERS, name, typed);

  it('takes an id in either field, spaces around it included', () => {
    for (const id of [ID, COGNITO_ID, ID.toUpperCase(), `  ${ID} `]) {
      expect(takes('account', id)).withContext(id).toBeTrue();
      expect(takes('place', id)).withContext(id).toBeTrue();
    }
  });

  it('takes an email for an account alone', () => {
    expect(takes('account', ' Ana@Example.com ')).toBeTrue();
    expect(takes('place', 'ana@example.com')).toBeFalse();
    expect(takes('account', 'ana rusu@example.com')).toBeFalse();
    expect(takes('account', `${'a'.repeat(250)}@example.com`)).toBeFalse();
  });

  it('refuses a name, in one word or two and in any alphabet', () => {
    for (const typed of ['Мілана Шостак', 'Шостак', 'Popescu', 'salon-2', ID.slice(1), `${ID}0`]) {
      expect(takes('account', typed)).withContext(typed).toBeFalse();
      expect(takes('place', typed)).withContext(typed).toBeFalse();
    }
  });

  it('takes an emptied field', () => {
    expect(takes('account', '')).toBeTrue();
    expect(takes('place', '   ')).toBeTrue();
  });

  it('takes back the id a link brought, whatever its shape', () => {
    const linked = filters({ account: 'client-sub-1', place: 'salon-2' });

    expect(takesTyped(linked, 'account', ' client-sub-1 ')).toBeTrue();
    expect(takesTyped(linked, 'place', 'salon-2')).toBeTrue();
    expect(takesTyped(linked, 'account', 'salon-2')).toBeFalse();
  });
});

describe('openPeriod', () => {
  it('is today when nothing names a period', () => {
    expect(openPeriod(NO_ACTIVITY_LOG_FILTERS)).toBe('today');
    expect(openPeriod(filters({ role: 'client', outcome: 'failed' }))).toBe('today');
  });

  it('is all that is kept for an account or a Місце', () => {
    expect(openPeriod(filters({ account: 'client-sub-1' }))).toBe('kept');
    expect(openPeriod(filters({ place: 'salon-2', outcome: 'failed' }))).toBe('kept');
  });

  it('is none once either end of a period is set', () => {
    expect(openPeriod(filters({ from: '2026-09-01' }))).toBeNull();
    expect(openPeriod(filters({ to: '2026-09-21', account: 'client-sub-1' }))).toBeNull();
  });
});

describe('isPeriodTooLong', () => {
  const tooLong = (overrides: Partial<ActivityLogFilters>) =>
    isPeriodTooLong(filters(overrides), '2026-12-24');

  it('lets 31 days be asked for, both ends counted, and not 32', () => {
    expect(tooLong({ from: '2026-11-01', to: '2026-12-01' })).toBeFalse();
    expect(tooLong({ from: '2026-11-01', to: '2026-12-02' })).toBeTrue();
  });

  it('counts a lone start up to today', () => {
    expect(tooLong({ from: '2026-11-24' })).toBeFalse();
    expect(tooLong({ from: '2026-11-23' })).toBeTrue();
  });

  it('counts a lone end back to the oldest day kept', () => {
    // 90 days before today is 25 September.
    expect(tooLong({ to: '2026-10-25' })).toBeFalse();
    expect(tooLong({ to: '2026-10-26' })).toBeTrue();
    expect(tooLong({ to: '2026-12-17' })).toBeTrue();
  });

  it('counts neither the days after today nor those no longer kept', () => {
    expect(tooLong({ from: '2026-11-24', to: '2027-03-01' })).toBeFalse();
    expect(tooLong({ from: '2026-01-01', to: '2026-10-25' })).toBeFalse();
    expect(tooLong({ from: '2026-01-01', to: '2026-10-26' })).toBeTrue();
  });

  it('lets a period with no day to read be asked for', () => {
    expect(tooLong({ from: '2026-01-01', to: '2026-06-30' })).toBeFalse();
    expect(tooLong({ to: '2026-06-30' })).toBeFalse();
    expect(tooLong({ from: '2027-03-01' })).toBeFalse();
  });

  it('is never so for today, the period with no end set', () => {
    expect(tooLong({})).toBeFalse();
    expect(tooLong({ role: 'client' })).toBeFalse();
  });

  it('is never so for an account or a Місце, and no other filter changes it', () => {
    expect(tooLong({ from: '2026-01-01', account: 'client-sub-1' })).toBeFalse();
    expect(tooLong({ to: '2026-12-17', place: 'salon-2' })).toBeFalse();
    expect(
      tooLong({
        from: '2026-01-01',
        role: 'client',
        outcome: 'failed',
        service: 'client-api',
        route: 'POST /client/appointments',
      }),
    ).toBeTrue();
  });
});

describe('toQueryParams', () => {
  it('writes unset filters as null so the router removes them', () => {
    expect(toQueryParams(filters({ from: '2026-09-01' }))).toEqual({
      from: '2026-09-01',
      to: null,
      account: null,
      place: null,
      role: null,
      outcome: null,
      service: null,
      route: null,
    });
  });

  it('round-trips through parse', () => {
    const state = filters({
      from: '2026-09-01',
      to: '2026-09-21',
      account: 'ana@example.com',
      place: 'salon-2',
      role: 'anonymous',
      outcome: 'failed',
      service: 'master-api',
      route: 'PUT /master/hours',
    });
    const written = toQueryParams(state);
    expect(parseActivityLogFilters({ get: (name) => written[name] ?? null })).toEqual(state);
  });
});

describe('toApiFilters', () => {
  it('asks for nothing without a filter, so the backend serves today', () => {
    expect(toApiFilters(NO_ACTIVITY_LOG_FILTERS)).toEqual({});
  });

  it('turns the days into instants on the platform’s clock, the last day included in full', () => {
    expect(toApiFilters(filters({ from: '2026-09-01', to: '2026-09-21' }))).toEqual({
      from: '2026-08-31T21:00:00.000Z',
      to: '2026-09-21T21:00:00.000Z',
    });
  });

  it('crosses a month end and the change of clocks', () => {
    expect(toApiFilters(filters({ to: '2026-09-30' }))).toEqual({ to: '2026-09-30T21:00:00.000Z' });
    expect(toApiFilters(filters({ from: '2026-10-26' }))).toEqual({ from: '2026-10-25T22:00:00.000Z' });
  });

  it('asks for an account by its email when it is one, and by its id otherwise', () => {
    expect(toApiFilters(filters({ account: 'ana@example.com' }))).toEqual({ account: 'ana@example.com' });
    expect(toApiFilters(filters({ account: 'client-sub-1' }))).toEqual({ actorId: 'client-sub-1' });
  });

  it('passes the Місце and the rest as the backend names them', () => {
    expect(
      toApiFilters(
        filters({
          place: 'salon-2',
          role: 'anonymous',
          outcome: 'rejected',
          service: 'client-api',
          route: 'POST /client/appointments',
        }),
      ),
    ).toEqual({
      placeId: 'salon-2',
      role: 'anonymous',
      outcome: 'rejected',
      service: 'client-api',
      route: 'POST /client/appointments',
    });
  });
});

describe('the screen opened from a card’s «Активність»', () => {
  const opened = (queryParams: Record<string, string>) =>
    parseActivityLogFilters({ get: (name) => queryParams[name] ?? null });

  it('reads the account the tab showed, asks for it by its id, and reads it whole', () => {
    const shown = opened(activityLogLink({ kind: 'account', id: 'm1' }).queryParams);
    expect(shown).toEqual(filters({ account: 'm1' }));
    expect(toApiFilters(shown)).toEqual({ actorId: 'm1' });
    expect(openPeriod(shown)).toBe('kept');
  });

  it('reads the Місце the tab showed, asks for it, and reads it whole', () => {
    const shown = opened(activityLogLink({ kind: 'place', id: 's1' }).queryParams);
    expect(shown).toEqual(filters({ place: 's1' }));
    expect(toApiFilters(shown)).toEqual({ placeId: 's1' });
    expect(openPeriod(shown)).toBe('kept');
  });
});
