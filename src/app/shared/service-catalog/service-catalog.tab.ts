import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonDirective } from 'primeng/button';
import { Tag } from 'primeng/tag';
import {
  catchError,
  forkJoin,
  map,
  type Observable,
  startWith,
  Subject,
  switchMap,
  throwError,
} from 'rxjs';
import { ApiError, EDIT_CONFLICT_CODE } from '../../core/api/api-error';
import { type Dictionaries, DictionariesClient } from '../../core/api/dictionaries.client';
import { ServiceCatalogClient } from '../../core/api/service-catalog.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../announcer';
import type { DoneToast } from '../done-toast';
import { EditFocus } from '../edit-focus';
import { type NameListItem, NameList } from '../name-list/name-list';
import { LoadFailed, retriedOn } from '../load-failed';
import { listLevel } from '../profile-card/card-lifetime';
import { cardScope } from '../profile-card/loaded-card';
import { type SentSave, sentSaves } from '../sent-save';
import { serviceCategoryLabel } from '../service-category';
import { shownName, ShownNamePipe } from '../shown-name';
import { ServiceCatalogForm } from './service-catalog.form';
import type { CatalogService, ServiceBookingCounts } from './service-catalog.model';

/** What «Активувати» or «Деактивувати» brought: the service as it is now, and how that is told. */
type ToggleOutcome = {
  service: CatalogService;
  toast: DoneToast;
  /** Somebody saved the service first, so the press changed nothing. */
  refusal?: ApiError;
};

/**
 * A Каталог послуг: every service, deactivated ones included. Created, edited and deactivated here
 * — never deleted.
 *
 * Whose Каталог it is is the card's scope. A Салон's services are the starting point for Копії
 * майстрів — a Ростер stands under its Каталог — so the table counts them, names the Майстри behind
 * the count, and repeats the rule that a new ціна never reaches one; a Незалежний майстер has no
 * Ростер under his Каталог, so neither the column nor the note would say anything true, and both
 * are absent. Either way each service says how many Записи it has had. A Видалений profile is
 * read-only: the backend refuses every write here as well.
 */
