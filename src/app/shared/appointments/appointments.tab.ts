import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { InputText } from 'primeng/inputtext';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import { filter, map, skip, startWith, Subject, switchMap, tap } from 'rxjs';
import {
  type Appointment,
  APPOINTMENT_STATUS_SEVERITY,
  APPOINTMENT_STATUSES,
  AppointmentsClient,
} from '../../core/api/appointments.client';
import { SalonMastersClient } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../announcer';
import { FilterDay } from '../filter-day';
import { LoadFailed, retriedOn } from '../load-failed';
import type { PeriodNote } from '../period';
import { handedOverNote, PeriodNoteLine } from '../period-note';
import { LOADED_CARD } from '../profile-card/loaded-card';
import { FocusOnChosen } from '../profile-picker/focus-on-chosen';
import { nameInRows } from '../profile-picker/name-in-rows';
import { pickerList } from '../profile-picker/picker-list';
import { withChosen } from '../profile-picker/profile-options';
import { shownName, ShownNamePipe, shownNames } from '../shown-name';
import { formatVenueDateTime, venueToday } from '../venue-date';
import { appointmentStatusLabel, formatPrice } from './appointment-wording';
import { AppointmentDetailsPanel } from './appointment-details';
import { AppointmentDetailsFailed } from './appointment-details-failed';
import {
  AppointmentInteraction,
  provideAppointmentInteraction,
} from './appointment-interaction';
import {
  type AppointmentFilters,
  appointmentPeriodNote,
  isStaleBooking,
  matchesAddress,
  parseAppointmentFilters,
  toApiQuery,
  toQueryParams,
} from './appointment-filters';

/**
 * Записи of the profile a card is open on — a Салон, a Майстер салону or a Незалежний майстер: the
 * window the reader asked for, soonest first, each row opening into the whole Запис.
 *
 * A Запис is never **made** here — there is no «new» button and no endpoint behind one: a Запис is
 * made by a Клієнт or by the business, never by the platform. Acting on one that exists is the
 * open card's own business (`app-appointment-details`); which Запис is open, its read and where an
 * action's answer lands belong to `AppointmentInteraction`, and every new window is a new list. So
 * is the same window after a масове скасування from the card's header.
 *
 * Whose Записи these are, and on whose clock, is the card's scope; the filters live in the
 * address, so a view can be linked to.
 */
