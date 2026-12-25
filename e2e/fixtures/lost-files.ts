import type { Page } from '@playwright/test';

/** The dev server's own, for reloading a component that is being edited: no build has it. */
const HOT_RELOAD = '/@ng/component';

export type LostFiles = {
  /** The files asked for and not given, in order. */
  readonly lost: string[];
  /** From here on every file comes again. */
  giveBack(): void;
};

/**
 * Loses the files of the panel's pages: every script asked for while `after` is in the document.
 * They are told by their kind and not by name, because the names change with each build. `app-root >
 * *` is there before the router asks for the first page, and `app-shell` once a section is open.
 *
 * `offline` is a request that gets no answer. `missing` is what the server says of a file it no
 * longer has: 200 with `index.html`, which a browser refuses to run as a script.
 */
export async function loseFiles(
  page: Page,
  { after, as = 'offline' }: { after: 'app-root > *' | 'app-shell'; as?: 'offline' | 'missing' },
): Promise<LostFiles> {
  const lost: string[] = [];
  let given = false;

  await page.route('**/*', async (route) => {
    const request = route.request();
    const isFile = request.resourceType() === 'script' && !request.url().includes(HOT_RELOAD);
    if (given || !isFile || !(await page.locator(after).count())) {
      await route.fallback();
      return;
    }

    lost.push(request.url());
    if (as === 'missing') {
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<app-root></app-root>' });
    } else {
      await route.abort('internetdisconnected');
    }
  });

  return { lost, giveBack: () => (given = true) };
}
