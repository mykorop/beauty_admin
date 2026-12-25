import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonDirective } from 'primeng/button';
import { Tag } from 'primeng/tag';
import { catchError, forkJoin, map, of, Subject, throwError } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import {
  type MasterService,
  SalonMasterServicesClient,
} from '../../core/api/salon-master-services.client';
import type { SalonService } from '../../core/api/salon-services.client';
import type { ServiceBookingCounts } from '../../shared/service-catalog/service-catalog.model';
import { ServiceCatalogClient } from '../../core/api/service-catalog.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../../shared/announcer';
import { EditFocus } from '../../shared/edit-focus';
import { listLevel } from '../../shared/profile-card/card-lifetime';
import { loadedCard } from '../../shared/profile-card/loaded-card';
import { LoadFailed, retriedOn } from '../../shared/load-failed';
import { reasonAction } from '../../shared/reason-dialog/reason-action';
import { ReasonDialog } from '../../shared/reason-dialog/reason-dialog';
import { serviceCategoryLabel } from '../../shared/service-category';
import { shownName, ShownNamePipe } from '../../shared/shown-name';
import { salonScope } from '../salon-card/salon-card';
import { copyGoneToast, MasterServiceForm } from './master-service.form';
import { priceText } from './master-service-options';
import { servicesWithoutCopy, unseenReason } from './master-service-patch';
import { SALON_MASTER_CARD } from './salon-master-card';

/**
 * Копії послуг of a Майстер салону: what he performs and for how much — his own ціна and тривалість
 * next to the Каталог's, and how many Записи of each he has taken here. Edited, added from the
 * Каталог and removed here, never inside a Видалений salon. Every Копія he is assigned is listed,
 * whether a Клієнт can book it or not.
 */
