import type { Page } from '@playwright/test';
import { expect } from './app.fixture';

/**
 * What the open Запис offers, whichever list it was opened from. Its card names the state of the
 * Місце it was made in (`venueStatus`), and that — not the list — decides the offers.
 */

/** What the line says, and the refusal of the backend with it. */
export const NOT_BEGUN = {
  uk: 'Позначити «Завершено» чи «Не з’явився» можна після початку візиту.',
  ru: 'Отметить «Завершено» или «Не явился» можно после начала визита.',
  ro: 'Vizita poate fi marcată „Finalizată” sau „Neprezentare” după ce începe.',
};

/**
 * Over a Видалений Місце a Запис can still be cancelled — the one action over it the backend allows
 * there, so that no Клієнт is left before a closed door — and nothing else.
 */
export async function expectOnlyCancellation(page: Page): Promise<void> {
  await expect(page.getByTestId('appointment-action-CANCELLED')).toBeVisible();
  await expect(page.getByTestId('appointment-action-COMPLETED')).toHaveCount(0);
  await expect(page.getByTestId('appointment-action-NO_SHOW')).toHaveCount(0);
  await expect(page.getByTestId('appointment-action-reschedule')).toHaveCount(0);
  await expect(page.getByTestId('appointment-actions-not-begun')).toHaveCount(0);
}

/**
 * Over a visit still ahead, «завершено» and «не з'явився» are not offered: a line says when they
 * come, in the language of the panel.
 */
export async function expectNotBegun(
  page: Page,
  code: keyof typeof NOT_BEGUN = 'uk',
): Promise<void> {
  await expect(page.getByTestId('appointment-action-CANCELLED')).toBeVisible();
  await expect(page.getByTestId('appointment-action-reschedule')).toBeVisible();
  await expect(page.getByTestId('appointment-actions-not-begun')).toHaveText(NOT_BEGUN[code]);
  await expect(page.getByTestId('appointment-action-COMPLETED')).toHaveCount(0);
  await expect(page.getByTestId('appointment-action-NO_SHOW')).toHaveCount(0);
}

/**
 * Over a Місце that may be changed — active or Заблокований — every action a booked Запис owes once
 * its visit has begun.
 */
export async function expectEveryAction(page: Page): Promise<void> {
  await expect(page.getByTestId('appointment-action-CANCELLED')).toBeVisible();
  await expect(page.getByTestId('appointment-action-COMPLETED')).toBeVisible();
  await expect(page.getByTestId('appointment-action-NO_SHOW')).toBeVisible();
  await expect(page.getByTestId('appointment-action-reschedule')).toBeVisible();
  await expect(page.getByTestId('appointment-actions-not-begun')).toHaveCount(0);
}
