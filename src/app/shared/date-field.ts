import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  forwardRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type AbstractControl,
  type ControlValueAccessor,
  FormGroup,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  type ValidationErrors,
  type Validator,
} from '@angular/forms';
import { DatePicker, type DatePickerPassThrough } from 'primeng/datepicker';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import { addCalendarDays, calendarDayAsUtcDate, parseCalendarDay } from './calendar-day';
import { moveFocus } from './edit-focus';

/** Older than anything on the platform. */
const FIRST_DAY = '2000-01-01';

/** «28.12.2026», with one sign or another between the parts, or with none. */
const DAY_FIRST = /^(\d{1,2})([./ -])(\d{1,2})\2(\d{4})$/;
const DIGITS = /^(\d{2})()(\d{2})(\d{4})$/;
/** Every digit is there. With one of them taken out to be typed anew it is a date too: 2.12.2026. */
const WHOLE = /^\d{8}$/;

/**
 * The day that was typed or pasted, `''` for an emptied field, or `null` for a text that is no date,
 * or not one yet: the year takes all its four digits. The day comes first; only a date that begins
 * with its year, as in an address, is read the other way round.
 */
export function readDay(text: string): string | null {
  const typed = text.trim();
  if (typed === '') {
    return '';
  }
  const [, day, , month, year] = DAY_FIRST.exec(typed) ?? DIGITS.exec(typed) ?? [];
  const read = parseCalendarDay(
    year ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : typed,
  );
  return read && read >= FIRST_DAY ? read : null;
}

/** A day as its field shows it: `28.12.2026`. */
export const writeDay = (day: string): string => day.split('-').reverse().join('.');

type Limit = string | null | undefined;

/** The day itself, or the nearer of the limits it is outside of. */
export function dayWithin(day: string, min: Limit, max: Limit): string {
  if (min && day < min) {
    return min;
  }
  return max && day > max ? max : day;
}

/** The first day of the month `months` away from that of `day`. */
function monthStart(day: string, months = 0): string {
  const date = calendarDayAsUtcDate(day);
  date.setUTCMonth(date.getUTCMonth() + months, 1);
  return date.toISOString().slice(0, 10);
}

const monthEnd = (day: string): string => addCalendarDays(monthStart(day, 1), -1);

/** Where a key leads from a day of the open calendar; `null` for a key that leads nowhere. */
export function dayAfterKey(key: string, day: string): string | null {
  switch (key) {
    case 'ArrowLeft':
      return addCalendarDays(day, -1);
    case 'ArrowRight':
      return addCalendarDays(day, 1);
    case 'ArrowUp':
      return addCalendarDays(day, -7);
    case 'ArrowDown':
      return addCalendarDays(day, 7);
    case 'Home':
      return monthStart(day);
    case 'End':
      return monthEnd(day);
    case 'PageUp':
    case 'PageDown': {
      const start = monthStart(day, key === 'PageUp' ? -1 : 1);
      // 31 January is followed by the last day of February.
      return dayWithin(`${start.slice(0, 8)}${day.slice(8)}`, null, monthEnd(start));
    }
    default:
      return null;
  }
}

/** PrimeNG counts days by the browser's clock: midnight there, whatever the zone. */
const toLocalDate = (day: string): Date => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
};

const fromLocalDate = (date: Date): string =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

/** Whether a field of the form was left with a text that is no date: its value is `''`, as if empty. */
export const holdsNoDate = (form: AbstractControl): boolean =>
  form instanceof FormGroup &&
  Object.values<AbstractControl>(form.controls).some((field) => field.hasError('date'));

/**
 * The date field of the panel, with its label: day, month, year in every browser, and a calendar in
 * the panel's language. The browser's own date field takes both from the browser. What goes in and
 * out is a calendar day, `YYYY-MM-DD`, or `''`.
 *
 * In a form (`formControlName`) the control follows the text: `''` while it is no date. Once such a
 * text is left, it stays, and the control is invalid with `date`.
 *
 * Elsewhere, as a filter, it shows the applied `day`, and hands over another one by `dayChange`: once,
 * when Enter is pressed or the field is left, and only a finished date. A day picked in the calendar
 * is handed over at once, and with `asTyped` a typed one too, as soon as all its digits are there.
 * What is handed over comes back as a new `day`, or does not when the filter would not have it, so
 * after that the field shows the applied one again.
 *
 * `min` and `max` are the days the calendar offers. A typed one outside them is handed over all the
 * same: who asks for the date says what becomes of it, in words the field does not have.
 *
 * Of PrimeNG's picker this is the calendar, its button and the drawing of the input. Everything typed
 * is read here: the picker overlooks what comes without a key press, as a paste by the mouse, and
 * takes one form of a date only. It also loses the focus where a month ends or the limits do, hence
 * the keys of the calendar.
 */
