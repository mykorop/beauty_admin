import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { adminApiUrl } from './admin-api-url';

/**
 * Mirrors of the backend's lists; they grow with every card that gains write actions. `platform` is
 * no profile but the platform's own settings — one target, `settings`.
 */
export const AUDIT_TARGET_TYPES = ['salon', 'master', 'client', 'platform'] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export const AUDIT_ACTIONS = [
  'salon.profile.update',
  'salon.hours.update',
  'salon.block',
  'salon.unblock',
  // «SMS-сповіщення клієнтам»: the one setting of a Салон only the platform turns on or off.
  'salon.sms_notifications.update',
  'salon.master.update',
  'salon.master.remove',
  'salon.master.hours.update',
  'salon.master.schedule-pattern.update',
  'salon.master.time-off.create',
  'salon.master.time-off.remove',
  'salon.service.create',
  'salon.service.update',
  'salon.service.deactivate',
  'salon.master.service.create',
  'salon.master.service.update',
  'salon.master.service.remove',
  'master.profile.update',
  'master.block',
  'master.unblock',
  'master.service.create',
  'master.service.update',
  'master.service.deactivate',
  'master.hours.update',
  'master.schedule-pattern.update',
  'master.time-off.create',
  'master.time-off.remove',
  // The Записи actions. Unlike every value above, their prefix is not the target type: one Запис
  // belongs to a Салон or to a Незалежний майстер and the decision reads the same either way, so
  // the filter offers one value per decision and `targetType` carries whose Запис it was.
  'appointment.cancel',
  'appointment.status.update',
  'appointment.reschedule',
  'appointment.bulk-cancel',
  // Модерація відгуків, spelled by the decision for the same reason: one відгук belongs either to
  // a Салон or to a Незалежний майстер, and `targetType` carries which.
  'review.hide',
  'review.unhide',
  // Content destroyed from a profile. Spelled by the target, unlike the four above: a photo of a
  // Салон and a photo of a Майстер are read from different cards.
  'salon.image.remove',
  'salon.certificate.remove',
  'master.image.remove',
  'master.avatar.remove',
  'master.certificate.remove',
  // The only two actions a Клієнт's card has: his profile is read-only and no endpoint edits it,
  // so Блокування and its lifting are the whole of his «Історія».
  'client.block',
  'client.unblock',
  // «Українські номери (+380)» on the «Налаштування» page: the platform's own setting, not a profile's.
  'platform.ukrainian_phones.update',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** One changed field of a Журнал дій entry; an absent value is `null` on either side. */
export type AuditFieldChange = { field: string; before: unknown; after: unknown };

/** A Запис an entry is about, as it reads now, whatever the entry did to it. */
export type AuditAppointment = {
  /** An instant, dated on the Запис's own `timezone`; '' where the Запис has none. */
  startTime: string;
  timezone: string;
  /** Whose card to open; `null` for a Запис without a registered Клієнт. */
  clientId: string | null;
  /** The two names as the lists of Записи answer them; '' where the Запис has none. */
  clientName: string;
  masterName: string;
};

export type AuditEntry = {
  auditId: string;
  adminId: string;
  adminEmail: string | null;
  targetType: AuditTargetType;
  targetId: string;
  /**
   * The target as its profile reads now — a Салон's or a Майстер's name, a Клієнт's — named by the
   * backend on read. `null` for a profile that is gone and for the platform's settings; absent from
   * a backend older than this field.
   */
  targetName?: string | null;
  salonId: string | null;
  /**
   * The Салон a Майстер was changed in, a former Майстер салону's and a Власник-майстер's too, as its
   * profile reads now. `null` where nothing names it; absent from an entry about a Незалежний майстер
   * or any other target, and from a backend older than this field.
   */
  salonName?: string | null;
  /** A stable string such as `salon.profile.update`; worded by `audit.action.<action>`. */
  action: string;
  createdAt: string;
  /** Full values, PII included. */
  changes: AuditFieldChange[];
  /**
   * The послуги of the `services.<serviceId>…` changes, by id, as the Каталог of the Салон or of the
   * Незалежний майстер reads now; a Копія майстра goes by the Салон's. One that nothing names has no
   * key; absent from an entry that changed none, and from a backend older than this field.
   */
  serviceNames?: Record<string, string>;
  /**
   * The Записи of the `appointments.<appointmentId>…` changes, by id. One that is gone, could not be
   * read or lies past the backend's bound of a page has no key; absent from an entry about none, and
   * from a backend older than this field.
   */
  appointments?: Record<string, AuditAppointment>;
  reason: string | null;
  /** What a bulk action touched; empty for every other action, absent from a backend older than this field. */
  affected?: { type: string; id: string }[];
};

/** `from` inclusive, `to` exclusive — both instants. */
export type AuditLogQuery = { from?: string; to?: string; targetType?: AuditTargetType; action?: AuditAction };

export type AuditPage = { items: AuditEntry[]; nextCursor: string | null };

@Injectable({ providedIn: 'root' })
export class AuditClient {
  private readonly http = inject(HttpClient);

  /** The Журнал дій of one target, newest first — the «Історія» tab of its card. */
  forTarget(type: AuditTargetType, id: string, cursor?: string): Observable<AuditPage> {
    return this.http.get<AuditPage>(adminApiUrl('/admin/audit'), {
      params: { target: `${type}:${id}`, ...(cursor ? { cursor } : {}) },
    });
  }

  /** The whole Журнал дій, newest first — the «Журнал дій» screen. */
  list(query: AuditLogQuery, cursor?: string): Observable<AuditPage> {
    return this.http.get<AuditPage>(adminApiUrl('/admin/audit'), {
      params: { ...query, ...(cursor ? { cursor } : {}) },
    });
  }
}
