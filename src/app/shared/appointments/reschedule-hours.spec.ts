import { ApiError } from '../../core/api/api-error';
import type {
  AppointmentDetails,
  AvailableSlot,
  SlotStatus,
} from '../../core/api/appointments.client';
import { hourState, noHoursAfter, visitMinutes } from './reschedule-hours';

describe('hourState', () => {
  const slot = (startAtUtc: string, status: SlotStatus = 'available'): AvailableSlot => ({
    date: '2026-09-25',
    localTime: '09:00',
    startAtUtc,
    utcOffset: '+03:00',
    status,
  });

  it('is what the backend says of an hour the Запис does not stand on', () => {
    for (const status of ['available', 'booked', 'too_short'] as const) {
      expect(hourState(slot('2026-09-25T06:15:00Z', status), '2026-09-25T06:00:00Z')).toBe(status);
    }
  });

  it('is «now» for the hour the Запис stands on, however either instant is written', () => {
    for (const startTime of [
      '2026-09-25T06:00:00Z',
      '2026-09-25T06:00:00.000Z',
      '2026-09-25T09:00:00+03:00',
    ]) {
      expect(hourState(slot('2026-09-25T06:00:00Z'), startTime))
        .withContext(startTime)
        .toBe('now');
    }
    // Two Записи of one hour: this one still cannot be moved to where it is.
    expect(hourState(slot('2026-09-25T06:00:00Z', 'booked'), '2026-09-25T06:00:00Z')).toBe('now');
  });

  it('marks no hour for a Запис whose start is not a date', () => {
    expect(hourState(slot('2026-09-25T06:00:00Z'), '')).toBe('available');
  });
});

describe('visitMinutes', () => {
  const visit = (totalDurationMinutes: number, ...lengths: number[]) =>
    visitMinutes({
      totalDurationMinutes,
      services: lengths.map((durationMinutes) => ({ durationMinutes })),
      startTime: '2026-09-25T06:00:00Z',
      endTime: '2026-09-25T07:10:00Z',
    } as AppointmentDetails);

  it('is the length the Запис was stored with', () => {
    expect(visit(45, 30, 30)).toBe(45);
  });

  it('is found out for an old Запис, stored without one, as the backend does', () => {
    expect(visit(0, 30, 30)).toBe(60);
    expect(visit(0, 0)).toBe(70);
    expect(visit(0)).toBe(70);
  });
});

describe('noHoursAfter', () => {
  const refusal = (status: number, code: string, details?: unknown) =>
    new ApiError(code, code, status, details);

  it('takes the last day that can be booked from the backend', () => {
    expect(noHoursAfter(refusal(400, 'BOOKING_DATE_TOO_FAR', { maxDate: '2027-09-23' }))).toEqual({
      reason: 'tooFar',
      lastDay: '2027-09-23',
    });
    expect(noHoursAfter(refusal(400, 'BOOKING_DATE_TOO_FAR'))).toEqual({
      reason: 'tooFar',
      lastDay: null,
    });
  });

  it('tells a Запис that is gone, which no repeat will find', () => {
    expect(noHoursAfter(refusal(404, 'NOT_FOUND'))).toEqual({ reason: 'gone' });
  });

  it('is a failure, to be asked again, whatever else has happened', () => {
    for (const error of [
      refusal(400, 'BAD_REQUEST'),
      refusal(422, 'VALIDATION_ERROR'),
      refusal(500, 'INTERNAL_SERVER_ERROR'),
      refusal(0, 'NETWORK_ERROR'),
      new TypeError('no refusal at all'),
    ]) {
      expect(noHoursAfter(error)).withContext(error.message).toEqual({ reason: 'failed' });
    }
  });
});
