import { expect, type Locator, type Page } from '@playwright/test';

/** «Є незбережені зміни»: the question before a page with something typed is left. */
export const unsavedQuestion = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Є незбережені зміни' });

/** Answers it with «Залишитися». */
export async function stayUnsaved(page: Page): Promise<void> {
  await unsavedQuestion(page).getByRole('button', { name: 'Залишитися' }).click();
  await expect(unsavedQuestion(page)).toHaveCount(0);
}

/** Answers it with «Піти без збереження». */
export async function leaveUnsaved(page: Page): Promise<void> {
  await unsavedQuestion(page).getByRole('button', { name: 'Піти без збереження' }).click();
  await expect(unsavedQuestion(page)).toHaveCount(0);
}
