import type { Page } from '@playwright/test';

/**
 * Tells a tab that it is shown again, as the browser does when somebody comes back to it. The tabs
 * of a test all count as shown and focused, so the browser itself never says it here.
 */
export async function showAgain(page: Page, event: 'visibilitychange' | 'focus'): Promise<void> {
  await page.evaluate((name) => {
    (name === 'focus' ? window : document).dispatchEvent(new Event(name));
  }, event);
}
