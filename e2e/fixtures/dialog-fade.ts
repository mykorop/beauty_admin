import type { Page } from '@playwright/test';
import { expect } from './app.fixture';

/**
 * Makes the fade of the open dialog last until `end`: what a closing dialog says stands for 0.15 s
 * otherwise. Call it once the dialog has opened.
 */
export const holdFade = async (
  page: Page,
): Promise<{
  /** Waits until the dialog has closed and is fading out. */
  begun: () => Promise<void>;
  /** Ends the fade; the next one takes its usual time. */
  end: () => Promise<void>;
}> => {
  const fades = await page.evaluateHandle(() => {
    const animate = Element.prototype.animate;
    const held: Animation[] = [];
    Element.prototype.animate = function (keyframes, options) {
      if (!this.matches('[role="dialog"]')) {
        return animate.call(this, keyframes, options);
      }
      const timing = typeof options === 'number' ? { duration: options } : options;
      const fade = animate.call(this, keyframes, { ...timing, duration: 1e9 });
      held.push(fade);
      return fade;
    };
    return {
      count: () => held.length,
      end: () => {
        Element.prototype.animate = animate;
        held.forEach((fade) => fade.finish());
      },
    };
  });
  return {
    begun: () => expect.poll(() => fades.evaluate(({ count }) => count())).toBe(1),
    end: () => fades.evaluate(({ end }) => end()),
  };
};
