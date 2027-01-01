import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ToastMessageOptions } from 'primeng/api';
import {
  CheckIcon,
  ExclamationTriangleIcon,
  InfoCircleIcon,
  TimesCircleIcon,
  TimesIcon,
} from 'primeng/icons';
import { TranslatePipe } from '../i18n/translate.pipe';

/**
 * What a toast shows, drawn as PrimeNG draws it, by the same classes, but for one attribute: its own
 * «×» has `autofocus`. Safari's engine gives the focus to the first such element that comes into the
 * page after a load, also when something else has it, and out of an open dialog too: Escape did not
 * close the dialog then, and Tab went through the page behind. Taking the attribute away afterwards
 * (`[pt]`) is too late there. Chromium and Firefox leave the focus where it is.
 */
@Component({
  selector: 'app-toast-message',
  imports: [
    CheckIcon,
    ExclamationTriangleIcon,
    InfoCircleIcon,
    TimesCircleIcon,
    TimesIcon,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'p-toast-message-content' },
  template: `
    @switch (message().severity) {
      @case ('success') {
        <svg data-p-icon="check" class="p-toast-message-icon" aria-hidden="true"></svg>
      }
      @case ('warn') {
        <svg
          data-p-icon="exclamation-triangle"
          class="p-toast-message-icon"
          aria-hidden="true"
        ></svg>
      }
      @case ('error') {
        <svg data-p-icon="times-circle" class="p-toast-message-icon" aria-hidden="true"></svg>
      }
      @default {
        <svg data-p-icon="info-circle" class="p-toast-message-icon" aria-hidden="true"></svg>
      }
    }
    <div class="p-toast-message-text">
      <div class="p-toast-summary">{{ message().summary }}</div>
      <!-- Keeps the two apart where the toast is read as one text. -->
      &ngsp;
      <div class="p-toast-detail">{{ message().detail }}</div>
    </div>
    <div>
      <button
        type="button"
        class="p-toast-close-button"
        [attr.aria-label]="'common.close' | t"
        (click)="closed.emit($event)"
      >
        <svg data-p-icon="times" class="p-toast-close-icon" aria-hidden="true"></svg>
      </button>
    </div>
  `,
})
export class ToastMessage {
  readonly message = input.required<ToastMessageOptions>();

  readonly closed = output<Event>();
}