@Component({
  selector: 'app-salon-master-services-tab',
  imports: [
    ButtonDirective,
    EditFocus,
    LoadFailed,
    MasterServiceForm,
    ReasonDialog,
    ShownNamePipe,
    Tag,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editing(); as editing) {
      <app-master-service-form
        [appEditFocus]="editing.copy ? 'copy-edit-' + editing.copy.serviceId : 'copy-new'"
        [salonId]="salonId"
        [masterId]="masterId"
        [copy]="editing.copy"
        [upcoming]="upcomingOf(editing.copy)"
        [available]="available()"
        (closed)="close($event)"
        (reloaded)="put($event)"
        (gone)="vanished($event)"
      />
    } @else if (rows(); as rows) {
      @if (writable()) {
        <div class="mb-3 flex flex-wrap items-center justify-end gap-3">
          @if (available().length === 0) {
            <span class="text-xs text-muted" data-testid="copy-new-none">{{
              'copies.new.none' | t
            }}</span>
          }
          <button
            pButton
            type="button"
            size="small"
            icon="pi pi-plus"
            id="copy-new"
            data-testid="copy-new"
            [label]="'copies.new' | t"
            [disabled]="available().length === 0"
            (click)="editing.set({ copy: null })"
          ></button>
        </div>
      }
      <div
        class="profile-table-scroll"
        tabindex="0"
        role="region"
        [attr.aria-label]="'salonMaster.tab.services' | t"
      >
        <table class="profile-data-table">
          <thead class="text-xs text-muted">
            <tr class="border-b border-divider">
              <th class="px-4 py-3 font-normal">{{ 'services.field.name' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.category' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.column.duration' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'copies.column.catalogDuration' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.price' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'copies.column.catalogPrice' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.isActive' | t }}</th>
              <th class="px-4 py-3 font-normal" [attr.title]="'services.column.bookingsHint' | t">
                {{ 'services.column.bookings' | t }}
              </th>
              <th class="table-actions px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows; track row.copy.serviceId) {
              <tr class="border-b border-divider last:border-0" data-testid="copy-row">
                <td class="px-4 py-3 font-medium" data-testid="copy-row-name">
                  {{ row.copy.name | shownName }}
                </td>
                <td class="px-4 py-3" data-testid="copy-row-category">{{ row.category }}</td>
                <td
                  class="px-4 py-3"
                  data-testid="copy-row-duration"
                  [class.font-medium]="row.durationDiffers"
                >
                  {{ 'services.value.minutes' | t: { count: row.copy.durationMinutes } }}
                </td>
                <td class="px-4 py-3 text-muted" data-testid="copy-row-catalog-duration">
                  @if (row.copy.catalog; as catalog) {
                    {{ 'services.value.minutes' | t: { count: catalog.durationMinutes } }}
                  } @else {
                    —
                  }
                </td>
                <td
                  class="px-4 py-3"
                  data-testid="copy-row-price"
                  [class.font-medium]="row.priceDiffers"
                >
                  {{ row.price }}&nbsp;{{ row.copy.currency }}
                  @if (row.copy.priceUnit === 'PER_HOUR') {
                    <span class="text-muted">{{ 'services.value.perHour' | t }}</span>
                  }
                </td>
                <td class="px-4 py-3 text-muted" data-testid="copy-row-catalog-price">
                  {{ row.catalogPrice ?? '—' }}
                </td>
                <td class="px-4 py-3">
                  <div class="flex flex-wrap gap-1">
                    <p-tag
                      data-testid="copy-row-active"
                      [severity]="row.copy.isActive ? 'success' : 'secondary'"
                      [value]="
                        (row.copy.isActive ? 'services.active.yes' : 'services.active.no') | t
                      "
                    />
                    @if (row.copy.catalog?.hiddenFromClients) {
                      <p-tag
                        severity="warn"
                        data-testid="copy-row-hidden"
                        [value]="'services.hiddenFromClients' | t"
                      />
                    }
                  </div>
                  @if (row.unseenReason; as key) {
                    <p class="mt-1 text-xs text-warning" data-testid="copy-row-not-offered">
                      {{ key | t }}
                    </p>
                  }
                </td>
                <td class="px-4 py-3" data-testid="copy-row-bookings">{{ row.bookings }}</td>
                <td class="table-actions px-4 py-3 text-right">
                  @if (writable()) {
                    <button
                      pButton
                      type="button"
                      size="small"
                      icon="pi pi-pencil"
                      data-testid="copy-edit"
                      [id]="'copy-edit-' + row.copy.serviceId"
                      [text]="true"
                      [label]="'salon.edit.open' | t"
                      [disabled]="removal.busy()"
                      (click)="editing.set({ copy: row.copy })"
                    ></button>
                    <button
                      pButton
                      type="button"
                      size="small"
                      severity="danger"
                      icon="pi pi-times"
                      data-testid="copy-remove"
                      [text]="true"
                      [label]="'copies.remove' | t"
                      [disabled]="removal.busy()"
                      (click)="removal.ask(row.copy)"
                    ></button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="9" class="py-8 text-center text-muted" data-testid="copies-empty">
                  {{ 'copies.empty' | t }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (!collaborationEnded()) {
        <p class="mt-2 max-w-6xl text-xs text-muted" data-testid="copies-note">
          {{ 'copies.note' | t }}
        </p>
      }
    } @else if (failed()) {
      <app-load-failed testId="copies-failed" (retry)="retries.next()" />
    } @else {
      <p class="content-state text-muted" role="status" data-testid="copies-loading">
        {{ 'common.loading' | t }}
      </p>
    }

    @if (removal.asked(); as copy) {
      <app-reason-dialog
        titleKey="copies.remove.title"
        confirmLabelKey="copies.remove"
        [reasonRequired]="removal.reasonRequired()"
        [busy]="removal.busy()"
        [visible]="true"
        (visibleChange)="$event || removal.dismiss()"
        (confirmed)="removal.confirm($event)"
      >
        <p data-testid="copy-remove-question">{{ question(copy) }}</p>
        @if (upcomingOf(copy); as count) {
          <p class="mt-2 font-medium text-warning" data-testid="copy-remove-upcoming">
            {{ 'copies.upcoming' | t: { count } }}
          </p>
        }
      </app-reason-dialog>
    }
  `,
})
export class SalonMasterServicesTab {
  private readonly i18n = inject(I18nService);
  private readonly client = inject(SalonMasterServicesClient);
  private readonly card = loadedCard(SALON_MASTER_CARD);

  protected readonly salonId = this.card.context().salonId;
  protected readonly masterId = this.card.profile().masterId;
  private readonly copies = signal<MasterService[] | null>(null);
  private readonly bookingCounts = signal<ServiceBookingCounts>({});
  private readonly upcomingBookingCounts = signal<Record<string, number>>({});
  private readonly catalog = signal<SalonService[]>([]);
  protected readonly failed = signal(false);
  protected readonly retries = new Subject<void>();
  /** The open form: on a Копія, or on a new one (`copy: null`). */
  protected readonly editing = signal<{ copy: MasterService | null } | null>(null);

  /**
   * The removal of a Копія. One that somebody else has removed first (`NOT_FOUND`) is no refusal:
   * it is gone, as asked, and the toast says so. After any other the dialog stays open. It is about
   * a row of this tab, so with the tab left the toast names the Майстер.
   */
  protected readonly removal = reasonAction({
    scope: listLevel(),
    reasonRequired: false,
    run: (reason, copy: MasterService, sent) =>
      this.client.remove(this.salonId, this.masterId, copy.serviceId, reason, sent.context()).pipe(
        map(() => ({ alreadyGone: false })),
        catchError((error: unknown) =>
          error instanceof ApiError && error.code === 'NOT_FOUND'
            ? of({ alreadyGone: true })
            : throwError(() => error),
        ),
      ),
    about: () => this.card.subject(),
    accept: (_, copy) => this.drop(copy.serviceId),
    toast: ({ alreadyGone }, copy) => (alreadyGone ? copyGoneToast(copy) : 'copies.removed'),
  });

  protected readonly writable = computed(() => this.card.scope().writable);
  protected readonly collaborationEnded = computed(() => this.card.scope().collaborationEnded);

  protected readonly available = computed(() =>
    servicesWithoutCopy(this.catalog(), this.copies() ?? [], this.i18n.locale()),
  );

  protected readonly rows = computed(() => {
    const format = new Intl.NumberFormat(this.i18n.locale());
    const bookingCounts = this.bookingCounts();
    return (
      this.copies()?.map((copy) => ({
        copy,
        category: serviceCategoryLabel(this.i18n, copy.category),
        price: format.format(copy.price),
        catalogPrice: copy.catalog
          ? `${format.format(copy.catalog.price)}\u00a0${copy.currency}`
          : null,
        priceDiffers: !!copy.catalog && copy.catalog.price !== copy.price,
        durationDiffers: !!copy.catalog && copy.catalog.durationMinutes !== copy.durationMinutes,
        unseenReason: unseenReason(copy, this.collaborationEnded()),
        // A Копія added since the list was read has had no Запис yet.
        bookings: bookingCounts[copy.serviceId] ?? 0,
      })) ?? null
    );
  });

  constructor() {
    announceLoads(() => (this.failed() ? 'card.failed' : this.copies() && 'announce.loaded'));
    forkJoin({
      copies: this.client.list(this.salonId, this.masterId),
      // The Каталог of his Салон, as the Салон's own card reads it: what a Копія is taken from.
      catalog: inject(ServiceCatalogClient).list<SalonService>(salonScope(this.card.context())),
    })
      .pipe(retriedOn(this.retries, this.failed), takeUntilDestroyed())
      .subscribe(({ copies, catalog }) => {
        this.copies.set(copies.items);
        this.bookingCounts.set(copies.bookingCounts ?? {});
        this.upcomingBookingCounts.set(copies.upcomingBookingCounts ?? {});
        this.catalog.set(catalog.items);
      });
  }

  protected close(saved: MasterService | null): void {
    if (saved) {
      this.put(saved);
    }
    this.editing.set(null);
  }

  /** Which Копія goes, by its price and length too: two services may share a name. */
  protected question(copy: MasterService): string {
    return this.i18n.t('copies.remove.message', {
      name: shownName(copy.name),
      price: priceText(this.i18n, copy),
      duration: this.i18n.t('services.value.minutes', { count: copy.durationMinutes }),
    });
  }

  /** The Записи still ahead that a removed or switched-off Копія leaves behind; 0 when unknown. */
  protected upcomingOf(copy: MasterService | null): number {
    return (copy && this.upcomingBookingCounts()[copy.serviceId]) ?? 0;
  }

  /** The form found its Копія removed meanwhile, and said so: there is nothing left to edit. */
  protected vanished(serviceId: string): void {
    this.drop(serviceId);
    this.editing.set(null);
  }

  private drop(serviceId: string): void {
    this.copies.update((copies) => copies?.filter((copy) => copy.serviceId !== serviceId) ?? null);
  }

  /** Replaces a Копія in place with what was saved or read anew, or appends a new one. */
  protected put(saved: MasterService): void {
    this.copies.update((copies) => {
      const known = copies?.some((copy) => copy.serviceId === saved.serviceId);
      return known
        ? (copies ?? []).map((copy) => (copy.serviceId === saved.serviceId ? saved : copy))
        : [...(copies ?? []), saved];
    });
  }
}
