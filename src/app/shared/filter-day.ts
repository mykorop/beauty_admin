import { Directive, effect, ElementRef, inject, input, output } from '@angular/core';
import { parseCalendarDay } from './calendar-day';

/** Older than anything on the platform: a year still being typed reads as 0002, 0020 and 0202. */
const FIRST_DAY = '2000-01-01';

/**
 * What a date input holds: a finished day, `''` once it is cleared, or `null` while a part of the
 * date is missing or its year is not one yet.
 */
export function finishedDay({
  value,
  validity,
}: {
  value: string;
  validity: Pick<ValidityState, 'badInput'>;
}): string | null {
  if (value === '') {
    return validity.badInput ? null : '';
  }
  const day = parseCalendarDay(value);
  return day && day >= FIRST_DAY ? day : null;
}

/** Whether the key changes a part of the date; the down arrow with Alt opens the calendar. */
export const editsPart = ({ key, altKey }: Pick<KeyboardEvent, 'key' | 'altKey'>): boolean =>
  /^(?:\d|Backspace|Delete|ArrowUp)$/.test(key) || (key === 'ArrowDown' && !altKey);

/** Whether the key moves to another part of the date: Chrome makes 01 of a lone 0 left behind. */
export const leavesPart = ({ key }: Pick<KeyboardEvent, 'key'>): boolean =>
  /^(?:Tab|ArrowLeft|ArrowRight)$/.test(key);

/**
 * A native date input as a filter kept in the address: either end of a period, or a day.
 *
 * Over a date that is already there the browser reports a `change` for every digit typed, since
 * each makes a valid date with the parts not typed yet. So a typed date is handed over once, when
 * Enter is pressed or the input is left, and only a finished one; a day picked in the calendar is
 * handed over at once.
 *
 * The input shows the applied `day` and nothing else, except while it is being typed into. What is
 * handed over comes back as a new `day`, or does not when the filter would not have it — then the
 * address may not change at all, and no binding would take the refused date off the screen.
 */
@Directive({
  selector: 'input[appFilterDay]',
  host: {
    '(keydown)': 'onKeydown($event)',
    '(keyup)': 'partKeyHeld = false',
    '(change)': 'onChange()',
    '(blur)': 'onBlur()',
  },
})
export class FilterDay {
  /** The applied day, `YYYY-MM-DD`. */
  readonly day = input.required<string | null>();
  /** Another finished day, or `''` for a cleared input. */
  readonly dayChange = output<string>();

  private readonly input = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;

  /** Typed into since the last date was handed over or dropped. */
  private typing = false;
  /** A `change` that comes while a key of a part is down is that key's, not the calendar's. */
  protected partKeyHeld = false;

  constructor() {
    effect(() => {
      const day = this.day();
      if (!this.typing) {
        this.show(day);
      }
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    this.partKeyHeld = editsPart(event) || leavesPart(event);
    if (editsPart(event)) {
      this.typing = true;
    } else if (event.key === 'Enter' && this.typing) {
      // On the calendar button of the input Enter would open the calendar over the date applied.
      event.preventDefault();
      this.handOver();
    }
  }

  protected onChange(): void {
    if (!this.partKeyHeld) {
      this.handOver();
    }
  }

  protected onBlur(): void {
    this.partKeyHeld = false;
    // An input that goes with its screen may report a blur too, and a date handed over then would
    // bring the screen back. By the microtask it is out of the page.
    queueMicrotask(() => {
      if (this.typing && this.input.isConnected) {
        this.handOver();
      }
    });
  }

  private handOver(): void {
    const day = finishedDay(this.input);
    const applied = this.day() ?? '';
    this.typing = false;
    this.show(applied);
    if (day !== null && day !== applied) {
      this.dayChange.emit(day);
    }
  }

  private show(day: string | null): void {
    if (!day) {
      // Safari takes a half-typed date for empty already and leaves its parts standing, unless a
      // day, whichever, was there before.
      this.input.value = FIRST_DAY;
    }
    this.input.value = day ?? '';
  }
}
