import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Button, ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Select } from 'primeng/select';
import { filter, map } from 'rxjs';
import {
  ACTIVITY_OUTCOMES,
  ACTIVITY_ROLE_FILTERS,
  ACTIVITY_SERVICES,
} from '../../core/api/activity.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { activityFeed } from '../../shared/activity/activity-feed';
import { ActivityTable } from '../../shared/activity/activity.table';
import {
  ACTIVITY_ROUTE_KEY_PREFIX,
  activityRoleLabel,
  activityRouteLabel,
} from '../../shared/activity/activity-wording';
import { announceLoads } from '../../shared/announcer';
import { chosenLabel } from '../../shared/chosen-label';
import { FieldError } from '../../shared/field-error';
import { FilterDay } from '../../shared/filter-day';
import type { PeriodNote } from '../../shared/period';
import { handedOverNote, PeriodNoteLine } from '../../shared/period-note';
import { PLATFORM_TIME_ZONE } from '../../shared/platform-clock';
import { venueToday } from '../../shared/venue-date';
import {
  type ActivityLogFilterChange,
  type ActivityLogFilters,
  activityPeriodNote,
  changeFilters,
  changeNote,
  isPeriodTooLong,
  NO_ACTIVITY_LOG_FILTERS,
  openPeriod,
  parseActivityLogFilters,
  takesTyped,
  toApiFilters,
  toQueryParams,
  type TypedFilter,
} from './activity-log-filters';

/** The input of a typed filter while it holds a text the filter does not take. */
type RefusedFields = Record<TypedFilter, HTMLInputElement | null>;

const NOTHING_REFUSED: RefusedFields = { account: null, place: null };

/**
 * «Журнал активності»: every change anybody made on the platform and every request that failed,
 * newest first — today unless the address names a period, narrowed by an account, a Місце, a role,
 * an outcome, a service or an action. Built as the «Журнал дій» is: the address owns the filters, so
 * a copied link reopens the same view, and the backend does the filtering and hands the log over a
 * page at a time. Its entries read as on a card's «Активність» (`ActivityTable`).
 */
