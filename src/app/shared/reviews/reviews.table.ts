import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Button, ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import { catchError, defer, map, type Observable, throwError } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import {
  REVIEW_REPEAT_CODES,
  REVIEW_STATES,
  ReviewsClient,
  type Review,
} from '../../core/api/reviews.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { announceLoads } from '../announcer';
import { clientName } from '../client-name';
import { feed } from '../feed';
import { FilterDay } from '../filter-day';
import { FocusAddedRow } from '../focus-added-row';
import { readPeriodNote } from '../period';
import { PeriodNoteLine } from '../period-note';
import { reasonAction } from '../reason-dialog/reason-action';
import { ReasonDialog } from '../reason-dialog/reason-dialog';
import type { SentAction } from '../sent-action';
import { ShownNamePipe } from '../shown-name';
import { formatVenueDateTime } from '../venue-date';
import { ratedProfiles } from './rated-profiles';
import type { ReviewFilterName, ReviewsFeed } from './reviews.feed';
import { NO_REVIEW_FILTERS, parseReviewFilters, toQueryParams, type ReviewFilters } from './review-filters';

/** The відгук as the action left it, or as read anew when it was already so before the action. */
type ModerationOutcome = { review: Review; alreadyDone: boolean };

/**
 * Відгуки of one Салон, of one Майстер, of one Майстер inside one Салон, or of one Клієнт: the
 * стрічка модерації and the «Відгуки» tab of every card, which are the same table.
 *
 * Whose reviews these are lives entirely in `feed` — its address, and which of the filters it can
 * be asked for; the filters themselves live in the address, so a view can be linked to. The one
 * thing the table does **not** offer is editing: a review's words and scores are the Клієнт's, and
 * the platform may only take them off the shop window.
 *
 * Every action answers with the whole review, so the row redraws from the answer rather than from a
 * re-read of the list — under a state filter that would make the row vanish from under the dialog
 * that just changed it.
 */
@Component({
  selector: 'app-reviews',
  imports: [
    Button,
    ButtonDirective,
    FilterDay,
    FocusAddedRow,
    FormsModule,
    InputText,
    PeriodNoteLine,
    ReasonDialog,
    RouterLink,
    Select,
    ShownNamePipe,
    Tag,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'moderation-page' },
  templateUrl: './reviews.table.html',
})
export class ReviewsTable {
  /** Whose reviews these are, and what the endpoint behind them accepts. */
  readonly feed = input.required<ReviewsFeed>();

  /**
   * The clock every row is printed on, and the one the day filters are cut on.
   *
   * Inside a card it is the venue's — the administrator talks to the owner about «вчора ввечері»
   * in the Салон's zone. On the наскрізна стрічка, which spans venues, it is the platform's. It is
   * never the browser's, which moves with whoever opens the link.
   */
  readonly timezone = input.required<string>();

  /** A review was hidden or returned, so the ratings it counts in have changed. */
  readonly moderated = output<void>();

  /** Moderation is one address whatever feed the review was found in (`/admin/reviews/{id}/…`). */
  private readonly client = inject(ReviewsClient);
  private readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** A control is drawn only when the open feed can actually be asked for it. */
  protected readonly shows = (filter: ReviewFilterName): boolean => this.feed().filters.includes(filter);

  protected readonly filters = toSignal(this.route.queryParamMap.pipe(map(parseReviewFilters)), {
    initialValue: parseReviewFilters(this.route.snapshot.queryParamMap),
  });
  /** An end the address has before its start; the next filter writes the address without it. */
  protected readonly periodNote = toSignal(this.route.queryParamMap.pipe(map(readPeriodNote)), {
    initialValue: readPeriodNote(this.route.snapshot.queryParamMap),
  });
  protected readonly filtered = computed(() =>
    this.feed().filters.some((name) => this.filters()[name] !== null),
  );

  /**
   * A new feed or new filters start it over, and a page asked under the old ones is dropped;
   * «Оновити» starts it over once the new first page has come.
   */
  protected readonly reviews = feed({
    query: () => ({ source: this.feed(), timezone: this.timezone(), filters: this.filters() }),
    read: ({ source, timezone, filters }, cursor) => source.list(filters, timezone, cursor),
  });
  /** The rows read so far, for a host that takes from them the name of whom it narrowed them to. */
  readonly items = this.reviews.items;
  /** Why the table is empty: with pages left, the filters may have emptied only the ones read. */
  protected readonly emptyKey = computed((): TranslationKey => {
    if (this.reviews.hasMore()) {
      return 'reviews.emptyPage';
    }
    return this.filtered() ? 'reviews.emptyFiltered' : 'reviews.empty';
  });
  /** Reviews an action has answered with since this list was read, by id: drawn as answered. */
  private readonly answered = this.reviews.listState<ReadonlyMap<string, Review>>(new Map());

