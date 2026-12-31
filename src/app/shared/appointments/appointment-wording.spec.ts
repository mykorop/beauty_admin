import type { AppointmentDetails } from '../../core/api/appointments.client';
import { clientNoticeKey } from './appointment-wording';

describe('what a dialog says of the notice of the Клієнт', () => {
  const said = (
    client: Pick<AppointmentDetails, 'clientId' | 'clientStatus'>,
    venue: Pick<AppointmentDetails, 'salonId' | 'venueStatus'> = {
      salonId: 's1',
      venueStatus: 'active',
    },
  ) => clientNoticeKey({ ...client, ...venue });

  it('is the app for whoever has an account, wherever the Запис was made', () => {
    // `null` is a state that could not be read; an older admin-api answers none at all.
    for (const clientStatus of ['active', 'blocked', null, undefined] as const) {
      for (const [salonId, venueStatus] of [
        ['s1', 'active'],
        ['s1', 'deleted'],
        ['s1', null],
        [null, 'active'],
      ] as const) {
        expect(said({ clientId: 'c1', clientStatus }, { salonId, venueStatus }))
          .withContext(`${clientStatus}, ${salonId}, ${venueStatus}`)
          .toBe('appointments.notice.app');
      }
    }
  });

  it('is an SMS at most without an account, from a Салон that can still send one', () => {
    for (const venueStatus of ['active', 'blocked'] as const) {
      const venue = { salonId: 's1', venueStatus };
      expect(said({ clientId: null }, venue)).toBe('appointments.notice.sms');
      expect(said({ clientId: 'c1', clientStatus: 'deleted' }, venue)).toBe(
        'appointments.notice.sms',
      );
    }
  });

  it('is none without an account at a Незалежний майстер, or at a Салон that is gone', () => {
    for (const [salonId, venueStatus] of [
      [null, 'active'],
      [null, 'blocked'],
      [null, 'deleted'],
      ['s1', 'deleted'],
      ['s1', null],
    ] as const) {
      const venue = { salonId, venueStatus };
      expect(said({ clientId: null }, venue))
        .withContext(`${salonId}, ${venueStatus}`)
        .toBe('appointments.notice.none');
      expect(said({ clientId: 'c1', clientStatus: 'deleted' }, venue))
        .withContext(`${salonId}, ${venueStatus}, a Видалений Клієнт`)
        .toBe('appointments.notice.none');
    }
  });
});
