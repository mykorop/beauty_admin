import { ApiError } from '../../core/api/api-error';
import { activeAppointments, activeAppointmentsFilters, nameDays } from './active-appointments';

const refusal = (details?: unknown): ApiError =>
  new ApiError('MASTER_HAS_ACTIVE_APPOINTMENTS', 'x', 409, details);

/** The refusal over Записи of a Салон in Chișinău that start at `starts`, all of them listed. */
const over = (...starts: string[]): ApiError =>
  refusal({
    appointmentCount: starts.length,
    appointments: starts.map((startAtUtc) => ({ startAtUtc })),
    timezone: 'Europe/Chisinau',
  });

describe('activeAppointments', () => {
  it('names each day once, soonest first', () => {
    const refused = over('2027-03-10T08:00:00Z', '2027-03-10T12:00:00Z', '2027-03-12T08:00:00Z');

    expect(activeAppointments(refused)).toEqual({ count: 3, days: ['2027-03-10', '2027-03-12'] });
  });

  it('takes the days on the clock of the Салон', () => {
    // 00:30 in Chișinău, in winter and in summer.
    const refused = over('2027-03-09T22:30:00Z', '2027-06-30T21:30:00Z');

    expect(activeAppointments(refused)?.days).toEqual(['2027-03-10', '2027-07-01']);
  });

  it('counts every Запис, not only the ones the capped list carries', () => {
    const refused = refusal({
      appointmentCount: 64,
      appointments: Array.from({ length: 50 }, () => ({ startAtUtc: '2027-03-10T08:00:00Z' })),
      timezone: 'Europe/Chisinau',
    });

    expect(activeAppointments(refused)).toEqual({ count: 64, days: ['2027-03-10'] });
  });

  it('is nothing where the refusal names no day', () => {
    const counted = { appointmentCount: 1, timezone: 'Europe/Chisinau' };

    expect(activeAppointments(refusal())).toBeNull();
    expect(activeAppointments(refusal({}))).toBeNull();
    expect(activeAppointments(refusal(counted))).toBeNull();
    // Counted, though its start cannot be read.
    expect(activeAppointments(refusal({ ...counted, appointments: [] }))).toBeNull();
    expect(
      activeAppointments(refusal({ ...counted, appointments: [{ startAtUtc: '' }] })),
    ).toBeNull();
    // Without the clock of the Салон a day would be a guess.
    expect(
      activeAppointments(
        refusal({ appointmentCount: 1, appointments: [{ startAtUtc: '2027-03-10T08:00:00Z' }] }),
      ),
    ).toBeNull();
  });
});

describe('activeAppointmentsFilters', () => {
  it('opens «Записи» on the booked ones, from the first day to the last', () => {
    expect(activeAppointmentsFilters(['2027-03-10', '2027-03-12', '2027-04-02'])).toEqual({
      from: '2027-03-10',
      to: '2027-04-02',
      status: 'BOOKED',
      masterId: null,
    });
  });

  it('ends on the last day the backend answers, when they are spread wider', () => {
    const until = (last: string) => activeAppointmentsFilters(['2027-01-01', last]).to;

    expect(until('2027-04-02')).toBe('2027-04-02');
    expect(until('2027-04-03')).toBe('2027-04-02');
    expect(until('2027-12-20')).toBe('2027-04-02');
  });
});

describe('nameDays', () => {
  const DAYS = ['2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14', '2027-03-15'];

  it('names up to five days in words', () => {
    expect(nameDays(DAYS.slice(0, 1), 'uk')).toBe('10 бер. 2027 р.');
    expect(nameDays(DAYS.slice(0, 5), 'ro')).toBe(
      '10 mar. 2027, 11 mar. 2027, 12 mar. 2027, 13 mar. 2027, 14 mar. 2027',
    );
  });

  it('says that there are more', () => {
    expect(nameDays(DAYS, 'ro')).toBe(
      '10 mar. 2027, 11 mar. 2027, 12 mar. 2027, 13 mar. 2027, 14 mar. 2027, …',
    );
  });
});