@Component({
  selector: 'app-date-field',
  imports: [DatePicker, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex flex-col gap-1 text-muted',
    '(input)': 'onInput()',
    '(keydown)': 'onKeydown($event)',
    '(focusout)': 'onFocusOut($event)',
  },
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateField), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => DateField), multi: true },
  ],
  template: `
    <!-- Not around the picker: the name of its button would become a part of the field's. -->
    <label [for]="fieldId()">{{ label() }}</label>
    <p-datepicker
      dateFormat="dd.mm.yy"
      appendTo="body"
      inputStyleClass="w-32"
      [inputId]="fieldId()"
      [pt]="attributes()"
      [showIcon]="true"
      [showOnFocus]="false"
      [hideOnDateTimeSelect]="false"
      [keepInvalid]="true"
      [placeholder]="'dateField.placeholder' | t"
      [iconAriaLabel]="'dateField.calendar' | t: { field: label() }"
      [minDate]="minDate()"
      [maxDate]="maxDate()"
      [disabled]="disabled()"
      [readonlyInput]="readonly()"
      [invalid]="marked()"
      (onShow)="enterCalendar()"
      (onSelect)="onPick($event)"
    >
      <!-- The number alone does not tell a screen reader that an arrow has led into another month. -->
      <ng-template #date let-date>
        <span aria-hidden="true">{{ date.day }}</span>
        <span class="sr-only">{{ dayInWords(date) }}</span>
      </ng-template>
    </p-datepicker>
  `,
})
export class DateField implements ControlValueAccessor, Validator {
  readonly label = input.required<string>();
  /** The `id` of the input, and its test id. */
  readonly fieldId = input.required<string>();
  readonly day = input<string | null>(null);
  readonly dayChange = output<string>();
  readonly asTyped = input(false);
  readonly min = input<Limit>();
  readonly max = input<Limit>();
  readonly disabled = input(false);
  /** While the form is being sent: nothing can be typed or picked, and the focus stays. */
  readonly readonly = input(false);
  /** The field is wrong, and says so to a screen reader. */
  readonly marked = input(false);
  /** The `id`s of what describes the field, the text of its error among them. */
  readonly describedBy = input<string>();

  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly picker = viewChild.required(DatePicker);

  protected readonly minDate = computed(() => this.limit(this.min()));
  protected readonly maxDate = computed(() => this.limit(this.max()));
  protected readonly attributes = computed<DatePickerPassThrough>(() => ({
    pcInputText: {
      root: {
        'data-testid': this.fieldId(),
        'aria-describedby': this.describedBy() ?? null,
        'aria-invalid': this.marked(),
      },
    },
    // Of the input alone PrimeNG knows that it is read-only.
    dropdown: { disabled: this.readonly() || this.disabled() || undefined },
  }));
  private readonly words = computed(
    () => new Intl.DateTimeFormat(this.i18n.locale(), { dateStyle: 'full', timeZone: 'UTC' }),
  );

  /** What the form has written: an object, for the same day may be written over another text. */
  private readonly written = signal<{ day: string } | null>(null);
  /** The text as it was last written here: any other one is being typed. */
  private shown = '';
  /** A form's text that is no date was left standing. */
  private unread = false;

  /** Set by a form only. */
  private changed: ((day: string) => void) | null = null;
  private touched: () => void = () => undefined;
  private revalidate: () => void = () => undefined;

  constructor() {
    effect(() => {
      const written = this.written();
      const applied = this.day() ?? '';
      untracked(() => {
        // A filter that changes meanwhile does not write over what is being typed.
        if (written || this.text() === this.shown) {
          this.show(written?.day ?? applied);
        }
      });
    });
  }

  /** The calendar stays shut. */
  focus(): void {
    const input = this.input();
    if (input) moveFocus(input);
  }

  writeValue(day: string): void {
    this.unread = false;
    this.written.set({ day });
  }

  registerOnChange(changed: (day: string) => void): void {
    this.changed = changed;
  }

  registerOnTouched(touched: () => void): void {
    this.touched = touched;
  }

  registerOnValidatorChange(revalidate: () => void): void {
    this.revalidate = revalidate;
  }

  validate(): ValidationErrors | null {
    return this.unread ? { date: true } : null;
  }

