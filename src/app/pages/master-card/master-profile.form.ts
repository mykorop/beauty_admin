import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, type ValidatorFn, Validators } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { Textarea } from 'primeng/textarea';
import type { Master } from '../../core/api/masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { AnswerInView } from '../../shared/answer-in-view';
import { injectCityCodeHint } from '../../shared/city-code-hint';
import { concurrentEdit } from '../../shared/concurrent-edit';
import { FieldError } from '../../shared/field-error';
import {
  ADDRESS_HOUSE_NUMBER_MAX_LENGTH,
  ADDRESS_STREET_MAX_LENGTH,
  BOOKING_FORWARD_DAYS,
  BUFFER_MINUTES,
  BUSINESS_DESCRIPTION_MAX_LENGTH,
  MASTER_NAME_MAX_LENGTH,
  REASON_MAX_LENGTH,
} from '../../shared/field-limits';
import {
  brandColor,
  cityCode,
  numberWithin,
  optionalText,
  phoneNumber,
  postalCode,
  requiredText,
} from '../../shared/field-rules';
import { savedProfileToast } from '../../shared/map-point';
import { isMarked, typedTogether } from '../../shared/marked-field';
import { NumberField } from '../../shared/number-field';
import { loadedCard } from '../../shared/profile-card/loaded-card';
import { specializationOptions } from '../../shared/specialization';
import { MASTER_CARD } from './master-card';
import { buildMasterProfilePatch, toMasterProfileFormValue } from './master-profile-patch';

const text = (rule: ValidatorFn) => new FormControl('', { nonNullable: true, validators: rule });

/**
 * Editing the Профіль of a Незалежний майстер — the same form as a Салон's, field for field, with
 * спеціалізація in place of the fields a Салон alone has. The limits mirror master-api's own
 * schema so a typo is caught here, but the backend stays the judge. Sends only what changed, under
 * the `updatedAt` the card shows; if the Майстер got there first, offers to reload instead of
 * overwriting — also when it is the answer to an own Блокування, laid while the form is open, that
 * brings his change.
 */
@Component({
  selector: 'app-master-profile-form',
  imports: [
    ReactiveFormsModule,
    AnswerInView,
    ButtonDirective,
    FieldError,
    InputText,
    Message,
    NumberField,
    Select,
    Textarea,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './master-profile.form.html',
})
export class MasterProfileForm {
  private readonly card = loadedCard(MASTER_CARD);
  private readonly i18n = inject(I18nService);

  /** Saved or cancelled — either way the tab goes back to reading. */
  readonly closed = output<void>();

  protected readonly profile = this.card.profile;
  protected readonly limits = {
    name: { max: MASTER_NAME_MAX_LENGTH },
    description: { max: BUSINESS_DESCRIPTION_MAX_LENGTH },
    addressStreet: { max: ADDRESS_STREET_MAX_LENGTH },
    addressHouseNumber: { max: ADDRESS_HOUSE_NUMBER_MAX_LENGTH },
    bufferMinutes: BUFFER_MINUTES,
    bookingForwardDays: BOOKING_FORWARD_DAYS,
    reason: { max: REASON_MAX_LENGTH },
  };

  protected readonly form = new FormGroup({
    name: text(requiredText(MASTER_NAME_MAX_LENGTH)),
    description: text(optionalText(BUSINESS_DESCRIPTION_MAX_LENGTH)),
    addressStreet: text(requiredText(ADDRESS_STREET_MAX_LENGTH)),
    addressHouseNumber: text(requiredText(ADDRESS_HOUSE_NUMBER_MAX_LENGTH)),
    addressCityCode: text(cityCode),
    addressZipCode: text(postalCode),
    phone: text(phoneNumber),
    specialization: text(Validators.required),
    bufferMinutes: new FormControl<number | null>(null, numberWithin(BUFFER_MINUTES)),
    bookingForwardDays: new FormControl<number | null>(null, numberWithin(BOOKING_FORWARD_DAYS)),
    brandColor: text(brandColor),
  });

  protected readonly cityHint = injectCityCodeHint(
    this.form.controls.addressCityCode,
    () => this.profile().addressCity,
  );

  /** The platform's list, and a stored value outside it as stored (`specializationOptions`). */
  protected readonly specializationOptions = computed(() =>
    specializationOptions(this.i18n, this.profile().specialization),
  );

  /** The saved Майстер is the card's — header and every tab included — before the form closes. */
  protected readonly edit = concurrentEdit({
    form: this.form,
    current: this.profile,
    changes: buildMasterProfilePatch,
    save: (patch, reason, context) => this.card.update({ patch: patch ?? {}, reason }, context),
    reload: () => this.card.reload(),
    fill: (master) => this.resetTo(master),
    saved: () => this.closed.emit(),
    toast: (saved, _typed, changes) => savedProfileToast(saved, changes),
  });

  constructor() {
    const { addressStreet, addressHouseNumber, addressCityCode, addressZipCode } =
      this.form.controls;
    // The backend puts the address together anew from what is sent and what is stored of it.
    typedTogether([addressStreet, addressHouseNumber, addressCityCode, addressZipCode]);
    this.resetTo(this.profile());
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    return isMarked(this.form.controls[control]);
  }

  private resetTo(master: Master): void {
    this.form.reset(toMasterProfileFormValue(master));
  }
}
