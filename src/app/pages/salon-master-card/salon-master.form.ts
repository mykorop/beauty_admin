import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import type { SalonMaster } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { AnswerInView } from '../../shared/answer-in-view';
import { concurrentEdit } from '../../shared/concurrent-edit';
import { SAVED_TOAST } from '../../shared/done-toast';
import { FieldError } from '../../shared/field-error';
import { COMMISSION_PERCENT, REASON_MAX_LENGTH } from '../../shared/field-limits';
import { numberWithin } from '../../shared/field-rules';
import { isMarked } from '../../shared/marked-field';
import { NumberField } from '../../shared/number-field';
import { formatPercent } from '../../shared/percent';
import { loadedCard } from '../../shared/profile-card/loaded-card';
import { specializationOptions } from '../../shared/specialization';
import { proposedCommission, waitingProposal } from './commission-proposal';
import { CommissionProposalLine } from './commission-proposal.line';
import type { CommissionWithdrawal } from './commission-withdrawal';
import { buildSalonMasterPatch, toSalonMasterFormValue } from './salon-master-patch';
import { hasLeftSalon, SALON_MASTER_CARD } from './salon-master-card';

/**
 * Editing the link of a Майстер салону: спеціалізація and Комісія — and nothing else; there is no
 * status control here, and the horizon is the Салон's, changed on the Салон's card. Sends only what
 * changed, under the `updatedAt` the card shows (`null` for a link nobody edited yet); if the
 * Власник салону got there first, offers to reload instead of overwriting.
 *
 * A new Комісія is only proposed to the Майстер, on the Салон's behalf, and applies once he agrees:
 * the form and its toast say so, and it shows the proposal that waits already, whoever made it, for
 * a new one takes its place; one made from the panel can be taken back there. That of the
 * Власник-майстер applies at once, with nobody to ask.
 *
 * Once a Майстер has left, nobody changes his Комісія: his past Записи are counted by it. The form
 * then says so in place of the field.
 */
