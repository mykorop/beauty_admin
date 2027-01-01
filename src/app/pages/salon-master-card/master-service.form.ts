import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { Checkbox } from 'primeng/checkbox';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { map } from 'rxjs';
import {
  type MasterService,
  SalonMasterServicesClient,
} from '../../core/api/salon-master-services.client';
import type { SalonService } from '../../core/api/salon-services.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { AnswerInView } from '../../shared/answer-in-view';
import { chosenLabel } from '../../shared/chosen-label';
import { concurrentEdit } from '../../shared/concurrent-edit';
import { type DoneToast, doneToasts, SAVED_TOAST } from '../../shared/done-toast';
import { FieldError } from '../../shared/field-error';
import {
  REASON_MAX_LENGTH,
  SERVICE_DURATION_MINUTES,
  SERVICE_PRICE,
} from '../../shared/field-limits';
import { numberWithin } from '../../shared/field-rules';
import { HeldChoice } from '../../shared/held-choice';
import { isMarked, openedWrong } from '../../shared/marked-field';
import { NumberField, writeLimit } from '../../shared/number-field';
import { shownName, ShownNamePipe } from '../../shared/shown-name';
import { serviceOptions } from './master-service-options';
import {
  buildMasterServicePatch,
  EMPTY_MASTER_SERVICE_FORM_VALUE,
  fromCatalogService,
  toMasterServiceFormValue,
  toNewMasterService,
} from './master-service-patch';

/** How it is told that somebody else has removed the Копія first. */
export const copyGoneToast = (copy: MasterService): DoneToast => ({
  key: 'copies.gone',
  params: { name: shownName(copy.name) },
  warn: true,
});

/**
 * One Копія майстра: a new one, taken from the Каталог послуг and starting from its ціна and
 * тривалість, or an existing one, of which only the changed fields are sent, under the `updatedAt`
 * the form was opened with. Only ціна, тривалість and активність are the Копія's own — the rest is
 * the Каталог's and is edited there.
 */