@Component({
  selector: 'app-activity-log-page',
  imports: [
    ActivityTable,
    Button,
    ButtonDirective,
    FieldError,
    FilterDay,
    FormsModule,
    InputText,
    PeriodNoteLine,
    Select,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'moderation-page' },
  templateUrl: './activity-log.page.html',
})
export class ActivityLogPage {
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly filters = toSignal(this.route.queryParamMap.pipe(map(parseActivityLogFilters)), {
    initialValue: parseActivityLogFilters(this.route.snapshot.queryParamMap),
  });
  /** The end a typed one went past comes with the navigation, a link’s dates with the address. */
  protected readonly periodNote = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => handedOverNote(this.router) ?? activityPeriodNote(params)),
    ),
    { initialValue: activityPeriodNote(this.route.snapshot.queryParamMap) },
  );
  protected readonly filtered = computed(() => Object.values(this.filters()).some((value) => value !== null));
  /** «Today», or «all that is kept» for an account or a Місце, while no period is set. */
  protected readonly openPeriod = computed(() => openPeriod(this.filters()));

  protected readonly roleOptions = computed(() =>
    ACTIVITY_ROLE_FILTERS.map((value) => ({
      value,
      label:
        value === 'anonymous'
          ? this.i18n.t('activityLog.anonymous')
          : activityRoleLabel(this.i18n, value),
    })),
  );
  protected readonly outcomeOptions = computed(() =>
    ACTIVITY_OUTCOMES.map((value) => ({ value, label: this.i18n.t(`activityLog.outcome.${value}`) })),
  );
  protected readonly serviceOptions = computed(() =>
    ACTIVITY_SERVICES.map((value) => ({ value, label: this.i18n.t(`activityLog.service.${value}`) })),
  );

  /** How many times «Оновити» was pressed. */
  private readonly refreshes = signal(0);
  /** The filters as the backend is asked for them: one object for as long as they stand. */
  private readonly apiFilters = computed(() => toApiFilters(this.filters()));
  /**
   * What the backend is asked, or `null` for a period it would refuse as too long. Worked out anew
   * for new filters and for «Оновити», since the days are counted up to today and today moves on.
   */
  private readonly query = computed(() => {
    this.refreshes();
    return isPeriodTooLong(this.filters(), venueToday(PLATFORM_TIME_ZONE))
      ? null
      : this.apiFilters();
  });
  protected readonly periodTooLong = computed(() => this.query() === null);

  /** Every new `query` starts the log over at once; a page asked under the old one is dropped. */
  protected readonly log = activityFeed(this.query);

  /** The actions the dictionaries word, in their order. */
  private readonly wordedRoutes = this.i18n.wordedUnder(ACTIVITY_ROUTE_KEY_PREFIX);
  /**
   * What the action filter offers: the worded actions, then any other the rows shown carry and the
   * one the address names — an action not worded yet can be picked once it is seen.
   */
  protected readonly routeOptions = computed(() => {
    const seen = (this.log.items() ?? []).map((entry) => entry.route);
    const chosen = this.filters().route;
    const routes = [...new Set([...this.wordedRoutes, ...seen, ...(chosen ? [chosen] : [])])];
    return routes.map((value) => ({ value, label: activityRouteLabel(this.i18n, value) }));
  });
  protected readonly chosenLabel = chosenLabel;

  /**
   * The fields that keep a text which is not applied; the page says why. No filter holds that text,
   * so no binding takes it off the screen: `dropRefused` does.
   */
  protected readonly refused = signal(NOTHING_REFUSED);

  constructor() {
    // The table tells of what it has read; this stands in its place when nothing is asked.
    announceLoads(() => (this.periodTooLong() ? 'error.ACTIVITY_PERIOD_TOO_LONG' : null));

    // Back and the menu bring other filters, and the fields show those. A filter chosen on the page
    // is applied beside a refused text, which goes on waiting to be corrected: only the page's own
    // navigations are relative to its route.
    this.route.queryParamMap
      .pipe(
        filter(() => this.router.currentNavigation()?.extras.relativeTo !== this.route),
        takeUntilDestroyed(),
      )
      .subscribe((params) => this.dropRefused(parseActivityLogFilters(params)));
  }

  protected setFilter(change: ActivityLogFilterChange): void {
    this.navigate(changeFilters(this.filters(), change), changeNote(this.filters(), change));
  }

  /**
   * A typed account or Місце, once the input is left. What the field does not take stays in it and
   * leaves the filter as it was. Otherwise the input is set to what the filter became, trimmed,
   * since the address may not change at all.
   */
  protected setTyped(name: TypedFilter, event: Event): void {
    const input = event.target as HTMLInputElement;
    const taken = takesTyped(this.filters(), name, input.value);
    this.refused.update((refused) => ({ ...refused, [name]: taken ? null : input }));
    if (!taken) {
      return;
    }
    const next = changeFilters(this.filters(), { [name]: input.value });
    input.value = next[name] ?? '';
    this.navigate(next);
  }

  /**
   * Asks the same question anew, unless today has made it another one: a period that is too long by
   * now, or no longer is, starts the log over by itself.
   */
  protected refresh(): void {
    const asked = this.query();
    this.refreshes.update((presses) => presses + 1);
    if (this.query() === asked) {
      this.log.reload();
    }
  }

  protected resetFilters(): void {
    this.dropRefused(NO_ACTIVITY_LOG_FILTERS);
    this.navigate(NO_ACTIVITY_LOG_FILTERS);
  }

  private dropRefused(filters: ActivityLogFilters): void {
    const { account, place } = this.refused();
    if (account) {
      account.value = filters.account ?? '';
    }
    if (place) {
      place.value = filters.place ?? '';
    }
    this.refused.set(NOTHING_REFUSED);
  }

  private navigate(filters: ActivityLogFilters, info: PeriodNote | null = null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: toQueryParams(filters),
      info,
    });
  }
}
