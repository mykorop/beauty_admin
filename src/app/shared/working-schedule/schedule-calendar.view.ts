import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from 'primeng/button';
import type { DayHours, MasterSchedule } from '../../core/api/master-schedule.model';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { SCROLL_TO } from '../kept-scroll';
import { WEEK_ORDER } from '../weekday';
import { buildMonthCalendar, type CalendarDayStatus } from './schedule-calendar';
import { formatSlots } from './week-hours';
import { formatCalendarDate } from './time-off';

/** Why a day cannot be booked, in words; a worked day shows its windows instead. */
const STATUS_KEYS: Record<Exclude<CalendarDayStatus, 'OPEN' | 'CUSTOM_HOURS'>, TranslationKey> = {
  CLOSED: 'schedule.calendar.closed',
  DAY_OFF: 'schedule.calendar.dayOff',
  BLOCKED: 'schedule.calendar.blocked',
  PATTERN_OFF: 'schedule.calendar.patternOff',
  BOUNDS_CLOSED: 'schedule.calendar.boundsClosed',
};

/**
 * One month of a Робочий графік as a Клієнт would meet it: on which days the Майстер can be booked
 * and in which windows, why not on the others, and the Записи already standing. It draws whatever
 * schedule it is handed and asks its host for another month, naming the one on its way — it reads
 * nothing itself and does not know whether the Майстер works in a Салон.
 */
@Component({
  selector: 'app-schedule-calendar',
  imports: [ButtonDirective, RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="schedule-calendar max-w-5xl text-sm" data-testid="schedule-calendar">
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <button
          pButton
          type="button"
          size="small"
          severity="secondary"
          icon="pi pi-chevron-left"
          data-testid="calendar-prev"
          [text]="true"
          [attr.aria-label]="'schedule.calendar.prev' | t"
          (click)="turn.emit(-1)"
        ></button>
        <h3
          class="w-44 text-center font-medium first-letter:uppercase"
          aria-live="polite"
          data-testid="calendar-month"
        >
          {{ title() }}
        </h3>
        <button
          pButton
          type="button"
          size="small"
          severity="secondary"
          icon="pi pi-chevron-right"
          data-testid="calendar-next"
          [text]="true"
          [attr.aria-label]="'schedule.calendar.next' | t"
          (click)="turn.emit(1)"
        ></button>
        <!-- Empty at rest: a live region that comes with its text may not be read out. -->
        <span
          class="calendar-loading text-xs text-muted"
          role="status"
          data-testid="calendar-loading"
        >
          @if (reading(); as month) {
            {{ 'schedule.calendar.loading' | t: { month: monthName(month) } }}
          }
        </span>
        @if (clientNote()) {
          <span class="calendar-note text-xs text-muted" data-testid="calendar-note">{{
            'schedule.calendar.note' | t
          }}</span>
        }
      </div>

      <div class="profile-table-scroll" tabindex="0" role="region" [attr.aria-label]="'schedule.calendar.title' | t">
      <div class="calendar-grid">
        @for (name of weekdays(); track $index) {
          <div class="bg-raised px-3 py-2 text-xs text-muted first-letter:uppercase">
            {{ name }}
          </div>
        }
        @for (day of days(); track day.date) {
          <div
            class="calendar-cell"
            data-testid="calendar-day"
            [class.outside-month]="!day.inMonth"
            [attr.data-date]="day.date"
            [attr.data-status]="day.status"
            [attr.title]="day.reason"
          >
            <div class="flex">
              <span
                class="calendar-date text-xs"
                [class.is-today]="day.isToday"
                [attr.aria-current]="day.isToday ? 'date' : null"
                [attr.data-testid]="day.isToday ? 'calendar-today' : null"
                >{{ day.dayOfMonth }}</span
              >
            </div>
            <div class="mt-1 text-xs" data-testid="calendar-day-hours">{{ day.label }}</div>
            @if (day.reason) {
              <div class="mt-1 text-xs text-muted" data-testid="calendar-day-reason">
                {{ day.reason }}
              </div>
            }
            @if (day.appointments.active > 0) {
              @let counted =
                'schedule.calendar.appointments' | t: { count: day.appointments.active };
              <!-- The card of either kind of Майстер has the tab «Записи» beside this one. The name
              says the day too: links are also read out of their place. -->
              <div class="mt-1 text-xs">
                <a
                  class="hover:underline"
                  data-testid="calendar-appointments"
                  routerLink="../appointments"
                  [queryParams]="{ from: day.date, to: day.date }"
                  [info]="scrollTo.top"
                  [attr.aria-label]="counted + ', ' + day.dateInWords"
                  >{{ counted }}</a
                >
              </div>
            }
            @if (day.appointments.cancelled > 0) {
              <div class="mt-1 text-xs text-muted" data-testid="calendar-cancelled">
                {{ 'schedule.calendar.cancelled' | t: { count: day.appointments.cancelled } }}
              </div>
            }
          </div>
        }
      </div>
      </div>
    </div>
  `,
})
export class ScheduleCalendar {
  private readonly i18n = inject(I18nService);
  protected readonly scrollTo = SCROLL_TO;

  /** `YYYY-MM`. */
  readonly month = input.required<string>();
  /** The schedule over the grid of `month` (`monthWindow`). */
  readonly schedule = input.required<MasterSchedule>();
  /** The week the Майстер is trimmed to for a Клієнт — the Години роботи of his Салон. `null`: none. */
  readonly bounds = input<DayHours[] | null>(null);
  /** Whether to say that this is what a Клієнт sees: untrue where no Клієнт can book him. */
  readonly clientNote = input(true);

  /** The month on its way, `YYYY-MM`: named beside the shown one, which stays until it is read. */
  readonly reading = input<string | null>(null);

  /**
   * An arrow was pressed: one month on or back. Only the host knows from which month that counts,
   * because a second press may come before this calendar is drawn with the first one's month.
   */
  readonly turn = output<-1 | 1>();

  protected readonly title = computed(() => this.monthName(this.month()));

  protected readonly weekdays = computed(() => {
    const format = new Intl.DateTimeFormat(this.i18n.locale(), {
      weekday: 'short',
      timeZone: 'UTC',
    });
    // 2024-01-07 was a Sunday, so day `n` of that week names `dayOfWeek = n`.
    return WEEK_ORDER.map((dayOfWeek) => format.format(new Date(Date.UTC(2024, 0, 7 + dayOfWeek))));
  });

  protected readonly days = computed(() =>
    buildMonthCalendar(this.month(), this.schedule(), this.bounds())
      .flat()
      .map((day) => ({
        ...day,
        dateInWords: formatCalendarDate(day.date, this.i18n.locale()),
        label:
          day.status === 'OPEN'
            ? formatSlots(day.slots)
            : day.status === 'CUSTOM_HOURS'
              ? this.i18n.t('schedule.calendar.customHours', { slots: formatSlots(day.slots) })
              : this.i18n.t(STATUS_KEYS[day.status]),
      })),
  );

  protected monthName(month: string): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${month}-01T00:00:00Z`));
  }
}
