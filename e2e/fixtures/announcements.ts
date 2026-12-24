import type { Locator } from '@playwright/test';

/**
 * Listens to a live region from now on and gives the texts it has announced so far, in order. A text
 * written again counts again, even when it reads the same.
 */
export const listenTo = async (region: Locator): Promise<() => Promise<string[]>> => {
  const heard = await region.evaluateHandle((node) => {
    const texts: string[] = [];
    new MutationObserver(() => {
      const text = node.textContent?.trim();
      if (text) {
        texts.push(text);
      }
    }).observe(node, { characterData: true, childList: true, subtree: true });
    return texts;
  });
  return () => heard.jsonValue();
};
