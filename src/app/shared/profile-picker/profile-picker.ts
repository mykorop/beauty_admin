import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Select } from 'primeng/select';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { chosenLabel } from '../chosen-label';
import { FocusOnChosen } from './focus-on-chosen';
import type { PickerList } from './picker-list';
import { profileOptions, withChosen } from './profile-options';

/**
 * A Салон, a Майстер or a Клієнт chosen out of all there are, as «Записи» and «Відгуки» narrow
 * their lists. An option says enough to tell namesakes apart, and the search finds whom the search
 * of that profile's own list finds: by name, email or phone. A list that did not load says so, and
 * is read again when it is opened (`pickerList`).
 */
@Component({
  selector: 'app-profile-picker',
  imports: [FocusOnChosen, FormsModule, Select, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0 max-w-full' },
  template: `
    <p-select
      #select
      appFocusOnChosen
      class="w-full"
      panelStyleClass="profile-picker-panel"
      optionLabel="label"
      optionValue="value"
      filterBy="name,email,phone"
      scrollHeight="264px"
      tooltipPosition="top"
      [options]="options()"
      [loading]="list().profiles() === null"
      [emptyMessage]="list().note()"
      [emptyFilterMessage]="list().note()"
      [filter]="true"
      [resetFilterOnHide]="true"
      [virtualScroll]="options().length > 100"
      [virtualScrollItemSize]="optionHeight"
      [showClear]="true"
      [placeholder]="placeholder()"
      [ariaLabel]="label()"
      [ariaFilterLabel]="'list.search' | t: { field: label() }"
      [tooltip]="chosenLabel()"
      [ngModel]="chosen()"
      (ngModelChange)="picked.emit($event)"
      (onShow)="list().opened()"
    >
      <ng-template #item let-option>
        <span class="flex w-full min-w-0 flex-col">
          <span class="truncate text-sm">{{ option.title }}</span>
          @if (option.details) {
            <span class="option-details truncate text-xs">{{ option.details }}</span>
          }
        </span>
      </ng-template>
      <ng-template #footer>
        <!-- The chosen one has an option of its own, and a list with an option says nothing itself. -->
        @if (list().note() && !select.isEmpty()) {
          <p class="picker-note">{{ list().note() }}</p>
        }
      </ng-template>
    </p-select>
  `,
})
export class ProfilePicker {
  /** Whom to offer. */
  readonly list = input.required<PickerList>();
  readonly chosen = input.required<string | null>();
  readonly label = input.required<string>();
  readonly placeholder = input.required<string>();
  /** What the rows on the screen call the chosen one, when `list` does not hold it. */
  readonly nameInRows = input('');
  /** What to call it when they do not name it either. */
  readonly unknownLabel = input.required<string>();
  /** What to call a Видалений of a kind whose name does not outlive the account, as a Клієнт's. */
  readonly deletedName = input<string>();
  /** The id of the profile chosen, or `null` once the field is cleared. */
  readonly picked = output<string | null>();

  /** In px, and the same as `.profile-picker-panel` gives an option: the scroller counts by it. */
  protected readonly optionHeight = 48;

  private readonly i18n = inject(I18nService);

  protected readonly options = computed(() => {
    const profiles = this.list().profiles();
    const chosen = this.chosen();
    // Nobody is unknown to a list that has not answered yet.
    const name = this.nameInRows() || (profiles ? this.unknownLabel() : '');
    return profileOptions(withChosen(profiles ?? [], chosen, name), {
      chosen,
      locale: this.i18n.locale(),
      stateLabel: (status) => this.i18n.t(`profile.status.${status}`),
      deletedName: this.deletedName(),
    });
  });
  protected readonly chosenLabel = computed(() => chosenLabel(this.options(), this.chosen()));
}
