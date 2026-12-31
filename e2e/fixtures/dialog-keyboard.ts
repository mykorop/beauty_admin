import type { Locator } from '@playwright/test';
import { expect } from './app.fixture';

/**
 * Clicks a part of an open dialog that is no control, near its left top corner, where the footer has
 * no button, and expects the keyboard to stay in the dialog: Shift+Tab goes to its last control, Tab
 * to its first. The dialog has the focus afterwards.
 */
export async function expectKeyboardKept(
  dialog: Locator,
  part: Locator,
  { first, last }: { first: Locator; last: Locator },
): Promise<void> {
  for (const [key, control] of [
    ['Shift+Tab', last],
    ['Tab', first],
  ] as const) {
    await clickPart(part);
    await expect(dialog).toBeFocused();
    await dialog.page().keyboard.press(key);
    await expect(control).toBeFocused();
  }
  await clickPart(part);
  await expect(dialog).toBeFocused();
}

/** A disabled button, as a greyed hour, is a part too, but Playwright would wait until it is enabled. */
const clickPart = async (part: Locator) =>
  part.click({ position: { x: 3, y: 3 }, force: await part.isDisabled() });