  protected onInput(): void {
    const text = this.text();
    const day = readDay(text);
    // Where the calendar opens.
    this.picker().value = day ? toLocalDate(day) : null;
    this.unread = false;
    if (this.changed) {
      this.changed(day ?? '');
    } else if (this.asTyped() && day && WHOLE.test(text.replace(/\D/g, ''))) {
      this.show(day);
      this.handOver(day);
    }
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.target !== this.input()) {
      return;
    }
    const picker = this.picker();
    if (event.key === 'Escape' && event.defaultPrevented) {
      // The picker has shut its calendar with it: the dialog around the field is to stay.
      event.stopPropagation();
    } else if (event.key === 'Enter') {
      this.settle();
    } else if (event.key === 'ArrowDown' && !picker.overlayVisible && !this.readonly()) {
      event.preventDefault();
      picker.showOverlay();
    }
  }

  protected onFocusOut({ relatedTarget }: FocusEvent): void {
    if (this.holds(relatedTarget as Node | null)) {
      return;
    }
    // A field that goes with its screen may report this too, and a date handed over then would bring
    // the screen back. By the microtask it is out of the page. By then the calendar has also put the
    // focus back that it lost to another month, and the focus of a window left for another is where
    // it was.
    queueMicrotask(() => {
      if (this.host.isConnected && !this.holds(document.activeElement)) {
        this.settle();
      }
    });
  }

  /** The calendar is a part of the field, though it stands at the end of the page. */
  private holds(node: Node | null): boolean {
    return this.host.contains(node) || !!this.picker().overlay?.contains(node);
  }

  protected onPick(date: Date): void {
    const day = fromLocalDate(date);
    if (this.changed) {
      this.unread = false;
      this.show(day);
      this.changed(day);
    } else {
      this.show(this.day() ?? '');
      this.handOver(day);
    }
    this.picker().hideOverlay();
    this.focus();
  }

  /** The typing has ended, with Enter or by leaving the field. */
  private settle(): void {
    const text = this.text();
    const day = readDay(text);
    const applied = this.day() ?? '';
    if (this.changed) {
      if (day !== null) {
        this.show(day);
      } else if (!this.unread) {
        this.unread = true;
        this.revalidate();
      }
      this.touched();
    } else if (text !== writeDay(applied)) {
      this.show(applied);
      if (day !== null) {
        this.handOver(day);
      }
    }
  }

  private handOver(day: string): void {
    if (day !== (this.day() ?? '')) {
      this.dayChange.emit(day);
    }
  }

  private show(day: string): void {
    this.shown = writeDay(day);
    this.picker().writeValue(day ? toLocalDate(day) : null);
  }

  /** Drawn by the picker, a render later than the field itself. */
  private input(): HTMLInputElement | undefined {
    return this.picker().inputfieldViewChild?.nativeElement as HTMLInputElement | undefined;
  }

  private text(): string {
    return this.input()?.value ?? this.shown;
  }

  /** The calendar has opened: the focus goes to the day of the field, or the nearest one on offer. */
  protected enterCalendar(): void {
    const calendar = this.picker().overlay;
    // Before the picker's own handler, which stands on the day itself.
    calendar?.addEventListener('keydown', (event) => this.onCalendarKey(event), true);
    calendar?.addEventListener('focusout', (event) => this.onFocusOut(event));
    this.goTo(readDay(this.text()) || fromLocalDate(new Date()));
  }

  private onCalendarKey(event: KeyboardEvent): void {
    const from = (event.target as HTMLElement).closest<HTMLElement>('[data-date]')?.dataset['date'];
    if (!from) {
      return;
    }
    const [year, month, date] = from.split('-').map(Number);
    const day = dayAfterKey(event.key, fromLocalDate(new Date(year, month, date)));
    if (day) {
      event.preventDefault();
      event.stopPropagation();
      this.goTo(day);
    }
  }

  /** Puts the focus on `day`, or on the limit it is past, and turns the calendar to its month. */
  private goTo(day: string): void {
    const picker = this.picker();
    const date = toLocalDate(dayWithin(day, this.min(), this.max()));
    const [month, year] = [date.getMonth(), date.getFullYear()];
    if (picker.currentMonth !== month || picker.currentYear !== year) {
      picker.currentMonth = month;
      picker.currentYear = year;
      picker.createMonths(month, year);
      // Or the picker would choose a day of the new month itself, a moment later.
      picker.preventFocus = true;
      picker.cd.detectChanges();
    }
    const days =
      picker.overlay?.querySelectorAll<HTMLElement>('[data-date]:not(.p-disabled)') ?? [];
    for (const cell of days) {
      // One Tab stop among the days.
      cell.tabIndex = cell.dataset['date'] === picker.formatDateKey(date) ? 0 : -1;
      if (cell.tabIndex === 0) {
        moveFocus(cell, { preventScroll: true });
      }
    }
  }

  protected dayInWords({ year, month, day }: { year: number; month: number; day: number }): string {
    return this.words().format(new Date(Date.UTC(year, month, day)));
  }

  private limit(day: Limit): Date | null {
    return day ? toLocalDate(day) : null;
  }
}
