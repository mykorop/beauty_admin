import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Message } from 'primeng/message';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { AnswerInView } from '../answer-in-view';
import { onceGone } from '../edit-focus';
import { KeptFocus } from '../kept-focus';
import type { AppointmentsConflict } from './appointments-conflict';
import { formatCalendarDate } from './time-off';
import { nameAbsences, type TimeOffOverlap } from './time-off-overlap';

/**
 * Live Записи standing in the way of a change of the Робочий графік, named on the spot: how many,
 * on which days — or the older Відсутності a new one would replace, each by its type, hours and
 * period — and the button that sends the same change again over them. The host says which
 * change it is — in its own sentence and button — and sends it: this only asks. No Запис is
 * cancelled on either answer, and no Клієнт is told.
 *
 * It goes with the press on its button, which sends the change again. If that is refused too, the
 * focus is on «Зберегти» of the form, or on what else the form then moves it to.
 */
@Component({
  selector: 'app-appointments-conflict',
  imports: [ButtonDirective, Message, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [AnswerInView],
  host: { class: 'block' },
  template: `
    <p-message class="block" severity="warn" icon="pi pi-exclamation-triangle">
      <div [attr.data-testid]="testId() + '-conflict'">
        <p>{{ message() | t: messageParams() }}</p>
        <button
          pButton
          type="button"
          class="mt-2"
          size="small"
          severity="warn"
          [attr.data-testid]="testId() + '-confirm'"
          [label]="confirmLabel() | t"
          [disabled]="held()"
          [loading]="busy()"
          (click)="confirm.emit()"
        ></button>
      </div>
    </p-message>
  `,
})
export class AppointmentsConflictView {
  private readonly i18n = inject(I18nService);

  readonly conflict = input.required<AppointmentsConflict | TimeOffOverlap>();
  /** The host's sentence, with `{{dates}}` and `{{count}}`, or `{{absences}}` instead of the count. */
  readonly message = input.required<TranslationKey>();
  readonly confirmLabel = input.required<TranslationKey>();
  readonly busy = input(false);
  /** The host would not send the change now: a field of its form is marked. */
  readonly held = input(false);
  /** `<testId>-conflict` on the sentence, `<testId>-confirm` on the button. */
  readonly testId = input.required<string>();

  /** The administrator has seen what is named, and makes the change: Записи stay where they are. */
  readonly confirm = output<void>();

  constructor() {
    const view = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const keptFocus = inject(KeptFocus);
    let save: HTMLButtonElement | null = null;

    afterNextRender(() => {
      save =
        view.closest('form')?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null;
    });
    onceGone(() => save && keptFocus.waitFor(save));
  }

  protected readonly dates = computed(() => {
    const locale = this.i18n.locale();
    return this.conflict()
      .dates.map((date) => formatCalendarDate(date, locale))
      .join(', ');
  });
  protected readonly messageParams = computed(() => {
    const conflict = this.conflict();
    return {
      dates: this.dates(),
      ...('timeOff' in conflict
        ? { absences: nameAbsences(this.i18n, conflict.timeOff) }
        : { count: conflict.appointmentCount }),
    };
  });
}
