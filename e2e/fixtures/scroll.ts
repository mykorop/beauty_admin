import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The scroll of the page as an administrator sees it: of the shell's workspace beside the menu, or
 * of the window where the menu stands above the page (below 64rem). Never of both at once.
 */

/** How far down the page is, in whole pixels. */
export const scrollOf = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const workspace = document.querySelector('.shell-workspace');
    return Math.round((workspace?.scrollTop ?? 0) + window.scrollY);
  });

/**
 * Moves the page there, without any of the input a person would have to give for it. A page too low
 * for that fails here: it would pass for one that was scrolled and went back to the top.
 */
export async function scrollPageTo(page: Page, top: number): Promise<void> {
  await page.evaluate((to) => {
    document.querySelector('.shell-workspace')!.scrollTop = to;
    window.scrollTo(0, to);
  }, top);
  expect(await scrollOf(page), 'the page is high enough to scroll there').toBe(top);
}

/**
 * Presses what is on the screen and leaves the page where it is. Playwright's own click scrolls to
 * its target, again and again while that still moves, as an option of a list that has just opened.
 */
export async function pressInPlace(target: Locator): Promise<void> {
  await expect(target).toBeInViewport();
  await target.dispatchEvent('click');
}

/** Turns the wheel over the middle of the page. */
export async function turnWheel(page: Page, by: number): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, by);
}
