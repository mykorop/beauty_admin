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
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { Checkbox } from 'primeng/checkbox';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { Textarea } from 'primeng/textarea';
import { tap } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import type { Dictionaries } from '../../core/api/dictionaries.client';
import { ServiceCatalogClient } from '../../core/api/service-catalog.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { AnswerInView } from '../answer-in-view';
import { concurrentEdit } from '../concurrent-edit';
import { SAVED_TOAST } from '../done-toast';
import { FieldError } from '../field-error';
import {
  BUSINESS_DESCRIPTION_MAX_LENGTH,
  REASON_MAX_LENGTH,
  SERVICE_DURATION_MINUTES,
  SERVICE_NAME_MAX_LENGTH,
  SERVICE_PRICE,
} from '../field-limits';
import { numberWithin, optionalText, requiredText } from '../field-rules';
import { HeldChoice } from '../held-choice';
import { isMarked, openedWrong } from '../marked-field';
import { NumberField, writeLimit } from '../number-field';
import { cardScope } from '../profile-card/loaded-card';
import { serviceCategoryLabel } from '../service-category';
import {
  buildCatalogServicePatch,
  EMPTY_CATALOG_SERVICE_FORM_VALUE,
  leavesCopiesBehind,
  toCatalogServiceFields,
  toCatalogServiceFormValue,
} from './service-catalog-patch';
import type { CatalogService } from './service-catalog.model';

/** A stored value outside the platform's list stays selectable, so the form opens valid. */
const withStored = (values: readonly string[], stored: string | undefined): readonly string[] =>
  stored && !values.includes(stored) ? [...values, stored] : values;

/**
 * One послуга of a Каталог: a new one (MDL only) or an existing one, of which only the changed
 * fields are sent, under the `updatedAt` the form was opened with. A new one is sent under one id
 * however often it is tried, so a try whose answer was lost is not stored a second time.
 *
 * Whose Каталог it writes is the card's scope. In a Салон, ціна and тривалість are the starting
 * point for Копії майстрів that never follow, and the form says so the moment either is touched on
 * a service that has any; a service without one, like every one of a Незалежний майстер, gets no
 * warning, because it would name nothing.
 */
