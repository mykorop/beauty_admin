import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { SUPPORTED_LANGUAGES } from '../../i18n/language.model';
import { ACTIVITY_ROUTE_KEY_PREFIX, activityRouteLabel } from './activity-wording';

/**
 * Every route of the backend but the `GET`s, by the file that declares it: a journaled success is
 * one of these. The panel cannot read `bookme-backend` from here: when its routes change, take the
 * list anew — the `httpApi` events of every `serverless*.yml` of its services, those commented out
 * aside — and word what is new.
 */
const CHANGE_ROUTES = [
  // services/client-api/serverless.yml
  'POST /auth/email-availability',
  'POST /auth/phone/send-code',
  'POST /auth/phone/verify-code',
  'POST /auth/sign-out-everywhere',
  'POST /client/profile',
  'PATCH /client/profile',
  'DELETE /client/account',
  'POST /client/search',
  'POST /client/images/folder',
  'DELETE /client/images',
  'POST /client/images/upload-signature',
  'POST /client/appointments',
  'POST /client/masters/{masterId}/appointments',
  'PATCH /client/notifications/read-all',
  'PATCH /client/notifications/{notificationId}/read',
  'POST /client/notifications/devices',
  'POST /client/notifications/devices/unregister',
  'PATCH /client/appointments/{appointmentId}/cancel',
  'PATCH /client/appointments/{appointmentId}/reschedule',
  'POST /client/appointments/{appointmentId}/reschedule/available-dates',
  'POST /client/appointments/{appointmentId}/reschedule/available-slots',
  'POST /client/appointments/{appointmentId}/review',
  // services/salon-api/serverless.yml
  'POST /salon/register',
  'PUT /salon/client-visibility',
  'POST /salon/salons',
  'DELETE /salon/salons/{salonId}',
  'PUT /salon/salons/{salonId}/notifications',
  'PUT /salon/owner-master',
  'POST /salon/administrators/invites',
  'DELETE /salon/administrators/invites/{inviteId}',
  'PUT /salon/administrators/{adminId}/assignments/{salonId}',
  'DELETE /salon/administrators/{adminId}/assignments/{salonId}',
  'POST /salon/administrator-invites/{inviteId}/accept',
  'PATCH /salon/administrator/profile',
  'DELETE /salon/administrator/assignments/{salonId}',
  'DELETE /salon/account',
  'POST /salon/short-link',
  'POST /salon/short-link/regenerate',
  'PUT /salon/short-link/handle',
  'PATCH /salon/profile',
  'PATCH /salon/profile/information',
  'PUT /salon/profile/hours',
  'POST /salon/images/folder',
  'DELETE /salon/images/{type}',
  'POST /salon/images/upload-signature',
  'POST /salon/certificates',
  'PATCH /salon/certificates/{certificateId}',
  'DELETE /salon/certificates/{certificateId}',
  'DELETE /salon/certificates/{certificateId}/image',
  'POST /salon/services',
  'DELETE /salon/services/{serviceId}',
  'PATCH /salon/services/{serviceId}',
  'POST /salon/appointments',
  'POST /salon/appointments/manual-slot',
  'PATCH /salon/appointments/{appointmentId}',
  'PATCH /salon/appointments/{appointmentId}/reschedule',
  'PUT /salon/appointments/{appointmentId}/payment',
  'DELETE /salon/appointments/{appointmentId}/payment',
  'PATCH /salon/notifications/read-all',
  'PATCH /salon/notifications/{notificationId}/read',
  'POST /salon/notifications/devices',
  'POST /salon/notifications/devices/unregister',
  // services/salon-api/serverless.masters.yml
  'PATCH /salon/masters/{masterId}',
  'POST /salon/masters/{masterId}/commission-proposal',
  'DELETE /salon/masters/{masterId}/commission-proposal',
  'POST /salon/masters/{masterId}/commission-proposal/{proposalId}/accept',
  'POST /salon/masters/{masterId}/commission-proposal/{proposalId}/decline',
  'DELETE /salon/masters/{masterId}',
  'PUT /salon/masters/{masterId}/hours',
  'POST /salon/masters/{masterId}/time-off',
  'DELETE /salon/masters/{masterId}/time-off/{groupId}',
  'PUT /salon/masters/{masterId}/schedule-pattern',
  'PUT /salon/masters/{masterId}/delay',
  'POST /salon/masters/invites',
  'DELETE /salon/masters/invites/{inviteId}',
  'POST /salon/masters/{masterId}/short-link',
  'POST /salon/masters/{masterId}/short-link/regenerate',
  'PUT /salon/masters/{masterId}/short-link/handle',
  'POST /salon/masters/{masterId}/services',
  'DELETE /salon/masters/{masterId}/services/{serviceId}',
  'PATCH /salon/masters/{masterId}/services/{serviceId}',
  'POST /salon/masters/{masterId}/payouts',
  'POST /salon/masters/{masterId}/payouts/{payoutId}/void',
  // services/master-api/serverless.yml
  'POST /master/invites/{inviteId}/accept',
  'POST /master/invites/{inviteId}/decline',
  'POST /master/create-account',
  'DELETE /master/account',
  'POST /master/short-link',
  'POST /master/short-link/regenerate',
  'PUT /master/short-link/handle',
  'PATCH /master/profile',
  'PUT /master/client-visibility',
  'PATCH /worker/account',
  'POST /worker/commission-proposal',
  'DELETE /worker/commission-proposal',
  'POST /worker/commission-proposal/{proposalId}/accept',
  'POST /worker/commission-proposal/{proposalId}/decline',
  'DELETE /worker/account',
  'PATCH /worker/account/hours',
  'PUT /master/hours',
  'POST /master/time-off',
  'DELETE /master/time-off/{groupId}',
  'PUT /master/schedule-pattern',
  'POST /master/services',
  'PATCH /master/services/{serviceId}',
  'POST /master/certificates',
  'PATCH /master/certificates/{certificateId}',
  'DELETE /master/certificates/{certificateId}',
  'DELETE /master/certificates/{certificateId}/image',
  'POST /master/appointments',
  'POST /master/appointments/manual-slot',
  'POST /master/payouts/{payoutId}/confirm',
  'POST /master/payouts/{payoutId}/dispute',
  'PATCH /master/appointments/{appointmentId}/reschedule',
  'PATCH /master/appointments/{appointmentId}',
  'PUT /master/appointments/{appointmentId}/payment',
  'DELETE /master/appointments/{appointmentId}/payment',
  'PATCH /master/notifications/read-all',
  'PATCH /master/notifications/{notificationId}/read',
  'POST /master/notifications/devices',
  'POST /master/notifications/devices/unregister',
  'POST /master/images/folder',
  'DELETE /master/images/{type}',
  'POST /master/images/upload-signature',
  // services/admin-api/serverless.yml
  'PATCH /admin/salons/{salonId}/profile',
  'PUT /admin/salons/{salonId}/hours',
  'POST /admin/salons/{salonId}/block',
  'POST /admin/salons/{salonId}/unblock',
  'PUT /admin/salons/{salonId}/sms-notifications',
  'PATCH /admin/salons/{salonId}/masters/{masterId}',
  'DELETE /admin/salons/{salonId}/masters/{masterId}',
  'PUT /admin/salons/{salonId}/masters/{masterId}/hours',
  'PUT /admin/salons/{salonId}/masters/{masterId}/schedule-pattern',
  'POST /admin/salons/{salonId}/masters/{masterId}/time-off',
  'DELETE /admin/salons/{salonId}/masters/{masterId}/time-off/{groupId}',
  'POST /admin/salons/{salonId}/services',
  'PATCH /admin/salons/{salonId}/services/{serviceId}',
  'DELETE /admin/salons/{salonId}/services/{serviceId}',
  'POST /admin/salons/{salonId}/masters/{masterId}/services',
  'PATCH /admin/salons/{salonId}/masters/{masterId}/services/{serviceId}',
  'DELETE /admin/salons/{salonId}/masters/{masterId}/services/{serviceId}',
  'PATCH /admin/masters/{masterId}',
  'POST /admin/masters/{masterId}/block',
  'POST /admin/masters/{masterId}/unblock',
  'POST /admin/masters/{masterId}/services',
  'PATCH /admin/masters/{masterId}/services/{serviceId}',
  'DELETE /admin/masters/{masterId}/services/{serviceId}',
  'PUT /admin/masters/{masterId}/hours',
  'PUT /admin/masters/{masterId}/schedule-pattern',
  'POST /admin/masters/{masterId}/time-off',
  'DELETE /admin/masters/{masterId}/time-off/{groupId}',
  'POST /admin/salons/{salonId}/appointments/cancel-upcoming',
  'POST /admin/masters/{masterId}/appointments/cancel-upcoming',
  'PATCH /admin/appointments/{appointmentId}',
  'PATCH /admin/appointments/{appointmentId}/reschedule',
  'POST /admin/appointments/day',
  'POST /admin/reviews/{reviewId}/hide',
  'POST /admin/reviews/{reviewId}/unhide',
  'DELETE /admin/salons/{salonId}/images',
  'DELETE /admin/salons/{salonId}/certificates/{certificateId}',
  'DELETE /admin/masters/{masterId}/images',
  'DELETE /admin/masters/{masterId}/avatar',
  'DELETE /admin/masters/{masterId}/certificates/{certificateId}',
  'POST /admin/clients/{clientId}/block',
  'POST /admin/clients/{clientId}/unblock',
  'PUT /admin/settings/ukrainian-phones',
  'POST /admin/stats/detailed',
];

describe('activityRouteLabel', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('has a wording for every change route of the backend', () => {
    // Every language holds the same keys (`translations.spec.ts`), so one answers for all.
    const worded = i18n.wordedUnder(ACTIVITY_ROUTE_KEY_PREFIX);

    expect(CHANGE_ROUTES.filter((route) => !worded.includes(route))).toEqual([]);
  });

  for (const language of SUPPORTED_LANGUAGES) {
    it(`tells every action the «Дія» filter offers from any other in ${language}`, () => {
      i18n.setLanguage(language);
      const labels = i18n
        .wordedUnder(ACTIVITY_ROUTE_KEY_PREFIX)
        .map((route) => activityRouteLabel(i18n, route));

      expect(labels.filter((label, index) => labels.indexOf(label) !== index)).toEqual([]);
    });
  }

  it('shows a route the dictionaries do not word as it came', () => {
    expect(activityRouteLabel(i18n, 'POST /master/brand-new-thing')).toBe(
      'POST /master/brand-new-thing',
    );
  });
});