@Component({
  selector: 'app-service-catalog',
  imports: [
    ButtonDirective,
    EditFocus,
    LoadFailed,
    NameList,
    ServiceCatalogForm,
    ShownNamePipe,
    Tag,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editing(); as editing) {
      @if (dictionaries(); as dictionaries) {
        <app-service-catalog-form
          [appEditFocus]="
            editing.service ? 'service-edit-' + editing.service.serviceId : 'service-new'
          "
          [service]="editing.service"
          [dictionaries]="dictionaries"
          (closed)="close($event)"
          (reloaded)="put($event)"
          (mayBeStored)="readAnew()"
        />
      }
    } @else if (rows(); as rows) {
      @if (writable()) {
        <div class="mb-3 flex flex-wrap justify-end">
          <button
            pButton
            type="button"
            size="small"
            icon="pi pi-plus"
            id="service-new"
            data-testid="service-new"
            [label]="'services.new' | t"
            (click)="editing.set({ service: null })"
          ></button>
        </div>
      }
      <div
        class="profile-table-scroll"
        tabindex="0"
        role="region"
        [attr.aria-label]="'salon.tab.services' | t"
      >
        <table class="profile-data-table">
          <thead class="text-xs text-muted">
            <tr class="border-b border-divider">
              <th class="px-4 py-3 font-normal">{{ 'services.field.name' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.category' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.column.duration' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.price' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.currency' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'services.field.isActive' | t }}</th>
              @if (copies()) {
                <th class="px-4 py-3 font-normal">{{ 'services.column.masterCopies' | t }}</th>
              }
              <th class="px-4 py-3 font-normal" [attr.title]="'services.column.bookingsHint' | t">
                {{ 'services.column.bookings' | t }}
              </th>
              <th class="table-actions px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows; track row.service.serviceId) {
              <tr class="border-b border-divider last:border-0" data-testid="service-row">
                <td class="px-4 py-3 font-medium" data-testid="service-row-name">
                  {{ row.service.name | shownName }}
                </td>
                <td class="px-4 py-3" data-testid="service-row-category">{{ row.category }}</td>
                <td class="px-4 py-3" data-testid="service-row-duration">
                  {{ 'services.value.minutes' | t: { count: row.service.durationMinutes } }}
                </td>
                <td class="px-4 py-3" data-testid="service-row-price">
                  {{ row.price }}
                  @if (row.service.priceUnit === 'PER_HOUR') {
                    <span class="text-muted">{{ 'services.value.perHour' | t }}</span>
                  }
                </td>
                <td class="px-4 py-3" data-testid="service-row-currency">
                  {{ row.service.currency }}
                </td>
                <td class="px-4 py-3">
                  <div class="flex flex-wrap gap-1">
                    <p-tag
                      data-testid="service-row-active"
                      [severity]="row.service.isActive ? 'success' : 'secondary'"
                      [value]="
                        (row.service.isActive ? 'services.active.yes' : 'services.active.no') | t
                      "
                    />
                    @if (row.service.hiddenFromClients) {
                      <p-tag
                        severity="warn"
                        data-testid="service-row-hidden"
                        [value]="'services.hiddenFromClients' | t"
                      />
                    }
                  </div>
                </td>
                @if (copies()) {
                  <td class="px-4 py-3" data-testid="service-row-copies">
                    <app-name-list
                      testId="service-row-copies"
                      [count]="row.service.masterCopyCount ?? 0"
                      [items]="row.copies"
                      [label]="'services.column.masterCopies' | t"
                    />
                  </td>
                }
                <td class="px-4 py-3" data-testid="service-row-bookings">{{ row.bookings }}</td>
                <td class="table-actions px-4 py-3 text-right">
                  @if (writable()) {
                    <button
                      pButton
                      type="button"
                      size="small"
                      icon="pi pi-pencil"
                      data-testid="service-edit"
                      [id]="'service-edit-' + row.service.serviceId"
                      [text]="true"
                      [label]="'salon.edit.open' | t"
                      [disabled]="busy()"
                      (click)="editing.set({ service: row.service })"
                    ></button>
                    @if (row.service.isActive) {
                      <button
                        pButton
                        type="button"
                        size="small"
                        severity="danger"
                        icon="pi pi-ban"
                        data-testid="service-deactivate"
                        [text]="true"
                        [label]="'services.deactivate' | t"
                        [disabled]="busy()"
                        (click)="deactivate(row.service)"
                      ></button>
                    } @else {
                      <button
                        pButton
                        type="button"
                        size="small"
                        icon="pi pi-check"
                        data-testid="service-activate"
                        [text]="true"
                        [label]="'services.activate' | t"
                        [disabled]="busy()"
                        (click)="activate(row.service)"
                      ></button>
                    }
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td
                  [attr.colspan]="columns()"
                  class="py-8 text-center text-muted"
                  data-testid="services-empty"
                >
                  {{ 'services.empty' | t }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="mt-2 max-w-6xl text-xs text-muted" [attr.data-testid]="noteTestId()">
        {{ (copies() ? 'services.copiesNote' : 'services.ownCatalogNote') | t }}
      </p>
    } @else if (failed()) {
      <app-load-failed testId="services-failed" (retry)="retries.next()" />
    } @else {
      <p class="content-state text-muted" role="status" data-testid="services-loading">
        {{ 'common.loading' | t }}
      </p>
    }
  `,
})
export class ServiceCatalogTab {
  private readonly i18n = inject(I18nService);
  private readonly catalog = inject(ServiceCatalogClient);
  private readonly scope = cardScope();
  private readonly level = listLevel();
  private readonly send = sentSaves(this.level);

  protected readonly writable = computed(() => this.scope().writable);
  /** Копії майстрів can exist in this Каталог: the column and the cascade note belong to it. */
  protected readonly copies = computed(() => this.scope().capabilities.roster !== null);

  private readonly services = signal<CatalogService[] | null>(null);
  private readonly bookingCounts = signal<ServiceBookingCounts>({});
  protected readonly dictionaries = signal<Dictionaries | null>(null);
  protected readonly failed = signal(false);
  protected readonly retries = new Subject<void>();
  private readonly rereads = new Subject<void>();
  protected readonly busy = this.level.state(false);
  /** The open form: on a service, or on a new one (`service: null`). */
  protected readonly editing = signal<{ service: CatalogService | null } | null>(null);

  protected readonly columns = computed(() => (this.copies() ? 9 : 8));
  protected readonly noteTestId = computed(() =>
    this.copies() ? 'services-copies-note' : 'services-own-catalog-note',
  );

  protected readonly rows = computed(() => {
    const format = new Intl.NumberFormat(this.i18n.locale());
    const salonId = this.scope().capabilities.roster?.salonId;
    const bookingCounts = this.bookingCounts();
    return (
      this.services()?.map((service) => ({
        service,
        category: serviceCategoryLabel(this.i18n, service.category),
        price: format.format(service.price),
        copies: (service.masterCopies ?? []).map((holder): NameListItem => ({
          id: holder.masterId,
          label: shownName(holder.masterName),
          note: holder.isActive === false ? this.i18n.t('services.copies.off') : undefined,
          link: ['/salons', salonId, 'masters', holder.masterId],
        })),
        // A service written since the list was read has had no Запис yet.
        bookings: bookingCounts[service.serviceId] ?? 0,
      })) ?? null
    );
  });

  constructor() {
    announceLoads(() => (this.failed() ? 'card.failed' : this.services() && 'announce.loaded'));
    const dictionaries = inject(DictionariesClient);
    this.rereads
      .pipe(
        startWith(undefined),
        switchMap(() =>
          forkJoin({
            catalog: this.catalog.list(this.scope()),
            dictionaries: dictionaries.get(),
          }).pipe(retriedOn(this.retries, this.failed)),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ catalog, dictionaries }) => {
        this.services.set(catalog.items);
        this.bookingCounts.set(catalog.bookingCounts ?? {});
        this.dictionaries.set(dictionaries);
      });
  }

  protected close(saved: CatalogService | null): void {
    if (saved) {
      this.put(saved);
    }
    this.editing.set(null);
  }

  /**
   * With no table until the answer has come: one without the new service would have it created once
   * more, and under another id.
   */
  protected readAnew(): void {
    this.services.set(null);
    this.failed.set(false);
    this.rereads.next();
  }

  protected deactivate({ serviceId }: CatalogService): void {
    this.toggle((sent) =>
      this.catalog
        .deactivate(this.scope(), serviceId, sent.context())
        .pipe(map((service) => ({ service, toast: { key: 'services.deactivated' } }))),
    );
  }

  /**
   * Refused when somebody saved the service since the row was read. There is no form here to
   * reload, so the row itself takes what was saved, and the next press goes under its `updatedAt`.
   * With the tab left there is no row to take it, and only the refusal is told.
   */
  protected activate({ serviceId, updatedAt }: CatalogService): void {
    const scope = this.scope();
    const rowStands = this.level.thisOpening();
    this.toggle((sent) =>
      this.catalog
        .update(scope, serviceId, { updatedAt, patch: { isActive: true } }, sent.context())
        .pipe(
          map((service): ToggleOutcome => ({ service, toast: { key: 'services.activated' } })),
          catchError((error: unknown) =>
            rowStands() && error instanceof ApiError && error.code === EDIT_CONFLICT_CODE
              ? this.catalog
                  .get(scope, serviceId, sent.context())
                  .pipe(map((service) => changedMeanwhile(service, error)))
              : throwError(() => error),
          ),
        ),
    );
  }

  /** Any other refusal the interceptor has already worded as a toast; the row stays as it was. */
  private toggle(request: (sent: SentSave) => Observable<ToggleOutcome>): void {
    if (this.busy()) {
      return;
    }
    const sent = this.send();
    this.busy.set(true);
    sent.run(request(sent), {
      next: ({ service, toast }) => {
        this.put(service);
        sent.tell(toast);
      },
      late: ({ toast, refusal }) => (refusal ? sent.refuse(refusal) : sent.tell(toast)),
      done: () => this.busy.set(false),
    });
  }

  /** Replaces a service in place with what was saved or read anew, or appends a new one. */
  protected put(saved: CatalogService): void {
    const services = this.services();
    if (!services) {
      // The read on its way may have begun before this one was saved.
      this.readAnew();
      return;
    }
    const known = services.some((service) => service.serviceId === saved.serviceId);
    this.services.set(
      known
        ? services.map((service) => (service.serviceId === saved.serviceId ? saved : service))
        : [...services, saved],
    );
  }
}

/** «Активувати» came too late: another press is asked for only while the service is still off. */
function changedMeanwhile(service: CatalogService, refusal: ApiError): ToggleOutcome {
  const key = service.isActive ? 'services.alreadyActive' : 'services.changedMeanwhile';
  return { service, toast: { key, warn: true }, refusal };
}
