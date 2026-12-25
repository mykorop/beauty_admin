import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import type { SalonMaster } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { concurrentEdit } from '../../shared/concurrent-edit';
import { FieldError } from '../../shared/field-error';
import { NumberField } from '../../shared/number-field';
import { loadedCard } from '../../shared/profile-card/loaded-card';
import { specializationOptions } from '../../shared/specialization';
import { buildSalonMasterPatch, toSalonMasterFormValue } from './salon-master-patch';
import { SALON_MASTER_CARD } from './salon-master-card';

/**
 * Editing the link of a Майстер салону: спеціалізація and Комісія — and nothing else; there is no
 * status control here, and the horizon is the Салон's, changed on the Салон's card. Sends only what
 * changed, under the `updatedAt` the form was opened with (`null` for a link nobody edited yet); if
 * the Власник салону got there first, offers to reload instead of overwriting.
 */
@Component({
  selector: 'app-salon-master-form',
  imports: [
    ReactiveFormsModule,
    ButtonDirective,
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
      />

      <label class="pt-2 text-muted" for="edit-commissionPercent">{{
        'master.field.commissionPercent' | t
      }}</label>
      <input
        pInputText
        id="edit-commissionPercent"
        data-testid="edit-commissionPercent"
        appNumberField="decimal"
        formControlName="commissionPercent"
        aria-describedby="edit-commissionPercent-error"
        [invalid]="invalid('commissionPercent')"
        [attr.aria-invalid]="invalid('commissionPercent')"
      />
      @if (invalid('commissionPercent')) {
        <app-field-error
          class="field-hint"
          id="edit-commissionPercent-error"
          key="field.error.percent"
        />
      }

      <label class="pt-2 text-muted" for="edit-reason">{{ 'salon.edit.reason' | t }}</label>
      <input
        pInputText
        id="edit-reason"
        data-testid="edit-reason"
        maxlength="500"
        [formControl]="edit.reason"
      />

      <p class="field-wide text-xs text-muted">{{ 'salonMaster.edit.statusHint' | t }}</p>

      @if (edit.conflict()) {
        <p-message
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
              data-testid="edit-reload"
              [label]="'salon.edit.reload' | t"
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
          [disabled]="!edit.canSave()"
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

  /** Saved or cancelled — either way the tab goes back to reading. */
  readonly closed = output<void>();

  protected readonly profile = this.card.profile;

  protected readonly form = new FormGroup({
    specialization: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    commissionPercent: new FormControl<number | null>(null, [
      Validators.required,
      Validators.min(0),
      Validators.max(100),
    ]),
  });

  /** The platform's list, and a stored value outside it as stored (`specializationOptions`). */
  protected readonly specializationOptions = computed(() =>
    specializationOptions(this.i18n, this.profile().specialization),
  );

  /** The saved link is the card's — header and every tab included — before the form closes. */
  protected readonly edit = concurrentEdit({
    form: this.form,
    current: this.profile,
    changes: buildSalonMasterPatch,
    save: (patch, reason) => this.card.update({ patch: patch ?? {}, reason }),
    reload: () => this.card.reload(),
    fill: (master) => this.resetTo(master),
    saved: () => this.closed.emit(),
  });

  constructor() {
    this.resetTo(this.profile());
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    const field = this.form.controls[control];
    return field.invalid && field.dirty;
  }

  private resetTo(master: SalonMaster): void {
    this.form.reset(toSalonMasterFormValue(master));
  }
}
