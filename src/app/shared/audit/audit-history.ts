import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { AuditClient } from '../../core/api/audit.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../announcer';
import { feed } from '../feed';
import { FocusAddedRow } from '../focus-added-row';
import { LOADED_CARD } from '../profile-card/loaded-card';
import { LoadFailed } from '../load-failed';
import { formatVenueDateTime } from '../venue-date';
import { askedEntry } from './asked-entry';
import { AuditEntryDetails } from './audit-entry-details';
import { auditSalonOf, AuditTargetKind } from './audit-target-kind';

/**
 * «Історія» of a card: the Журнал дій rows about its profile, newest first. Read again every time
 * the tab opens, so an edit saved a moment ago on another tab is already here, and while it is open
 * whenever the card learns that something has happened to the profile (`LoadedCard.revision`): a
 * Блокування or a масове скасування from the header, or what somebody else did before either.
 *
 * Shared by the cards of a Салон, a Майстер of either kind and a Клієнт — they read the same log and
 * must not word it differently. The card's scope says whose rows to ask for and on whose clock to
 * date them; its kind, how an empty one reads. The rows follow the profile, not the place it was
 * changed in: a Майстер салону's include another Салон's, and those of a Незалежний майстер.
 *
 * An address may ask for one of them, which is then shown and marked (`askedEntry`); opened by its
 * tab, the «Історія» marks none.
 */
@Component({
  selector: 'app-audit-history',
  imports: [
    AuditEntryDetails,
    AuditTargetKind,
    ButtonDirective,
    FocusAddedRow,
    LoadFailed,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'moderation-page' },
  template: `
    @if (history.items(); as entries) {
      <div #list class="flex max-w-4xl flex-col gap-3">
        @for (entry of entries; track entry.auditId) {
          <article
            class="audit-history-card rounded-lg border border-divider bg-panel p-4 text-sm"
            data-testid="history-entry"
            [attr.aria-current]="isAsked(entry) ? 'true' : null"
          >
            <header class="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 class="font-semibold">{{ actionLabel(entry.action) }}</h2>
              <span class="text-muted">{{ venueDate(entry.createdAt) }}</span>
              <span class="text-muted">{{ entry.adminEmail || entry.adminId }}</span>
              <!-- The rows of a Майстер follow him from one Салон to another: each says where it was. -->
              @if (salonOf(entry)) {
                <app-audit-target-kind
                  class="text-muted"
                  data-testid="history-target"
                  [entry]="entry"
                />
              }
            </header>
            <app-audit-entry-details [entry]="entry" [timezone]="scope().timezone" />
          </article>
        } @empty {
          <p class="content-state text-muted" data-testid="history-empty">{{ emptyKey | t }}</p>
        }
        @if (history.hasMore()) {
          <div>
            <button
              pButton
              type="button"
              severity="secondary"
              size="small"
              data-testid="history-more"
              [appFocusAddedRow]="list"
              [feed]="history"
              [label]="'history.more' | t"
              [loading]="history.loading()"
              (click)="history.loadMore()"
            ></button>
          </div>
        }
      </div>
    } @else if (history.failed()) {
      <app-load-failed testId="history-failed" alert (retry)="history.reload()" />
    } @else {
      <p class="content-state text-muted" role="status" data-testid="history-loading">{{ 'common.loading' | t }}</p>
    }
  `,
})
export class AuditHistory {
  private readonly i18n = inject(I18nService);
  private readonly client = inject(AuditClient);

  private readonly card = inject(LOADED_CARD);
  protected readonly scope = this.card.scope;
  /** Whose rows: one profile's for as long as the tab stands, whatever changes on it meanwhile. */
  private readonly audit = this.scope().audit;
  protected readonly salonOf = auditSalonOf;
  protected readonly emptyKey = this.card.kind.copy.historyEmpty ?? 'history.empty';

  protected readonly history = feed({
    // The revision makes it a new question: it drops a page on its way, which may be older than the
    // change, and a refused one offers to be read again. `reload` would do neither.
    query: () => ({ ...this.audit, revision: this.card.revision() }),
    read: ({ type, id }, cursor) => this.client.forTarget(type, id, cursor),
  });
  protected readonly isAsked = askedEntry(this.history);

  constructor() {
    announceLoads(() => this.history.items() && 'announce.loaded');
  }

  /** The profile's own clock: every moment of a card is dated on it, never on the browser's. */
  protected venueDate(iso: string): string {
    return formatVenueDateTime(iso, this.i18n.locale(), this.scope().timezone);
  }

  protected actionLabel(action: string): string {
    return this.i18n.optional(`audit.action.${action}`) ?? action;
  }
}
