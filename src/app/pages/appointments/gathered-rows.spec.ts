import type {
  AppointmentDetails,
  AppointmentsDay,
  VenueAppointment,
} from '../../core/api/appointments.client';
import { gatheredRows } from './gathered-rows';

const BUILT_AT = '2026-09-23T09:00:00.000Z';
const BEFORE = '2026-09-23T08:59:59.999Z';
const AFTER = '2026-09-23T09:00:01.000Z';

const at = (hour: string) => ({ startTime: `2026-09-23T${hour}:00:00Z` });

const row = (
  appointmentId: string,
  hour: string,
  overrides: Partial<VenueAppointment> = {},
): VenueAppointment => ({
  appointmentId,
  ...at(hour),
  endTime: '2026-09-23T20:00:00Z',
  status: 'BOOKED',
  clientName: 'Maria Client',
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  venueName: 'Beauty Lab',
  timezone: 'Europe/Chisinau',
  ...overrides,
});

const GATHERED = [row('a1', '06'), row('a2', '08'), row('a3', '10', { status: 'COMPLETED' })];

const day = (overrides: Partial<AppointmentsDay> = {}): AppointmentsDay => ({
  runId: 'run-1',
  date: '2026-09-23',
  builtAt: BUILT_AT,
  timeZone: 'Europe/Chisinau',
  scannedItems: 5000,
  items: GATHERED,
  ...overrides,
});

/** The Запис of that row as an action or a read has answered it, last changed after the gathering. */
const answered = (
  appointmentId: string,
  overrides: Partial<AppointmentDetails> = {},
): AppointmentDetails => ({
  ...GATHERED.find((gathered) => gathered.appointmentId === appointmentId)!,
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  updatedAt: AFTER,
  ...overrides,
});

const ids = (rows: VenueAppointment[]) => rows.map(({ appointmentId }) => appointmentId);

describe('gatheredRows', () => {
  it('are the rows as gathered while nothing has changed', () => {
    expect(gatheredRows(day(), [])).toEqual(GATHERED);
  });

  it('take a new status, and nothing else moves', () => {
    expect(gatheredRows(day(), [answered('a1', { status: 'NO_SHOW' })])).toEqual([
      row('a1', '06', { status: 'NO_SHOW' }),
      ...GATHERED.slice(1),
    ]);
  });

  it('take a new start, in the place it has in the day, and another day’s at the end', () => {
    const moved = gatheredRows(day(), [answered('a1', at('09'))]);
    expect(ids(moved)).toEqual(['a2', 'a1', 'a3']);
    expect(moved[1].startTime).toBe(at('09').startTime);

    const away = { startTime: '2026-09-25T06:00:00Z' };
    expect(ids(gatheredRows(day(), [answered('a1', away)]))).toEqual(['a2', 'a3', 'a1']);
  });

  it('take the changes in the order they were made, as the table has drawn them', () => {
    const rows = gatheredRows(day(), [
      answered('a1', at('10')),
      answered('a2', at('10')),
      answered('a1', { ...at('10'), status: 'CANCELLED' }),
    ]);

    expect(ids(rows)).toEqual(['a3', 'a1', 'a2']);
    expect(rows[1].status).toBe('CANCELLED');
  });

  describe('of a gathering', () => {
    const cancelled = (updatedAt: string | null) => [
      answered('a1', { status: 'CANCELLED', updatedAt }),
    ];

    for (const { when, updatedAt, status } of [
      { when: 'after it began to read', updatedAt: AFTER, status: 'CANCELLED' },
      { when: 'as it began to read', updatedAt: BUILT_AT, status: 'CANCELLED' },
      { when: 'before it began to read', updatedAt: BEFORE, status: 'BOOKED' },
      { when: 'at a time nobody recorded', updatedAt: null, status: 'BOOKED' },
    ] as const) {
      it(`say «${status}» of a Запис last changed ${when}`, () => {
        expect(gatheredRows(day(), cancelled(updatedAt))[0].status).toBe(status);
      });
    }
  });

  it('do not take in a Запис that was not gathered', () => {
    const other = answered('a1', { appointmentId: 'b1' });

    expect(gatheredRows(day(), [other])).toEqual(GATHERED);
  });
});