@Component({
  selector: 'app-appointments',
  imports: [
    AppointmentDetailsFailed,
    AppointmentDetailsPanel,
    FilterDay,
    FocusOnChosen,
    FormsModule,
    InputText,
    LoadFailed,
    PeriodNoteLine,
    Select,
    ShownNamePipe,
    Tag,
    TranslatePipe,
  ],
  providers: [provideAppointmentInteraction('soonestFirst')],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (filters(); as filters) {
      <div class="appointment-filters mb-4 flex flex-wrap items-end gap-3">
        <label class="flex flex-col gap-1 text-xs text-muted">
          {{ 'appointments.filter.from' | t }}
          <input
            pInputText
            appFilterDay
            type="date"
            data-testid="appointments-filter-from"
            [max]="filters.to"
            [day]="filters.from"
            (dayChange)="setFilter({ from: $event })"
          />
        </label>
        <label class="flex flex-col gap-1 text-xs text-muted">
          {{ 'appointments.filter.to' | t }}
          <input
            pInputText
            appFilterDay
            type="date"
            data-testid="appointments-filter-to"
            [min]="filters.from"
            [day]="filters.to"
            (dayChange)="setFilter({ to: $event })"
          />
        </label>
        <p-select
          data-testid="appointments-filter-status"
          class="w-52"
          optionLabel="label"
          optionValue="value"
          [options]="statusOptions()"
          [showClear]="true"
          [placeholder]="'appointments.filter.status' | t"
          [ariaLabel]="'appointments.filter.status' | t"
          [ngModel]="filters.status"
          (ngModelChange)="setFilter({ status: $event })"
        />
        @if (showMaster()) {
          <p-select
            appFocusOnChosen
            data-testid="appointments-filter-master"
            class="w-64"
            optionLabel="name"
            optionValue="id"
            [options]="masterOptions()"
            [loading]="masters.profiles() === null"
            [emptyMessage]="masters.note()"
            [showClear]="true"
            [placeholder]="'appointments.filter.master' | t"
            [ariaLabel]="'appointments.filter.master' | t"
            [tooltip]="chosenMaster()"
            tooltipPosition="top"
            [ngModel]="filters.masterId"
            (ngModelChange)="setFilter({ masterId: $event })"
            (onShow)="masters.opened()"
          >
            <ng-template #footer>
              <!-- As in ProfilePicker: with somebody to offer the list says nothing itself. -->
              @if (masters.note() && masterOptions().length) {
                <p class="picker-note">{{ masters.note() }}</p>
              }
            </ng-template>
          </p-select>
        }
      </div>
      <app-period-note [note]="periodNote()" />

      @if (rows(); as rows) {
        <div class="profile-table-scroll" tabindex="0" role="region" [attr.aria-label]="'nav.appointments' | t"><table class="profile-data-table appointments-table">
          <thead class="text-xs text-muted">
            <tr class="border-b border-divider">
              <th class="w-10 px-3 py-3"></th>
              <th class="px-4 py-3 font-normal">{{ 'appointments.column.when' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'appointments.column.client' | t }}</th>
              @if (showMaster()) {
                <th class="px-4 py-3 font-normal">{{ 'appointments.column.master' | t }}</th>
              }
              <th class="px-4 py-3 font-normal">{{ 'appointments.column.services' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'appointments.column.price' | t }}</th>
              <th class="px-4 py-3 font-normal">{{ 'appointments.column.status' | t }}</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows; track row.appointment.appointmentId) {
              @let open = interaction.isOpen(row.appointment.appointmentId);
              <tr
                class="cursor-pointer border-b border-divider last:border-0 hover:bg-raised"
                data-testid="appointment-row"
                [class.appointment-stale]="row.stale"
                (click)="interaction.toggle(row.appointment.appointmentId)"
              >
                <td class="px-3 py-3">
                  <button
                    type="button"
                    class="appointment-toggle pi text-muted"
                    data-testid="appointment-row-toggle"
                    [class.pi-chevron-right]="!open"
                    [class.pi-chevron-down]="open"
                    [attr.aria-expanded]="open"
                    [attr.aria-label]="'appointments.details.open' | t"
                  ></button>
                </td>
                <td class="px-4 py-3 whitespace-nowrap">
                  <span data-testid="appointment-row-when">{{ row.when }}</span>
                  @if (row.stale) {
                    <p class="text-xs text-warning whitespace-normal" data-testid="appointment-row-stale">
                      {{ 'appointments.stale' | t }}
                    </p>
                  }
                </td>
                <td class="px-4 py-3" data-testid="appointment-row-client">
                  {{ row.appointment.clientName | shownName }}
                </td>
                @if (showMaster()) {
                  <td class="px-4 py-3" data-testid="appointment-row-master">
                    {{ row.appointment.masterName | shownName }}
                  </td>
                }
                <td class="px-4 py-3" data-testid="appointment-row-services">
                  {{ row.services }}
                  @if (row.appointment.isManual) {
                    <div class="mt-1">
                      <p-tag
                        severity="warn"
                        data-testid="appointment-row-manual"
                        [value]="'appointments.manual' | t"
                      />
                    </div>
                  }
                </td>
                <td class="px-4 py-3 whitespace-nowrap" data-testid="appointment-row-price">
                  {{ row.price }}&nbsp;{{ row.appointment.currency }}
                </td>
                <td class="px-4 py-3">
                  <p-tag data-testid="appointment-row-status" [severity]="row.statusSeverity" [value]="row.status" />
                </td>
              </tr>
              @if (open) {
                <tr class="border-b border-divider bg-raised" data-testid="appointment-details">
                  <td></td>
                  <td class="px-4 py-4" [attr.colspan]="columns()">
                    @if (interaction.opened()?.details; as details) {
                      <app-appointment-details [details]="details" />
                    } @else if (interaction.opened()?.failure) {
                      <app-appointment-details-failed />
                    } @else {
                      <p class="text-muted" data-testid="appointment-details-loading">{{ 'appointments.details.loading' | t }}</p>
                    }
                  </td>
                </tr>
              }
            } @empty {
              <tr>
                <td [attr.colspan]="columns() + 1" class="py-8 text-center text-muted" data-testid="appointments-empty">
                  {{ (filtered() ? 'appointments.emptyFiltered' : 'appointments.empty') | t }}
                </td>
              </tr>
            }
          </tbody>
        </table></div>
        <p class="mt-2 max-w-6xl text-xs text-muted" data-testid="appointments-readonly">
          {{ 'appointments.readonly' | t }}
        </p>
      } @else if (failed()) {
        <app-load-failed testId="appointments-failed" (retry)="retries.next()" />
      } @else {
        <p class="content-state text-muted" role="status" data-testid="appointments-loading">
          {{ 'common.loading' | t }}
        </p>
      }
    }
  `,
})
export class AppointmentsTab implements OnInit {
  private readonly client = inject(AppointmentsClient);
  private readonly rosters = inject(SalonMastersClient);
  private readonly card = inject(LOADED_CARD);
  private readonly scope = this.card.scope;

  protected readonly interaction: AppointmentInteraction<Appointment> = inject(AppointmentInteraction);

  private readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filters = signal<AppointmentFilters | null>(null);
  protected readonly periodNote = signal<PeriodNote | null>(null);
  // The id alone: a card read again has a new scope, but the same Ростер.
  private readonly rosterSalonId = computed(
    () => this.scope().capabilities.roster?.salonId ?? null,
  );
  /** The Ростер, on a card that has one. */
  protected readonly masters = pickerList(() => {
    const salonId = this.rosterSalonId();
    return salonId
      ? this.rosters
          .roster(salonId)
          .pipe(
            map(({ items }) =>
              items.map(({ masterId, masterName }) => ({
                id: masterId,
                // Two of them may have no name, so it is the id here, as in the picker of «Записи».
                name: shownName(masterName, masterId),
              })),
            ),
          )
      : null;
  });
  // Narrowed to a Майстер, every row is his, but for a Запис since found to be another's now.
  private readonly masterNameInRows = nameInRows(
    () => this.filters()?.masterId ?? null,
    () =>
      this.interaction
        .rows()
        ?.filter(({ masterId }) => masterId === this.filters()?.masterId)
        .map(({ masterName }) => masterName),
  );
  /** The Ростер, and the chosen Майстер also when he is not on it. */
  protected readonly masterOptions = computed(() => {
    const masters = this.masters.profiles();
    const chosen = this.filters()?.masterId ?? null;
    // Nobody is unknown to a Ростер that has not answered yet.
    const name = this.masterNameInRows() || (masters ? this.i18n.t('profile.unknown.master') : '');
    return withChosen(masters ?? [], chosen, name);
  });
  /** The whole name, for the tooltip of a field that may cut it. */
  protected readonly chosenMaster = computed(
    () => this.masterOptions().find(({ id }) => id === this.filters()?.masterId)?.name ?? '',
  );
  /** The clock the answered page was cut on — the venue's, as the backend states it. */
  private readonly timezone = signal('');
  protected readonly failed = signal(false);
  protected readonly retries = new Subject<void>();
  /** Each масове скасування from now on. */
  private readonly bulkCancels = toObservable(this.card.upcoming.bulkCancels).pipe(skip(1));

  protected readonly statusOptions = computed(() =>
    APPOINTMENT_STATUSES.map((value) => ({ value, label: this.i18n.t(`appointments.status.${value}`) })),
  );

  /**
   * The Майстер column stands on a Салон's tab and nowhere else — a Майстер's own list would repeat
   * his name on every row. It follows the scope, not the Ростер it is filtered by: a column that
   * appeared only once that read answered would shift the table under the reader.
   */
  protected readonly showMaster = computed(() => this.scope().capabilities.roster !== null);

  /**
   * A filter beside the window is chosen, so an empty list says nothing of the window itself. A
   * Майстер in the address counts only where he is offered as a filter.
   */
  protected readonly filtered = computed(() => {
    const filters = this.filters();
    return Boolean(filters?.status || (this.showMaster() && filters?.masterId));
  });

  /** The columns beside the chevron. */
  protected readonly columns = computed(() => (this.showMaster() ? 6 : 5));

  protected readonly rows = computed(() => {
    const locale = this.i18n.locale();
    const timezone = this.timezone();
    const money = new Intl.NumberFormat(locale);
    const now = new Date();
    return (
      this.interaction.rows()?.map((appointment) => ({
        appointment,
        when: formatVenueDateTime(appointment.startTime, locale, timezone),
        services: shownNames(appointment.serviceNames),
        price: formatPrice(money, appointment.totalPrice),
        status: appointmentStatusLabel(this.i18n, appointment.status),
        statusSeverity: APPOINTMENT_STATUS_SEVERITY[appointment.status] ?? 'secondary',
        // A Запис still «заброньовано» whose time has passed: nobody closed it.
        stale: isStaleBooking(appointment, now),
      })) ?? null
    );
  });

  constructor() {
    announceLoads(() =>
      this.failed() ? 'card.failed' : this.interaction.rows() && 'announce.loaded',
    );
  }

  // Not the constructor: an address the tab rewrites belongs to a navigation that has to finish.
  ngOnInit(): void {
    const scope = this.scope();
    const today = venueToday(scope.timezone);

    this.route.queryParamMap
      .pipe(
        map((params) => ({
          params,
          asked: parseAppointmentFilters(params, today),
          note: appointmentPeriodNote(params, today),
        })),
        // An address that named no window, or one the backend would refuse, is rewritten to the
        // window actually shown — so a copied link reopens this view, not a refusal. What was wrong
        // with it goes along, since the address read next is right.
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
        }),
        switchMap(({ asked }) =>
          this.bulkCancels.pipe(
            startWith(null),
            map(() => asked),
          ),
        ),
        // A new window starts the list over, and so does a масове скасування; the answer to the
        // last question is dropped.
        tap(() => {
          this.failed.set(false);
          this.interaction.show(null);
        }),
        switchMap((asked) =>
          this.client.list(scope, toApiQuery(asked)).pipe(retriedOn(this.retries, this.failed)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        this.timezone.set(page.timezone || scope.timezone);
        this.interaction.show(page.items);
      });
  }

  protected setFilter(change: Partial<AppointmentFilters>): void {
    // A cleared date input reports '' and a cleared select `null`; `toQueryParams` turns both into
    // a parameter the router drops, which is how a filter is unset.
    const asked = { ...this.filters(), ...change } as AppointmentFilters;
    void this.router.navigate([], { relativeTo: this.route, queryParams: toQueryParams(asked) });
  }
}
