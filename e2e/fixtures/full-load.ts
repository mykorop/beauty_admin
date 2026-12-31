import type { Page } from '@playwright/test';

/**
 * What `read` finds in the document, asked again and again by the page itself: Playwright would wait
 * for a full load that has begun before it looks at the page still on screen.
 */
export async function watch<T>(page: Page, read: () => T): Promise<() => T | undefined> {
  let last: T | undefined;
  await page.exposeFunction('seen', (found: T) => void (last = found));
  await page.evaluate(`setInterval(() => seen((${read})()), 50)`);
  return () => last;
}

/**
 * Holds the panel's own page the next time it is asked for: `asked` settles when a full load has
 * begun, and the page on screen stays until `letGo`. The click that leads to the load is awaited
 * only after that: Playwright can wait for the load before it ends the click.
 */
export async function holdNextLoad(
  page: Page,
): Promise<{ asked: Promise<void>; letGo: () => void }> {
  let ask!: () => void;
  let letGo!: () => void;
  const asked = new Promise<void>((resolve) => (ask = resolve));
  const released = new Promise<void>((resolve) => (letGo = resolve));
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'document') {
      ask();
      await released;
    }
    await route.fallback();
  });
  return { asked, letGo };
}