@Component({
  selector: 'app-master-service-form',
  imports: [
    ReactiveFormsModule,
    AnswerInView,
    ButtonDirective,
    Checkbox,
    FieldError,
    HeldChoice,
    InputText,
    Message,
    NumberField,
    Select,
    ShownNamePipe,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="profile-fields profile-form"
      data-testid="copy-form"
      [formGroup]="form"
      (ngSubmit)="edit.save()"
    >
      <h2 class="field-wide text-base font-medium" data-testid="copy-form-title">
        {{ (current() ? 'copies.form.editTitle' : 'copies.form.newTitle') | t }}
      </h2>

      <label class="pt-2 text-muted" for="copy-service">{{ 'copies.field.service' | t }}</label>
      @if (current(); as copy) {
        <p class="pt-2 font-medium" data-testid="copy-service-name">{{ copy.name | shownName }}</p>
      } @else {
        <!-- PrimeNG never makes the list narrower than the field, so «w-0» makes it exactly as wide. -->
        <p-select
          inputId="copy-service"
          data-testid="copy-service"
          formControlName="serviceId"
          panelStyleClass="w-0"
          optionLabel="label"
          optionValue="value"
          filterBy="name,category"
          tooltipPosition="top"
          [filter]="true"
          [resetFilterOnHide]="true"
          [ariaLabel]="'copies.field.service' | t"
          [ariaFilterLabel]="'list.search' | t: { field: ('copies.field.service' | t) }"
          [options]="serviceOptions()"
          [placeholder]="'copies.field.servicePlaceholder' | t"
          [tooltip]="chosenLabel()"
          [readonly]="edit.busy()"
          [invalid]="invalid('serviceId')"
          [pt]="{
            label: {
              'aria-describedby': 'copy-service-error',
              'aria-invalid': invalid('serviceId'),
            },
          }"
          (onChange)="startFromCatalog($event.value)"
        >
          <ng-template #selectedItem let-option>
            <span class="block truncate">{{ option.name }}</span>
            <!-- Which one of that name: the tooltip says it to a pointer, this to a screen reader. -->
            <span class="sr-only"> · {{ option.details }}</span>
          </ng-template>
          <ng-template #item let-option>
            <span class="flex w-full min-w-0 flex-col">
              <span class="truncate">{{ option.name }}</span>
              <span class="option-details text-xs">{{ option.details }}</span>
            </span>
          </ng-template>
        </p-select>
        @if (invalid('serviceId')) {
          <app-field-error
            class="field-hint"
            id="copy-service-error"
            key="field.error.choice"
            [refusal]="edit.refusal('serviceId')"
          />
        }
      }
      @if (catalogValues()?.hiddenFromClients) {
        <p class="field-hint text-xs text-muted" data-testid="copy-hidden">
          {{ 'services.hiddenFromClients' | t }}
        </p>
      }

      <label class="pt-2 text-muted" for="copy-duration">{{
        'services.field.durationMinutes' | t
      }}</label>
      <div>
        <input
          pInputText
          class="w-full"
          id="copy-duration"
          data-testid="copy-duration"
          appNumberField="whole"
          formControlName="durationMinutes"
          aria-describedby="copy-duration-error"
          [readonly]="edit.busy()"
          [invalid]="invalid('durationMinutes')"
          [attr.aria-invalid]="invalid('durationMinutes')"
        />
        @if (invalid('durationMinutes')) {
          <app-field-error
            class="mt-1"
            id="copy-duration-error"
            key="field.error.wholeNumber"
            [params]="limits.durationMinutes"
            [refusal]="edit.refusal('durationMinutes')"
          />
        }
        @if (catalogValues(); as catalog) {
          <p class="mt-1 text-xs text-muted" data-testid="copy-catalog-duration">
            {{ 'copies.form.inCatalog' | t }}:
            {{ 'services.value.minutes' | t: { count: catalog.durationMinutes } }}
          </p>
        }
      </div>

      <label class="pt-2 text-muted" for="copy-price">{{ 'services.field.price' | t }}</label>
      <div>
        <div class="flex items-center gap-2">
          <input
            pInputText
            class="flex-1"
            id="copy-price"
            data-testid="copy-price"
            appNumberField="whole"
            formControlName="price"
            aria-describedby="copy-price-error"
            [readonly]="edit.busy()"
            [invalid]="invalid('price')"
            [attr.aria-invalid]="invalid('price')"
          />
          <span class="text-muted" data-testid="copy-currency">{{ currency() }}</span>
        </div>
        @if (invalid('price')) {
          <app-field-error
            class="mt-1"
            id="copy-price-error"
            key="field.error.wholeNumber"
            [params]="limits.price"
            [refusal]="edit.refusal('price')"
          />
        }
        @if (catalogValues(); as catalog) {
          <p class="mt-1 text-xs text-muted" data-testid="copy-catalog-price">
            {{ 'copies.form.inCatalog' | t }}: {{ catalog.price }}&nbsp;{{ currency() }}
          </p>
        }
        @if (perHour()) {
          <p class="mt-1 text-xs text-muted">{{ 'services.form.perHourHint' | t }}</p>
        }
      </div>

      @if (current()) {
        <label class="pt-2 text-muted" for="copy-active">{{ 'services.field.isActive' | t }}</label>
        <p-checkbox
          class="md:mt-2.5"
          inputId="copy-active"
          data-testid="copy-active"
          formControlName="isActive"
          [binary]="true"
          [appHeldChoice]="edit.busy()"
        />
        @if (switchedOff() && upcoming() > 0) {
          <p-message
            class="field-wide"
            severity="warn"
            icon="pi pi-exclamation-triangle"
            data-testid="copy-upcoming"
          >
            {{ 'copies.upcoming' | t: { count: upcoming() } }}
          </p-message>
        }
      }

      <label class="pt-2 text-muted" for="copy-reason">{{ 'salon.edit.reason' | t }}</label>
      <input
        pInputText
        id="copy-reason"
        data-testid="copy-reason"
        aria-describedby="copy-reason-error"
        [formControl]="edit.reason"
        [readonly]="edit.busy()"
        [invalid]="edit.reasonMarked()"
        [attr.aria-invalid]="edit.reasonMarked()"
      />
      @if (edit.reasonMarked()) {
        <app-field-error
          class="field-hint"
          id="copy-reason-error"
          key="field.error.optionalText"
          [params]="limits.reason"
        />
      }

      <p class="field-wide text-xs text-muted" data-testid="copy-client-note">
        {{ 'copies.form.clientNote' | t }}
      </p>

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
          data-testid="copy-save"
          [label]="'salon.edit.save' | t"
          [disabled]="!edit.canSave()"
          [loading]="edit.busy() && !edit.conflict()"
        ></button>
        <button
          pButton
          type="button"
          severity="secondary"
          data-testid="copy-cancel"
          [text]="true"
          [label]="'salon.edit.cancel' | t"
          [disabled]="edit.busy()"
          (click)="closed.emit(null)"
        ></button>
      </div>
    </form>
  `,
})
export class MasterServiceForm implements OnInit {
  private readonly client = inject(SalonMasterServicesClient);
  private readonly i18n = inject(I18nService);
  private readonly tell = doneToasts();

  readonly salonId = input.required<string>();
  readonly masterId = input.required<string>();
  /** The Копія to edit; `null` opens the form on a new one. */
  readonly copy = input.required<MasterService | null>();
  /** Записи still ahead that the Копія leaves behind when it is switched off; 0 when unknown too. */
  readonly upcoming = input(0);
  /** Каталог services the master holds no Копія of — what a new one can be taken from. */
  readonly available = input.required<readonly SalonService[]>();

  /** The saved Копія, or `null` when cancelled — either way the tab goes back to the table. */
  readonly closed = output<MasterService | null>();
  /** What a conflict reload brought: the table's too, even if the form is cancelled after it. */
  readonly reloaded = output<MasterService>();
  /** The Копія was removed meanwhile — found by a save or a conflict reload, and told: its id. */
  readonly gone = output<string>();

  protected readonly limits = {
    durationMinutes: SERVICE_DURATION_MINUTES,
    price: { min: SERVICE_PRICE.min, max: writeLimit(SERVICE_PRICE.max) },
    reason: { max: REASON_MAX_LENGTH },
  };

  /** What the form is open on: the input, until a conflict reload brings a fresher one. */
  protected readonly current = signal<MasterService | null>(null);

  protected readonly form = new FormGroup({
    serviceId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    durationMinutes: new FormControl<number | null>(null, numberWithin(SERVICE_DURATION_MINUTES)),
    price: new FormControl<number | null>(null, numberWithin(SERVICE_PRICE)),
    isActive: new FormControl(true, { nonNullable: true }),
  });

  protected readonly serviceOptions = computed(() => serviceOptions(this.available(), this.i18n));

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  /** The Каталог service a new Копія is being taken from. */
  private readonly chosen = computed(() => {
    const serviceId = this.value().serviceId;
    return this.available().find((service) => service.serviceId === serviceId) ?? null;
  });
  protected readonly chosenLabel = computed(() =>
    chosenLabel(this.serviceOptions(), this.value().serviceId ?? null),
  );
  protected readonly catalogValues = computed(
    () => (this.current() ? this.current()?.catalog : this.chosen()) ?? null,
  );
  protected readonly currency = computed(() => (this.current() ?? this.chosen())?.currency ?? '');
  protected readonly perHour = computed(
    () => (this.current() ?? this.chosen())?.priceUnit === 'PER_HOUR',
  );

  /**
   * Updated in place, or added from the Каталог. A Копія removed meanwhile — refused as `NOT_FOUND`,
   * or no longer there on a reload — leaves nothing to edit: the form closes, and the tab drops it.
   */
  protected readonly edit = concurrentEdit({
    form: this.form,
    current: this.current,
    changes: buildMasterServicePatch,
    save: (patch, reason, context) => {
      const copy = this.current();
      if (copy) {
        return this.client.update(
          this.salonId(),
          this.masterId(),
          copy.serviceId,
          { updatedAt: copy.updatedAt, patch: patch ?? {}, reason },
          context,
        );
      }
      const fresh = toNewMasterService(this.form.getRawValue());
      return (
        fresh && this.client.add(this.salonId(), this.masterId(), { ...fresh, reason }, context)
      );
    },
    reload: (copy) =>
      this.client
        .list(this.salonId(), this.masterId())
        .pipe(map(({ items }) => items.find((item) => item.serviceId === copy.serviceId) ?? null)),
    fill: (copy) => {
      this.resetTo(copy);
      this.reloaded.emit(copy);
    },
    saved: (copy) => this.closed.emit(copy),
    // The POST never overwrites: a Копія added meanwhile comes back as stored, not as typed.
    toast: (saved, typed) => {
      const fresh = this.current() ? null : toNewMasterService(typed);
      return fresh &&
        (saved.price !== fresh.price || saved.durationMinutes !== fresh.durationMinutes)
        ? { key: 'copies.form.alreadyHeld', warn: true }
        : SAVED_TOAST;
    },
    // Told here, not by the tab: a reload may be answered when the tab, and this form, have been left.
    gone: (copy) => {
      this.tell(copyGoneToast(copy));
      this.gone.emit(copy.serviceId);
    },
    reasonOnceLeft: ({ code }) => {
      const copy = this.current();
      if (!copy || code !== 'NOT_FOUND') {
        return null;
      }
      const { key, params } = copyGoneToast(copy);
      return this.i18n.t(key, params);
    },
  });

  /** The Копія was on, and the form is about to switch it off. */
  protected readonly switchedOff = computed(() => this.edit.changes()?.isActive === false);

  ngOnInit(): void {
    this.resetTo(this.copy());
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    const field = this.form.controls[control];
    // Before the price had a limit, a higher one could be stored: it is told as the form opens.
    return isMarked(field) || (control === 'price' && openedWrong(field));
  }

  /** Choosing a service fills in what the Каталог holds; the administrator types over it. */
  protected startFromCatalog(serviceId: string): void {
    const service = this.available().find((candidate) => candidate.serviceId === serviceId);
    if (service) {
      this.form.patchValue(fromCatalogService(service));
    }
  }

  private resetTo(copy: MasterService | null): void {
    this.current.set(copy);
    this.form.reset(copy ? toMasterServiceFormValue(copy) : EMPTY_MASTER_SERVICE_FORM_VALUE);
  }
}