@Component({
  selector: 'app-salon-master-form',
  imports: [
    ReactiveFormsModule,
    AnswerInView,
    ButtonDirective,
    CommissionProposalLine,
    FieldError,
    InputText,
    Message,
    NumberField,
    Select,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      #formElement
      class="profile-fields profile-form"
      data-testid="master-form"
      [formGroup]="form"
      (ngSubmit)="edit.save()"
    >
      <label class="pt-2 text-muted" for="edit-specialization">{{
        'master.field.specialization' | t
      }}</label>
      <p-select
        inputId="edit-specialization"
        data-testid="edit-specialization"
        formControlName="specialization"
        optionLabel="label"
        optionValue="value"
        [ariaLabel]="'master.field.specialization' | t"
        [options]="specializationOptions()"
        [readonly]="edit.busy()"
        [invalid]="invalid('specialization')"
        [pt]="{
          label: {
            'aria-describedby': 'edit-specialization-error',
            'aria-invalid': invalid('specialization'),
          },
        }"
      />
      @if (invalid('specialization')) {
        <app-field-error
          class="field-hint"
          id="edit-specialization-error"
          key="field.error.choice"
          [refusal]="edit.refusal('specialization')"
        />
      }

      @if (commissionFixed()) {
        <p class="field-wide text-sm text-muted" data-testid="commission-fixed">
          {{ 'error.COLLABORATION_ENDED' | t }}
        </p>
      } @else {
        <label class="pt-2 text-muted" for="edit-commissionPercent">{{
          'master.field.commissionPercent' | t
        }}</label>
        <input
          pInputText
          id="edit-commissionPercent"
          data-testid="edit-commissionPercent"
          appNumberField="decimal"
          formControlName="commissionPercent"
          aria-describedby="edit-commissionPercent-error edit-commissionPercent-proposal edit-commissionPercent-hint"
          [readonly]="edit.busy()"
          [invalid]="invalid('commissionPercent')"
          [attr.aria-invalid]="invalid('commissionPercent')"
        />
        @if (invalid('commissionPercent')) {
          <app-field-error
            class="field-hint"
            id="edit-commissionPercent-error"
            key="field.error.percent"
            [refusal]="edit.refusal('commissionPercent')"
          />
        }
        @if (!profile().isOwner) {
          <div
            class="field-hint flex flex-col gap-2 text-xs text-muted"
            data-testid="commission-hint"
          >
            @let waiting = proposal();
            @if (waiting) {
              <app-commission-proposal
                class="text-ink"
                textId="edit-commissionPercent-proposal"
                [proposal]="waiting"
                [withdrawal]="withdrawal()"
                [held]="edit.busy()"
                [focusAfter]="formElement"
              />
            }
            <div class="flex flex-col gap-1" id="edit-commissionPercent-hint">
              @if (waiting?.proposedBy === 'master') {
                <p>{{ 'salonMaster.edit.replacesRequest' | t }}</p>
              } @else if (waiting) {
                <p>
                  {{ 'salonMaster.edit.replacesProposal' | t }}
                  @if (!waiting.viaAdmin) {
                    {{ 'salonMaster.edit.salonMayWithdraw' | t }}
                  }
                </p>
              }
              <p>{{ 'salonMaster.edit.commissionHint' | t }}</p>
            </div>
          </div>
        }
      }

      <label class="pt-2 text-muted" for="edit-reason">{{ 'salon.edit.reason' | t }}</label>
      <input
        pInputText
        id="edit-reason"
        data-testid="edit-reason"
        aria-describedby="edit-reason-error"
        [formControl]="edit.reason"
        [readonly]="edit.busy()"
        [invalid]="edit.reasonMarked()"
        [attr.aria-invalid]="edit.reasonMarked()"
      />
      @if (edit.reasonMarked()) {
        <app-field-error
          class="field-hint"
          id="edit-reason-error"
          key="field.error.optionalText"
          [params]="limits.reason"
        />
      }

      <p class="field-wide text-xs text-muted">{{ 'salonMaster.edit.statusHint' | t }}</p>

      @if (edit.conflict()) {
        <p-message
          appAnswerInView
          class="field-wide"
          severity="warn"
          icon="pi pi-exclamation-triangle"
          data-testid="edit-conflict"
        >
          <div class="flex flex-wrap items-center gap-3">
            <span>{{ 'salon.edit.conflict' | t }}</span>
            <button
              pButton
              type="button"
              size="small"
              severity="warn"
              id="edit-reload"
              data-testid="edit-reload"
              [label]="'salon.edit.reload' | t"
              [disabled]="withdrawal().busy()"
              [loading]="edit.busy()"
              (click)="edit.reload()"
            ></button>
          </div>
        </p-message>
      }

      <div class="field-wide flex gap-2 pt-2">
        <button
          pButton
          type="submit"
          data-testid="edit-save"
          [label]="'salon.edit.save' | t"
          [disabled]="!edit.canSave() || withdrawal().busy()"
          [loading]="edit.busy() && !edit.conflict()"
        ></button>
        <button
          pButton
          type="button"
          severity="secondary"
          data-testid="edit-cancel"
          [text]="true"
          [label]="'salon.edit.cancel' | t"
          [disabled]="edit.busy()"
          (click)="closed.emit()"
        ></button>
      </div>
    </form>
  `,
})
export class SalonMasterForm {
  private readonly card = loadedCard(SALON_MASTER_CARD);
  private readonly i18n = inject(I18nService);

  /**
   * Of the tab. While it is on its way nothing is saved, for both go under the same `updatedAt`, nor
   * reloaded: an answer read before it could land after it.
   */
  readonly withdrawal = input.required<CommissionWithdrawal>();
  /** Saved or cancelled — either way the tab goes back to reading. */
  readonly closed = output<void>();

  protected readonly profile = this.card.profile;
  protected readonly limits = { reason: { max: REASON_MAX_LENGTH } };

  protected readonly form = new FormGroup({
    specialization: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    commissionPercent: new FormControl<number | null>(null, numberWithin(COMMISSION_PERCENT)),
  });

  /** By the card as it stands: a read behind the open form may bring the end of the collaboration. */
  protected readonly commissionFixed = computed(() => hasLeftSalon(this.profile()));

  /** A new Комісія that is only proposed so far: another one takes its place. */
  protected readonly proposal = computed(() => waitingProposal(this.profile()));
  private readonly proposalLine = viewChild(CommissionProposalLine);

  /** The platform's list, and a stored value outside it as stored (`specializationOptions`). */
  protected readonly specializationOptions = computed(() =>
    specializationOptions(this.i18n, this.profile().specialization),
  );

  /** The saved link is the card's — header and every tab included — before the form closes. */
  protected readonly edit = concurrentEdit({
    form: this.form,
    current: this.profile,
    changes: buildSalonMasterPatch,
    save: (patch, reason, context) => this.card.update({ patch: patch ?? {}, reason }, context),
    reload: () => this.card.reload(),
    fill: (master) => this.resetTo(master),
    saved: () => this.closed.emit(),
    toast: (saved, _typed, changes) => {
      const proposed = proposedCommission(saved, changes);
      if (!proposed) {
        return SAVED_TOAST;
      }
      const locale = this.i18n.locale();
      return {
        key: 'salonMaster.commission.proposed',
        params: {
          percent: formatPercent(locale, proposed.percent),
          current: formatPercent(locale, proposed.current),
        },
      };
    },
  });

  constructor() {
    this.resetTo(this.profile());
    // Out of the form, a wrong figure in it must not hold «Зберегти» back.
    effect(() => {
      const { commissionPercent } = this.form.controls;
      if (this.commissionFixed()) {
        commissionPercent.disable();
      } else {
        commissionPercent.enable();
      }
    });
    effect(() => {
      if (!this.withdrawal().offered()) {
        untracked(this.proposalLine)?.handOverFocus();
      }
    });
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    return isMarked(this.form.controls[control]);
  }

  private resetTo(master: SalonMaster): void {
    this.form.reset(toSalonMasterFormValue(master));
  }
}
