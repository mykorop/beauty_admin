import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { TranslationParams } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import type { TranslationKey } from '../i18n/translations';

/**
 * What a field takes, in words under it. The form decides when they stand there, by the same rule
 * that marks the field, and ties them to it with `aria-describedby`.
 */
@Component({
  selector: 'app-field-error',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block text-xs text-danger' },
  template: `{{ refusal() ?? key() | t: params() }}`,
})
export class FieldError {
  readonly key = input.required<TranslationKey>();
  readonly params = input<TranslationParams>();
  /** How the backend has refused the field: said instead, for its own rule has let the value by. */
  readonly refusal = input<TranslationKey | null>(null);
}