  /**
   * Приховання, or its undoing, of the review the dialog is open on. It belongs to the list it was
   * taken in: a new list — other filters, an answered «Оновити» — does not take its answer in, and
   * closes its dialog with the reason typed in it. So its buttons wait while the feed is being read.
   * Returning a review only undoes the platform's own decision, so it is owed no explanation.
   *
   * No retry can hide a review that is hidden already, by another administrator or in another tab,
   * nor return a returned one. So after such a refusal this one review is read anew, and taken in as
   * the answer once it shows that it is as asked. Any other refusal leaves the dialog open with the
   * reason as typed.
   */
  protected readonly moderation = reasonAction({
    scope: this.reviews.scope,
    run: (reason, review: Review, sent) =>
      (review.hiddenAt
        ? this.client.unhide(review.reviewId, reason || undefined, sent.context())
        : this.client.hide(review.reviewId, reason, sent.context())
      ).pipe(
        map((updated): ModerationOutcome => ({ review: updated, alreadyDone: false })),
        catchError((error: unknown) =>
          error instanceof ApiError && REVIEW_REPEAT_CODES.includes(error.code)
            ? this.checkDone(review, error, sent)
            : throwError(() => error),
        ),
      ),
    about: (review) => (review.clientDeleted ? null : review.clientName),
    accept: ({ review }) => {
      this.answered.update((answered) => new Map(answered).set(review.reviewId, review));
      this.moderated.emit();
    },
    toast: ({ review, alreadyDone }) => {
      if (alreadyDone) {
        return {
          key: review.hiddenAt ? 'reviews.hide.already' : 'reviews.unhide.already',
          warn: true,
        };
      }
      return review.hiddenAt ? 'reviews.hide.done' : 'reviews.unhide.done';
    },
    reasonRequired: (review) => !review.hiddenAt,
  });

  protected readonly ratingOptions = [5, 4, 3, 2, 1].map((value) => ({
    value,
    label: String(value),
  }));
  protected readonly stateOptions = computed(() =>
    REVIEW_STATES.map((value) => ({ value, label: this.i18n.t(`reviews.state.${value}`) })),
  );

  protected readonly rows = computed(() => {
    const locale = this.i18n.locale();
    const timezone = this.timezone();
    return (
      this.reviews.items()?.map((row) => {
        const review = this.answered().get(row.reviewId) ?? row;
        return {
          review,
          when: formatVenueDateTime(review.createdAt, locale, timezone),
          rated: ratedProfiles(review),
          masterRating: String(review.masterRating),
          // A visit to a Незалежний майстер rates no Салон; the equal number the row carries would
          // read as one.
          salonRating: review.salonId ? String(review.salonRating) : '—',
          hidden: review.hiddenAt !== null,
        };
      }) ?? null
    );
  });

  constructor() {
    announceLoads(() => (this.reviews.arrived() ? 'announce.loaded' : null));
  }

  /**
   * Reads the review anew, to see that it is already as asked. If the read fails, or does not show
   * that, the refusal stands, and is worded here: the interceptor has left it unsaid.
   */
  private checkDone(
    asked: Review,
    refusal: ApiError,
    sent: SentAction,
  ): Observable<ModerationOutcome> {
    // `defer`: a review with a damaged `createdAt` cannot be looked for, which is a failed read too.
    return defer(() => this.client.readAnew(asked)).pipe(
      map((review): ModerationOutcome => {
        const moved = review && Boolean(review.hiddenAt) !== Boolean(asked.hiddenAt);
        if (!moved) {
          throw refusal;
        }
        return { review, alreadyDone: true };
      }),
      catchError(() => {
        sent.refuse(refusal.code);
        return throwError(() => refusal);
      }),
    );
  }

  /** Who wrote a review, in the row and in the dialog alike. */
  protected authorOf(review: Review): string {
    return clientName(this.i18n, review.clientName, review.clientDeleted === true);
  }

  /**
   * What the dialog says about a review: whose rating moves and, before it is hidden, who is told
   * the reason. It goes by the review, not by the feed: a Клієнт's reviews are of both kinds.
   */
  protected messageKey({ hiddenAt, salonId }: Review): TranslationKey {
    if (hiddenAt) {
      return salonId ? 'reviews.unhide.message' : 'reviews.unhide.message.independentMaster';
    }
    return salonId ? 'reviews.hide.message' : 'reviews.hide.message.independentMaster';
  }

  protected setFilter(change: Partial<ReviewFilters>): void {
    // A cleared date input reports '', a cleared select `null`.
    const normalised = Object.fromEntries(
      Object.entries(change).map(([key, value]) => [key, value === '' ? null : value]),
    );
    this.navigate({ ...this.filters(), ...normalised });
  }

  protected resetFilters(): void {
    this.navigate(NO_REVIEW_FILTERS);
  }

  private navigate(filters: ReviewFilters): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: toQueryParams(filters),
      queryParamsHandling: 'merge',
    });
  }
}
