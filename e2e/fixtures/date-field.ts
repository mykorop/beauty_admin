import { expect, type Locator, type Page } from '@playwright/test';

/** The date field of the panel, `src/app/shared/date-field.ts`, as an administrator uses it. */

/** A calendar day, `YYYY-MM-DD`, as the field shows it: `28.12.2026`. */
export const dayFirst = (day: string): string => day.split('-').reverse().join('.');

/** Writes the day and leaves the field, which is when a filter takes it over. */
export async function fillDay(field: Locator, day: string): Promise<void> {
  await field.fill(dayFirst(day));
  await field.blur();
}

/** The open calendar. It stands at the end of the page, not in the field. */
export const calendarOf = (page: Page): Locator => page.locator('.p-datepicker-panel');

/** The day the focus is on, by what a screen reader hears of it: its whole name. */
export const focusedDay = (page: Page): Locator =>
  calendarOf(page).locator('[data-date]:focus .sr-only');

/**
 * Opens the calendar by its button. The focus goes to a day in it. A click beside it shuts it only
 * once it stands there whole.
 */
export async function openCalendar(field: Locator): Promise<void> {
  const page = field.page();
  // The last one may still be fading out.
  await expect(calendarOf(page)).toHaveCount(0);
  await page.locator('app-date-field').filter({ has: field }).getByRole('button').click();
  await expect(focusedDay(page)).toHaveCount(1);
  await expect(calendarOf(page)).not.toHaveClass(/ng-animating/);
}
