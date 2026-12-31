import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { SILENT_ERROR_CODES } from './admin-api.interceptor';
import { HOURS_REFUSAL_CODES } from './api-error';
import type { DayHours } from './master-schedule.model';
import { adminApiUrl, salonPath } from './admin-api-url';
import { withAllowedAppointments } from './allow-existing-appointments';
import type { ProfileClientVisibility } from './client-visibility.model';
import { profileReadContext, type ProfileReadOptions } from './profile.client';
import { withReason } from './reason-body';

export type SalonStatus = 'active' | 'blocked' | 'deleted';

export type SalonListItem = {
  salonId: string;
  name: string;
  city: string;
  cityCode: string;
  /** Власник салону; empty on salons registered before owners gave their name. */
  ownerName: string;
  email: string;
  phone: string;
  rating: number;
  reviewCount: number;
  status: SalonStatus;
  createdAt: string;
};

export type SalonList = {
  items: SalonListItem[];
  /** When `admin-api` built the list from the table — it is cached for a few minutes. */
  builtAt: string;
};

/**
 * How exact a point on the map is: that of the address itself, or only the centre of the locality,
 * where the address was not found or the map did not answer.
 */
export type LocationAccuracy = 'address' | 'locality';

export type ShortLink = { kind: 'random' | 'handle'; code: string; path: string };

/** A Салон's Власник, as `admin-api` names him from his Основний салон — `''` where it has no value. */
export type SalonOwner = { ownerId: string; name: string; email: string };

/** Another Салон of the same Власник; a Видалений one is never among them. */
export type OwnerSalon = {
  salonId: string;
  name: string;
  /** The Основний салон of the Власник: the one created with the account, under its id. */
  isPrimary: boolean;
  blocked: boolean;
};

/** The parts of a Салон's work an Адміністратор is given rights to, in the business app's order. */
export const SALON_MODULES = ['calendar', 'masters', 'services', 'profile', 'finance'] as const;

export type SalonModule = (typeof SALON_MODULES)[number];

/**
 * An Адміністратор of a Салон, with the rights in it alone. `admin-api` answers an email and a phone
 * too; the card shows neither, so neither is named here.
 */
export type SalonAdministrator = {
  administratorId: string;
  firstName: string;
  lastName: string;
  rights: Record<SalonModule, 'none' | 'view' | 'edit'>;
  /** Whether the phone numbers of the Клієнти are shown to this person in this Салон. */
  clientPhones: boolean;
};

/** The whole profile of one Салон, Deleted ones included. */
export type Salon = {
  salonId: string;
  name: string;
  ownerName: string;
  /**
   * Its Власник — absent from an `admin-api` from before it named him; the card then offers no
   * «Активність Власника».
   */
  owner?: SalonOwner;
  /**
   * Its place among the Салони of its Власник, and its Адміністратори: read only. All three are
   * absent from an older `admin-api`; that is not «none», so the card then says nothing of them.
   */
  isPrimary?: boolean;
  /** The Основний салон first, then in the order they were added. */
  otherSalons?: OwnerSalon[];
  administrators?: SalonAdministrator[];
  description: string;
  addressStreet: string;
  addressHouseNumber: string;
  addressCityCode: string;
  addressCity: string;
  addressState: string;
  addressZipCode: string;
  addressCountry: string;
  locationLatitude: string | null;
  locationLongitude: string | null;
  /** `null` without coordinates; absent from an older `admin-api`, which says nothing of it. */
  locationAccuracy?: LocationAccuracy | null;
  phone: string;
  email: string;
  /** Always a usable IANA zone — every date of the card is shown in it, not in the browser's. */
  timezone: string;
  rating: number;
  reviewCount: number;
  bufferMinutes: number;
  bookingForwardDays: number;
  brandColor: string | null;
  language: string | null;
  status: SalonStatus;
  deletedAt: string | null;
  blockedAt: string | null;
  blockedReason: string | null;
  /**
   * «SMS-сповіщення клієнтам»: the Салон's Клієнти get a paid SMS about their Записи. Only the
   * Адміністратор платформи changes it (`setSmsNotifications`); the Салон itself cannot.
   */
  smsNotificationsEnabled: boolean;
  shortLinks: { random: ShortLink | null; handle: ShortLink | null };
  createdAt: string;
  updatedAt: string;
} & ProfileClientVisibility; // Its Видимість — the business's own choice, read only here.

export type SalonDayHours = DayHours;

export type SalonHours = {
  /** Only the days the salon has set. */
  days: SalonDayHours[];
};

/** What the administrator may change on a Салон; the account's email, phone and password are not here. */
export type SalonProfileFields = {
  name: string;
  description: string;
  addressStreet: string;
  addressHouseNumber: string;
  addressCityCode: string;
  addressZipCode: string;
  phone: string;
  bufferMinutes: number;
  bookingForwardDays: number;
  brandColor: string | null;
};

/** Only the fields that changed, never the whole form. */
export type SalonProfilePatch = Partial<SalonProfileFields>;

const salonUrl = (salonId: string, rest = ''): string =>
  adminApiUrl(`${salonPath(salonId)}${rest && `/${rest}`}`);

@Injectable({ providedIn: 'root' })
export class SalonsClient {
  private readonly http = inject(HttpClient);

  /** The whole platform in one response; `refresh` makes the backend rebuild its cached list. */
  list(options: { refresh?: boolean } = {}): Observable<SalonList> {
    return this.http.get<SalonList>(adminApiUrl('/admin/salons'), {
      params: options.refresh ? { refresh: 'true' } : {},
    });
  }

  /** A missing salon is the card's own screen, not a toast: `NOT_FOUND` is left to the caller. */
  get(salonId: string, options?: ProfileReadOptions): Observable<Salon> {
    return this.http.get<Salon>(salonUrl(salonId), { context: profileReadContext(options) });
  }

  hours(salonId: string): Observable<SalonHours> {
    return this.http.get<SalonHours>(salonUrl(salonId, 'hours'));
  }

  /**
   * «SMS-сповіщення клієнтам» set to `enabled` — the whole state, not a toggle — with the optional
   * reason the Журнал records. Answers with the whole Салон, which the card then shows. Its refusal
   * (a Видалений Салон) is an ordinary toast.
   */
  setSmsNotifications(
    salonId: string,
    request: { enabled: boolean; reason?: string },
    context?: HttpContext,
  ): Observable<Salon> {
    const { enabled, reason } = request;
    return this.http.put<Salon>(
      salonUrl(salonId, 'sms-notifications'),
      { enabled, ...withReason(reason) },
      { context },
    );
  }

  /**
   * The whole resulting week, all seven days, and the one it is saved over, exactly as `hours` or
   * the last save answered it: the backend refuses once another is stored. A week the domain refuses
   * is worded by the form itself — rule by rule, master by master, and the Записи of the whole
   * Ростер it would leave standing — so those codes are left to the caller.
   */
  updateHours(
    salonId: string,
    request: {
      days: SalonDayHours[];
      seenHours: SalonDayHours[];
      reason?: string;
      allowExistingAppointments?: boolean;
    },
    context = new HttpContext(),
  ): Observable<SalonHours> {
    const { days, seenHours, reason, allowExistingAppointments } = request;
    return this.http.put<SalonHours>(
      salonUrl(salonId, 'hours'),
      {
        salonHours: days,
        seenHours,
        ...withReason(reason),
        ...withAllowedAppointments(allowExistingAppointments),
      },
      { context: context.set(SILENT_ERROR_CODES, HOURS_REFUSAL_CODES) },
    );
  }
}
