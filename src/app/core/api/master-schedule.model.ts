/** One window of a working day, `HH:mm` on the venue's clock. */
export type TimeSlot = { start: string; end: string };

/** One day of a stored week — a Салон's Години роботи or a Майстер's тижневі години. 0 = Sunday. */
export type DayHours = { dayOfWeek: number; isOpen: boolean; slots: TimeSlot[] };

/** Ротація: a cycle laid over the week from `anchorDate`; it takes days off, never opens one. */
export type SchedulePattern = { anchorDate: string; cycleLength: number; workingOffsets: number[] };

export type TimeOffType = 'DAY_OFF' | 'CUSTOM_HOURS' | 'BLOCKED';

/** One Відсутність, with the bounds it was created with. */
export type TimeOffGroup = {
  groupId: string;
  type: TimeOffType;
  fromDate: string;
  toDate: string;
  /** Dates inside the bounds the Відсутність does not cover. */
  skippedDates?: string[];
  /** The window still worked — only for `CUSTOM_HOURS`. */
  slots: TimeSlot[];
  reason?: string;
  /**
   * A `DAY_OFF` the business app filed from its «Відпустка» tab — set where the span cannot tell it
   * from a Вихідний (one day). Absent on every other row and from a backend that predates it.
   */
  isVacation?: boolean;
  createdAt: string;
};

/** One Відсутність as it is filed: the range, and for особливі години the one window still worked. */
export type TimeOffRequest = {
  type: TimeOffType;
  fromDate: string;
  toDate: string;
  slots?: TimeSlot[];
  /** The reason the Майстер's own apps show — not the Журнал's. */
  reason?: string;
  /**
   * The `groupId` of each Відсутність the administrator has seen on these dates and agreed to
   * replace there. Only on repeats after the refusal that named them: a panel that has asked nothing
   * sends nothing an older `admin-api` would refuse.
   */
  replaceGroupIds?: string[];
  /** The administrator has seen the Записи standing in the range; nothing is cancelled either way. */
  allowExistingAppointments?: boolean;
};

/** One Запис as the calendar needs it; the instants are UTC. */
export type ScheduleAppointment = {
  appointmentId: string;
  startTime: string;
  endTime: string;
  status: string;
};

/**
 * The Робочий графік of a Майстер over a window of dates. Says nothing about whether he works in a
 * Салон: the editor and the calendar are the same for a Незалежний майстер.
 */
export type MasterSchedule = {
  weeklyHours: DayHours[];
  schedulePattern: SchedulePattern | null;
  timeOff: TimeOffGroup[];
  appointments: ScheduleAppointment[];
  /** Today on the venue's clock, `YYYY-MM-DD`. */
  todayDate: string;
  timezone: string;
};
