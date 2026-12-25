import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { InputText } from 'primeng/inputtext';
import { Select } from 'primeng/select';
import {
  catchError,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  type Observable,
  of,
  type OperatorFunction,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {
  APPOINTMENT_STATUSES,
  AppointmentsClient,
  type VenueAppointment,
} from '../../core/api/appointments.client';
import { ClientsClient } from '../../core/api/clients.client';
import { MastersClient } from '../../core/api/masters.client';
import { SalonMastersClient } from '../../core/api/salon-masters.client';
import { SalonsClient } from '../../core/api/salons.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../../shared/announcer';
import { FilterDay } from '../../shared/filter-day';
import { LoadFailed, retriedOn } from '../../shared/load-failed';
import type { PeriodNote } from '../../shared/period';
import { handedOverNote, PeriodNoteLine } from '../../shared/period-note';
import { PLATFORM_TIME_ZONE } from '../../shared/platform-clock';
import { nameInRows } from '../../shared/profile-picker/name-in-rows';
import type { PickableProfile } from '../../shared/profile-picker/profile-options';
import { ProfilePicker } from '../../shared/profile-picker/profile-picker';
import { venueToday } from '../../shared/venue-date';
import { AppointmentsDaySection } from './appointments-day.section';
import {
  isScoped,
  matchesAddress,
  parsePlatformAppointmentFilters,
  type PlatformAppointmentFilters,
  platformPeriodNote,
  toApiQuery,
  toQueryParams,
} from './platform-appointment-filters';
import { PlatformAppointmentsTable } from './platform-appointments.table';

/**
 * A picker whose list cannot be read offers nobody but the one the address chooses; the other
 * pickers, and the list, stand.
 */
const orEmpty = <T>(): OperatorFunction<T[], T[]> => catchError(() => of([]));

/**
 * «Записи»: the наскрізний список of the whole platform, found by date, status, Салон, Майстер or
 * Клієнт.
 *
 * Which of two reads answers depends on whether anybody is named. Named, the list is a window of the
 * platform's days read from that one's own partition — the Клієнт's, the Майстер's or the Салон's,
 * the narrowest the view names — and it answers at once. Nobody named, the question is «every Запис
 * of the platform», which no index can answer: the page then shows one day at a time, gathered by
 * the backend off the request path (`app-appointments-day`). Either way the view lives in the
 * address, and a row opens into the whole Запис with the actions over it.
 *
 * The pickers are fed by the cached lists the Салони, Незалежні майстри and Клієнти screens already
 * load. The Майстер one offers the Ростер of the chosen Салон, or — with none chosen — the Незалежні
 * майстри: a Майстер салону is found through his Салон, as everywhere else in the panel.
 */
@Component({
  selector: 'app-appointments-page',
  host: { class: 'appointments-page' },
  imports: [
    AppointmentsDaySection,
    FilterDay,
    FormsModule,
    InputText,
    LoadFailed,
    PeriodNoteLine,
    PlatformAppointmentsTable,
    ProfilePicker,
    Select,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './appointments.page.html',
})
export class AppointmentsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18nService);
  private readonly appointments = inject(AppointmentsClient);
  private readonly roster = inject(SalonMastersClient);
  private readonly independentMasters = inject(MastersClient);

  protected readonly filters = signal<PlatformAppointmentFilters | null>(null);
  protected readonly periodNote = signal<PeriodNote | null>(null);
  protected readonly scoped = computed(() => {
    const filters = this.filters();
    return filters !== null && isScoped(filters);
  });

  /** The narrowed list's answer — `null` while it loads, and whenever the view is a day instead. */
  protected readonly items = signal<VenueAppointment[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly retries = new Subject<void>();

  protected readonly statusOptions = computed(() =>
    APPOINTMENT_STATUSES.map((value) => ({
      value,
      label: this.i18n.t(`appointments.status.${value}`),
    })),
  );

  protected readonly salons = toSignal(
    inject(SalonsClient)
      .list()
      .pipe(
        map((list) => list.items.map((salon) => ({ ...salon, id: salon.salonId }))),
        orEmpty<PickableProfile>(),
      ),
    { initialValue: null },
  );

  protected readonly clients = toSignal(
    inject(ClientsClient)
      .list()
      .pipe(
        map((list) => list.items.map((client) => ({ ...client, id: client.clientId }))),
        orEmpty<PickableProfile>(),
      ),
    { initialValue: null },
  );

  private readonly chosenSalon = computed(() => this.filters()?.salonId ?? null);

  /**
   * The chosen Салон's Ростер, or the Незалежні майстри when no Салон is chosen. A Ростер is
   * offered whole, by name: a former Майстер's Записи are found there too.
   */
  protected readonly masters = toSignal(
    toObservable(this.chosenSalon).pipe(
      distinctUntilChanged(),
      switchMap((salonId): Observable<PickableProfile[] | null> =>
        (salonId
          ? this.roster.roster(salonId).pipe(
              map((roster) =>
                roster.items.map(({ masterId, masterName }) => ({
                  id: masterId,
                  name: masterName,
                })),
              ),
            )
          : this.independentMasters
              .list()
              .pipe(map((list) => list.items.map((master) => ({ ...master, id: master.masterId }))))
        ).pipe(orEmpty<PickableProfile>(), startWith(null)),
      ),
    ),
    { initialValue: null },
  );

  // Narrowed to somebody, every row is that one's: it says his name, or none.
  protected readonly salonNameInRows = nameInRows(this.chosenSalon, () =>
    this.items()?.map(({ venueName }) => venueName),
  );
  protected readonly masterNameInRows = nameInRows(
    () => this.filters()?.masterId ?? null,
    () => this.items()?.map(({ masterName }) => masterName),
  );
  protected readonly clientNameInRows = nameInRows(
    () => this.filters()?.clientId ?? null,
    () => this.items()?.map(({ clientName }) => clientName),
  );

  constructor() {
    announceLoads(() => (this.failed() ? 'card.failed' : this.items() && 'announce.loaded'));
    const destroyRef = inject(DestroyRef);
    this.route.queryParamMap
      .pipe(
        map((params) => {
          const today = venueToday(PLATFORM_TIME_ZONE);
          return {
            params,
            asked: parsePlatformAppointmentFilters(params, today),
            note: platformPeriodNote(params, today),
          };
        }),
        // An address that names no view, or one the backend would refuse, is rewritten to the view
        // actually shown — so a copied link reopens this view, not a refusal. What was wrong with
        // its period goes along, since the address read next is right.
        filter(({ params, asked, note }) => {
          if (matchesAddress(params, asked)) {
            return true;
          }
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: toQueryParams(asked),
            replaceUrl: true,
            info: note,
          });
          return false;
        }),
        tap(({ asked }) => {
          this.filters.set(asked);
          this.periodNote.set(handedOverNote(this.router));
          this.items.set(null);
          this.failed.set(false);
        }),
        // A new view starts the list over; the answer to the old one is dropped. A day is the day
        // section's to read, not this one's.
        switchMap(({ asked }) => {
          const query = toApiQuery(asked);
          return query
            ? this.appointments.platform(query).pipe(retriedOn(this.retries, this.failed))
            : EMPTY;
        }),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((page) => this.items.set(page.items));
  }

  /**
   * Who the list is narrowed to. Another Салон has another Ростер, so choosing one lets go of the
   * Майстер. Moving between the two views drops the days of the one left: a day of the platform is
   * not a window, and a window is not a day — each view opens on its own default instead.
   */
  protected pick(
    change: Partial<Pick<PlatformAppointmentFilters, 'salonId' | 'masterId' | 'clientId'>>,
  ): void {
    const current = this.filters();
    if (!current) {
      return;
    }
    const next = {
      ...current,
      ...('salonId' in change ? { masterId: null } : {}),
      ...change,
    };
    const staysScoped = isScoped(current) && isScoped(next);
    const staysDay = !isScoped(current) && !isScoped(next);
    this.navigate({
      ...next,
      date: staysDay ? current.date : null,
      from: staysScoped ? current.from : null,
      to: staysScoped ? current.to : null,
    });
  }

  protected setFilter(
    change: Partial<Pick<PlatformAppointmentFilters, 'date' | 'from' | 'to' | 'status'>>,
  ): void {
    const current = this.filters();
    if (current) {
      // A cleared date input reports '' and a cleared select `null`; `toQueryParams` turns both
      // into a parameter the router drops, which falls back to the view's default.
      this.navigate({ ...current, ...change });
    }
  }

  private navigate(filters: PlatformAppointmentFilters): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: toQueryParams(filters) });
  }
}
