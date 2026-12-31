import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { tap } from 'rxjs';
import type { ApiError } from '../../core/api/api-error';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { SalonMastersClient } from '../../core/api/salon-masters.client';
import { salonMasterClientVisibility } from '../../shared/client-visibility/client-visibility';
import { ClientVisibilityFields } from '../../shared/client-visibility/client-visibility.fields';
import { EditFocus } from '../../shared/edit-focus';
import { formatPercent } from '../../shared/percent';
import { PersonAvatar } from '../../shared/person-avatar';
import { listLevel } from '../../shared/profile-card/card-lifetime';
import { cardDates, loadedCard } from '../../shared/profile-card/loaded-card';
import { formatRating } from '../../shared/rating';
import { reasonAction } from '../../shared/reason-dialog/reason-action';
import { ReasonDialog } from '../../shared/reason-dialog/reason-dialog';
import { ShownNamePipe } from '../../shared/shown-name';
import { specializationLabel } from '../../shared/specialization';
import { isOverActiveAppointments } from './active-appointments';
import { ActiveAppointmentsView } from './active-appointments.view';
import { waitingProposal } from './commission-proposal';
import { CommissionProposalLine } from './commission-proposal.line';
import { commissionWithdrawal } from './commission-withdrawal';
import { canRemoveFromRoster, hasLeftSalon, SALON_MASTER_CARD } from './salon-master-card';
import { SalonMasterForm } from './salon-master.form';

/**
 * Профіль of a Майстер салону — the data of his link to the Салон: read first, edited on demand,
 * never inside a Видалений salon. The link's status is shown and never edited here: a collaboration
 * starts with an Інвайт and ends with removal from the Ростер — which is offered here, in a
 * Видалений salon too (that is where masters get stranded), and never for the Власник-майстер.
 * The horizon and the Видимість are his Салон's, and while he is on its Ростер the card says so.
 */