@Component({
  selector: 'app-service-catalog-form',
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
    Textarea,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="profile-fields profile-form"
      data-testid="service-form"
      [formGroup]="form"
      (ngSubmit)="edit.save()"
    >
      <h2 class="field-wide text-base font-medium" data-testid="service-form-title">
        {{ (current() ? 'services.form.editTitle' : 'services.form.newTitle') | t }}
      </h2>

      <label class="pt-2 text-muted" for="service-name">{{ 'services.field.name' | t }}</label>
      <input
        pInputText
        id="service-name"
        data-testid="service-name"
        formControlName="name"
        aria-describedby="service-name-error"
        [readonly]="edit.busy()"
        [invalid]="invalid('name')"
        [attr.aria-invalid]="invalid('name')"
      />
      @if (invalid('name')) {
        <app-field-error
          class="field-hint"
          id="service-name-error"
          key="field.error.requiredText"
          [params]="limits.name"
          [refusal]="edit.refusal('name')"
        />
      }

      <label class="pt-2 text-muted" for="service-description">{{
        'services.field.description' | t
      }}</label>
      <textarea
        pTextarea
        id="service-description"
        data-testid="service-description"
        rows="3"
        formControlName="description"
        aria-describedby="service-description-error"
        [readonly]="edit.busy()"
        [invalid]="invalid('description')"
        [attr.aria-invalid]="invalid('description')"
      ></textarea>
      @if (invalid('description')) {
        <app-field-error
          class="field-hint"
          id="service-description-error"
          key="field.error.optionalText"
          [params]="limits.description"
          [refusal]="edit.refusal('description')"
        />
      }

      <label class="pt-2 text-muted" for="service-category">{{
        'services.field.category' | t
      }}</label>
      <p-select
        inputId="service-category"
        data-testid="service-category"
        formControlName="category"
        optionLabel="label"
        optionValue="value"
        [filter]="true"
        [resetFilterOnHide]="true"
        [ariaLabel]="'services.field.category' | t"
        [ariaFilterLabel]="'list.search' | t: { field: ('services.field.category' | t) }"
        [options]="categoryOptions()"
        [placeholder]="'services.field.categoryPlaceholder' | t"
        [readonly]="edit.busy()"
        [invalid]="invalid('category')"
        [pt]="{
          label: {
            'aria-describedby': 'service-category-error',
            'aria-invalid': invalid('category'),
          },
        }"
      />
      @if (invalid('category')) {
        <app-field-error
          class="field-hint"
          id="service-category-error"
          key="field.error.choice"
          [refusal]="edit.refusal('category')"
        />
      }

      <label class="pt-2 text-muted" for="service-duration">{{
        'services.field.durationMinutes' | t
      }}</label>
      <input
        pInputText
        id="service-duration"
        data-testid="service-duration"
        appNumberField="whole"
        formControlName="durationMinutes"
        aria-describedby="service-duration-error"
        [readonly]="edit.busy()"
        [invalid]="invalid('durationMinutes')"
        [attr.aria-invalid]="invalid('durationMinutes')"
      />
      @if (invalid('durationMinutes')) {
        <app-field-error
          class="field-hint"
          id="service-duration-error"
          key="field.error.wholeNumber"
          [params]="limits.durationMinutes"
          [refusal]="edit.refusal('durationMinutes')"
        />
      }

      <label class="pt-2 text-muted" for="service-price">{{ 'services.field.price' | t }}</label>
      <div class="flex gap-2">
        <input
          pInputText
          class="flex-1"
          id="service-price"
          data-testid="service-price"
          appNumberField="whole"
          formControlName="price"
          aria-describedby="service-price-error"
          [readonly]="edit.busy()"
          [invalid]="invalid('price')"
          [attr.aria-invalid]="invalid('price')"
        />
        <p-select
          inputId="service-currency"
          data-testid="service-currency"
          formControlName="currency"
          [options]="currencyOptions()"
          [readonly]="edit.busy()"
          [ariaLabel]="'services.field.currency' | t"
        />
      </div>
      @if (invalid('price')) {
        <app-field-error
          class="field-hint"
          id="service-price-error"
          key="field.error.wholeNumber"
          [params]="limits.price"
          [refusal]="edit.refusal('price')"
        />
      }
      @if (current()?.priceUnit === 'PER_HOUR') {
        <p class="field-hint text-xs text-muted">{{ 'services.form.perHourHint' | t }}</p>
      }
      @if (!current()) {
        <p class="field-hint text-xs text-muted" data-testid="service-mdl-only">
          {{ 'services.form.mdlOnly' | t }}
        </p>
      }

      <label class="pt-2 text-muted" for="service-active">{{
        'services.field.isActive' | t
      }}</label>
      <p-checkbox
        class="md:mt-2.5"
        inputId="service-active"
        data-testid="service-active"
        formControlName="isActive"
        [binary]="true"
        [appHeldChoice]="edit.busy()"
      />
      @if (current()?.hiddenFromClients) {
        <p class="field-hint text-xs text-muted" data-testid="service-hidden">
          {{ 'services.hiddenFromClients' | t }}
        </p>
      }

      <label class="pt-2 text-muted" for="service-reason">{{ 'salon.edit.reason' | t }}</label>
      <input
        pInputText
        id="service-reason"
        data-testid="service-reason"
        aria-describedby="service-reason-error"
        [formControl]="edit.reason"
        [readonly]="edit.busy()"
        [invalid]="edit.reasonMarked()"
        [attr.aria-invalid]="edit.reasonMarked()"
      />
      @if (edit.reasonMarked()) {
        <app-field-error
          class="field-hint"
          id="service-reason-error"
          key="field.error.optionalText"
          [params]="limits.reason"
        />
      }

      @if (warnsAboutCopies()) {
        <p-message
          class="field-wide"
          severity="warn"
          icon="pi pi-exclamation-triangle"
          data-testid="service-copies-warning"
        >
          {{ 'services.form.copiesWarning' | t: { count: current()?.masterCopyCount ?? 0 } }}
        </p-message>
      }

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
          data-testid="service-save"
          [label]="'salon.edit.save' | t"
          [disabled]="!edit.canSave()"
          [loading]="edit.busy() && !edit.conflict()"
        ></button>
        <button
          pButton
          type="button"
          severity="secondary"
          data-testid="service-cancel"
          [text]="true"
          [label]="'salon.edit.cancel' | t"
          [disabled]="edit.busy()"
          (click)="cancel()"
        ></button>
      </div>
    </form>
  `,
})
export class ServiceCatalogForm implements OnInit {
  private readonly i18n = inject(I18nService);
  private readonly catalog = inject(ServiceCatalogClient);
  /** Whose Каталог this is. */
  private readonly scope = cardScope();
  /** The service to edit; `null` opens the form on a new one. */
  readonly service = input.required<CatalogService | null>();
  readonly dictionaries = input.required<Dictionaries>();

  /** The saved service, or `null` when cancelled — either way the form is done with. */
  readonly closed = output<CatalogService | null>();
  /** What a conflict reload brought: the table's too, even if the form is cancelled after it. */
  readonly reloaded = output<CatalogService>();
  /** Cancelled with a new service that may be stored: only the Каталог read anew can tell. */
  readonly mayBeStored = output<void>();

  protected readonly limits = {
    name: { max: SERVICE_NAME_MAX_LENGTH },
    description: { max: BUSINESS_DESCRIPTION_MAX_LENGTH },
    durationMinutes: SERVICE_DURATION_MINUTES,
    price: { min: SERVICE_PRICE.min, max: writeLimit(SERVICE_PRICE.max) },
    reason: { max: REASON_MAX_LENGTH },
  };

  /** What the form is open on: the input, until a conflict reload brings a fresher one. */
  protected readonly current = signal<CatalogService | null>(null);
  /** The id of the new service, made once for every try of this form. */
  private readonly newServiceId = crypto.randomUUID();
  /** The answer to a try at the new service was lost, whatever became of the tries after it. */
  private answerLost = false;

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [requiredText(SERVICE_NAME_MAX_LENGTH)],
    }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [optionalText(BUSINESS_DESCRIPTION_MAX_LENGTH)],
    }),
    category: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    durationMinutes: new FormControl<number | null>(null, numberWithin(SERVICE_DURATION_MINUTES)),
    price: new FormControl<number | null>(null, numberWithin(SERVICE_PRICE)),
    currency: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    isActive: new FormControl(true, { nonNullable: true }),
  });

  protected readonly categoryOptions = computed(() =>
    withStored(this.dictionaries().serviceCategories, this.current()?.category)
      .map((value) => ({ value, label: serviceCategoryLabel(this.i18n, value) }))
      .sort((left, right) => left.label.localeCompare(right.label, this.i18n.locale())),
  );
  protected readonly currencyOptions = computed(() => [
    ...withStored(this.dictionaries().serviceCurrencies, this.current()?.currency),
  ]);

  /** Updated in place, or created — in the Каталог of the card's profile. */
  protected readonly edit = concurrentEdit({
    form: this.form,
    current: this.current,
    changes: buildCatalogServicePatch,
    save: (patch, reason, context) => {
      const service = this.current();
      if (service) {
        return this.catalog.update(
          this.scope(),
          service.serviceId,
          { updatedAt: service.updatedAt, patch: patch ?? {}, reason },
          context,
        );
      }
      const fields = toCatalogServiceFields(this.form.getRawValue());
      return (
        fields &&
        this.catalog
          .create(this.scope(), { serviceId: this.newServiceId, fields, reason }, context)
          .pipe(
            tap({
              error: (error: unknown) => {
                this.answerLost ||= error instanceof ApiError && error.mayBeDone;
              },
            }),
          )
      );
    },
    reload: (service) => this.catalog.get(this.scope(), service.serviceId),
    fill: (service) => {
      this.resetTo(service);
      this.reloaded.emit(service);
    },
    saved: (service) => this.closed.emit(service),
    // A creation is answered with what an earlier try has stored, not with what is typed by now.
    toast: (service, typed, patch) =>
      patch === null && Object.keys(buildCatalogServicePatch(service, typed)).length > 0
        ? { key: 'services.form.storedByFirstTry', warn: true }
        : SAVED_TOAST,
  });

  protected readonly warnsAboutCopies = computed(() => {
    const service = this.current();
    const patch = this.edit.changes();
    return !!service && !!patch && leavesCopiesBehind(service, patch);
  });

  ngOnInit(): void {
    this.resetTo(this.service());
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    const field = this.form.controls[control];
    // Before the price had a limit, a higher one could be stored: it is told as the form opens.
    return isMarked(field) || (control === 'price' && openedWrong(field));
  }

  protected cancel(): void {
    if (this.answerLost) {
      this.mayBeStored.emit();
    }
    this.closed.emit(null);
  }

  private resetTo(service: CatalogService | null): void {
    this.current.set(service);
    // The currency decides how the stored price reads, and a Копія keeps its own: switching it on an
    // existing service would re-denominate a number nobody re-typed. It is chosen once, on creation.
    this.form.controls.currency[service ? 'disable' : 'enable']();
    this.form.reset(
      service ? toCatalogServiceFormValue(service) : EMPTY_CATALOG_SERVICE_FORM_VALUE,
    );
  }
}
