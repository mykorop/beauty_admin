import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { SILENT_ERROR_CODES } from './admin-api.interceptor';
import { EDIT_CONFLICT_CODE } from './api-error';
import { adminApiUrl } from './admin-api-url';
import { withReason } from './reason-body';
import type {
  CatalogService,
  ServiceBookingCounts,
} from '../../shared/service-catalog/service-catalog.model';

/** One Копія майстра as the table and the form read it. */
export type MasterService = {
  serviceId: string;
  name: string;
  description: string;
  category: string;
  /** The master's own, as `price` is — a Запис is booked at these, never at the Каталог's. */
  durationMinutes: number;
  /** The stored price as typed — per hour when `priceUnit` is `PER_HOUR`. */
  price: number;
  currency: string;
  priceUnit: string;
  /** The Копія's own switch; the service is offered only while the Каталог's is on too. */
  isActive: boolean;
  /**
   * What the Каталог holds for the same service; `null` once it holds it no more. Whether it is a
   * Прихована послуга stands here alone: a Копія has no such mark of its own.
   */
  catalog: Pick<
    CatalogService,
    'durationMinutes' | 'price' | 'isActive' | 'hiddenFromClients'
  > | null;
  createdAt: string;
  /** Goes back as-is with a PATCH. */
  updatedAt: string;
};

/** The Копії of a Майстер салону, and how many Записи each has had in this Салон. */
export type MasterServiceList = {
  items: MasterService[];
  bookingCounts: ServiceBookingCounts;
  /**
   * How many of them, by `serviceId`, are «заброньовано» and still ahead: a Копія that is removed or
   * switched off leaves them standing, and only the panel can still move them as they are. One
   * without any is absent; the whole field is absent from an older admin-api: unknown, not none.
   */
  upcomingBookingCounts?: Record<string, number>;
};

/** What the administrator may change on a Копія — everything else is the Каталог's. */
export type MasterServiceFields = { price: number; durationMinutes: number; isActive: boolean };

/** Only the fields that changed, never the whole form. */
export type MasterServicePatch = Partial<MasterServiceFields>;

const copiesUrl = (salonId: string, masterId: string, serviceId?: string): string =>
  adminApiUrl(
    `/admin/salons/${encodeURIComponent(salonId)}/masters/${encodeURIComponent(masterId)}/services${
      serviceId ? `/${encodeURIComponent(serviceId)}` : ''
    }`,
  );

/** The Копії майстра of one Майстер салону. Nothing here reaches the Каталог послуг. */
@Injectable({ providedIn: 'root' })
export class SalonMasterServicesClient {
  private readonly http = inject(HttpClient);

  list(salonId: string, masterId: string): Observable<MasterServiceList> {
    return this.http.get<MasterServiceList>(copiesUrl(salonId, masterId));
  }

  /** A Копія the master already holds comes back as stored — the backend never overwrites one. */
  add(
    salonId: string,
    masterId: string,
    request: { serviceId: string; price: number; durationMinutes: number; reason?: string },
    context?: HttpContext,
  ): Observable<MasterService> {
    const { reason, ...fields } = request;
    return this.http.post<MasterService>(
      copiesUrl(salonId, masterId),
      { ...fields, ...withReason(reason) },
      { context },
    );
  }

  /**
   * `EDIT_CONFLICT` is the form's own message, and a Копія that is gone (`NOT_FOUND`) is told by its
   * name, so both are left to the caller.
   */
  update(
    salonId: string,
    masterId: string,
    serviceId: string,
    request: { updatedAt: string; patch: MasterServicePatch; reason?: string },
    context = new HttpContext(),
  ): Observable<MasterService> {
    const { updatedAt, patch, reason } = request;
    return this.http.patch<MasterService>(
      copiesUrl(salonId, masterId, serviceId),
      { updatedAt, ...patch, ...withReason(reason) },
      { context: context.set(SILENT_ERROR_CODES, [EDIT_CONFLICT_CODE, 'NOT_FOUND']) },
    );
  }

  /**
   * A real removal: the master's own price goes with the row and stays only in the Журнал дій. An
   * empty `reason` sends no body. That it was gone already (`NOT_FOUND`) is left to the caller.
   */
  remove(
    salonId: string,
    masterId: string,
    serviceId: string,
    reason: string,
    context = new HttpContext(),
  ): Observable<{ removed: true; serviceId: string }> {
    return this.http.delete<{ removed: true; serviceId: string }>(
      copiesUrl(salonId, masterId, serviceId),
      {
        body: reason ? { reason } : undefined,
        context: context.set(SILENT_ERROR_CODES, ['NOT_FOUND']),
      },
    );
  }
}
