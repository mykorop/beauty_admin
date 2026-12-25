import { expect, type Locator } from '@playwright/test';

/**
 * Puts `text` in the place of what the field holds as an administrator pastes it. `fill` sets the
 * value past the browser's own limits: a `maxlength` that cuts a text goes unseen with it.
 * What is pasted while an answer is on its way is lost, so the field has to take it again first.
 */
export async function paste(field: Locator, text: string): Promise<void> {
  await expect(field).toBeEditable();
  await field.selectText();
  await field.page().keyboard.insertText(text);
}

/** The field is marked, and `text` under it is what a screen reader adds to its name. */
export async function expectMarked(field: Locator, text: string): Promise<void> {
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(text);
}

export async function expectUnmarked(field: Locator): Promise<void> {
  await expect(field).not.toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription('');
}