@Component({
  selector: 'app-salon-master-profile-tab',
  imports: [
    ActiveAppointmentsView,
    ButtonDirective,
    ClientVisibilityFields,
    CommissionProposalLine,
    EditFocus,
    PersonAvatar,
    ReasonDialog,
    SalonMasterForm,
    ShownNamePipe,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editing()) {
      <app-salon-master-form
        appEditFocus="master-edit"
        [withdrawal]="withdrawal"
        (closed)="editing.set(false)"
      />
    } @else {
      @let master = profile();
      <div class="mb-3 flex flex-wrap max-w-4xl justify-end gap-2">
        @if (canRemove()) {
          <button
            pButton
            type="button"
            size="small"
            severity="danger"
            icon="pi pi-user-minus"
            data-testid="master-remove"
            [outlined]="true"
            [label]="'salonMaster.remove.open' | t"
            (click)="askRemoval()"
          ></button>
        }
        @if (scope().writable) {
          <button
            pButton
            type="button"
            size="small"
            icon="pi pi-pencil"
            id="master-edit"
            data-testid="master-edit"
            [label]="'salon.edit.open' | t"
            (click)="editing.set(true)"
          ></button>
        }
      </div>
      <app-reason-dialog
        titleKey="salonMaster.remove.title"
        confirmLabelKey="salonMaster.remove.confirm"
        [busy]="removal.busy()"
        [visible]="removal.open()"
        (visibleChange)="$event || removal.dismiss()"
        (confirmed)="removal.confirm($event)"
      >
        {{
          'salonMaster.remove.message'
            | t: { master: (master.masterName | shownName), salon: (salon().name | shownName) }
        }}
        @if (appointmentsRefusal(); as refusal) {
          <app-active-appointments
            class="mt-3"
            [refusal]="refusal"
            [salonId]="salon().salonId"
            [masterId]="master.masterId"
          />
        }
      </app-reason-dialog>
      <dl class="profile-fields">
        <dt class="text-muted">{{ 'master.field.name' | t }}</dt>
        <dd class="flex items-center gap-3" data-testid="field-name">
          <!-- Without an avatar the name stands alone; the sign is for one that is gone. -->
          @if (master.masterAvatar) {
            <app-person-avatar class="size-10" [url]="master.masterAvatar" />
          }
          {{ master.masterName | shownName }}
        </dd>

        <dt class="text-muted">{{ 'master.field.email' | t }}</dt>
        <dd data-testid="field-email">{{ master.email || '—' }}</dd>

        <dt class="text-muted">{{ 'master.field.specialization' | t }}</dt>
        <dd data-testid="field-specialization">{{ specialization() }}</dd>

        <dt class="text-muted">{{ 'master.field.status' | t }}</dt>
        <dd data-testid="field-status">{{ statusKey() | t }}</dd>

        <dt class="text-muted">{{ 'master.field.commissionPercent' | t }}</dt>
        <dd #commissionInForce data-testid="field-commission">{{ commission() }}</dd>
        @if (proposal(); as waiting) {
          <dd class="field-hint" data-testid="commission-proposal">
            <app-commission-proposal
              textId="commission-proposal-text"
              [proposal]="waiting"
              [withdrawal]="withdrawal"
              [focusAfter]="commissionInForce"
            />
          </dd>
        }

        <dt class="text-muted">{{ 'master.field.bookingHorizon' | t }}</dt>
        <dd data-testid="field-bookingHorizon">
          {{ 'salon.value.days' | t: { count: master.bookingForwardDays } }}
        </dd>
        @if (master.status === 'ACTIVE') {
          <dd class="field-hint text-xs text-muted" data-testid="horizon-decided-by-salon">
            {{ 'salonMaster.horizonDecidedBySalon' | t }}
          </dd>
        }

        @if (clientVisibility(); as visibility) {
          <app-client-visibility-fields [view]="visibility" />
        }

        <dt class="text-muted">{{ 'salon.field.rating' | t }}</dt>
        <dd data-testid="field-rating">
          {{ rating() }} · {{ 'salon.value.reviews' | t: { count: master.reviewCount } }}
        </dd>

        <dt class="text-muted">{{ 'master.field.joinedAt' | t }}</dt>
        <dd data-testid="field-joinedAt">{{ joinedAt() }}</dd>

        <dt class="text-muted">{{ 'salon.field.updatedAt' | t }}</dt>
        <dd data-testid="field-updatedAt">{{ updatedAt() }}</dd>
      </dl>
      <p class="mt-2 text-xs text-muted">
        {{ 'salon.datesInVenueZone' | t: { timezone: scope().timezone } }}
      </p>
    }
  `,
})
export class SalonMasterProfileTab {
  private readonly i18n = inject(I18nService);
  private readonly masters = inject(SalonMastersClient);
  private readonly dates = cardDates();
  private readonly card = loadedCard(SALON_MASTER_CARD);

  protected readonly profile = this.card.profile;
  protected readonly salon = this.card.context;
  protected readonly scope = this.card.scope;
  protected readonly editing = signal(false);

  private readonly level = listLevel();
  /**
   * The last removal was refused over active Записи, and the dialog says so. Kept as the dialog
   * closes, so that nothing goes from it as it fades out; the next opening starts without it.
   */
  protected readonly appointmentsRefusal = this.level.state<ApiError | null>(null);

  /**
   * Вилучення з Ростеру. The link stays on the Ростер as an ended one, so the card stays open on it
   * with the status the answer brings, and reads the rest again: the link has another `updatedAt`.
   *
   * A refusal over active Записи is worded here, since the client leaves it unsaid: in the dialog,
   * or as any other refusal once this tab, and the dialog with it, has been left.
   *
   * He may have left by himself, or been removed in another tab: then there is nobody to remove.
   */
  protected readonly removal = reasonAction({
    run: (reason, _subject, sent) => {
      const { salonId } = this.salon();
      const { masterId } = this.profile();
      const tabIsOpen = this.level.thisOpening();
      this.appointmentsRefusal.set(null);
      return this.card.attempt(
        this.card
          .change(
            this.masters.remove(salonId, masterId, reason, sent.context()),
            (master, { status }) => ({ ...master, status }),
          )
          .pipe(
            tap({
              error: (error: unknown) => {
                if (!isOverActiveAppointments(error)) {
                  return;
                }
                if (tabIsOpen()) {
                  this.appointmentsRefusal.set(error);
                } else {
                  sent.refuse(error.code);
                }
              },
            }),
          ),
        sent,
        {
          codes: ['NOT_FOUND'],
          overtaken: ({ profile }) =>
            hasLeftSalon(profile) ? { key: 'salonMaster.remove.already', warn: true } : null,
        },
      );
    },
    about: () => this.card.subject(),
    accept: ({ overtaken }) => {
      if (!overtaken) {
        this.card.refresh();
      }
    },
    toast: (end) => (end.overtaken ? end.toast : 'salonMaster.remove.done'),
  });

  /** One for the card and its form, so that leaving the form does not offer it again on its way. */
  protected readonly withdrawal = commissionWithdrawal();
  private readonly proposalLine = viewChild(CommissionProposalLine);

  protected readonly canRemove = computed(() => canRemoveFromRoster(this.profile()));

  /**
   * Видимість: his Салон's while he is on its Ростер — read from the Салон's card, shown and never
   * changed here; nothing once the collaboration has ended.
   */
  protected readonly clientVisibility = computed(() =>
    salonMasterClientVisibility(this.profile(), this.salon()),
  );

  protected readonly specialization = computed(() =>
    specializationLabel(this.i18n, this.profile().specialization),
  );
  protected readonly statusKey = computed<TranslationKey>(
    () => `roster.status.${this.profile().status}`,
  );
  protected readonly commission = computed(() =>
    formatPercent(this.i18n.locale(), this.profile().commissionPercent),
  );
  /** A new Комісія that is only proposed so far, beside the one in force. */
  protected readonly proposal = computed(() => waitingProposal(this.profile()));
  protected readonly rating = computed(() => {
    const master = this.profile();
    return formatRating(this.i18n.locale(), master.rating, master.reviewCount);
  });
  protected readonly joinedAt = computed(() => this.dates.day(this.profile().joinedAt));
  protected readonly updatedAt = computed(() => this.dates.dateTime(this.profile().updatedAt));

  constructor() {
    effect(() => {
      if (!this.withdrawal.offered()) {
        untracked(this.proposalLine)?.handOverFocus();
      }
    });
  }

  protected askRemoval(): void {
    this.appointmentsRefusal.set(null);
    this.removal.ask();
  }
}
