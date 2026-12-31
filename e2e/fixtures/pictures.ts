import type { Page } from '@playwright/test';

/** Lets every picture load, 320 px wide, but for the addresses in `broken`: their files are gone. */
export async function mockPictures(page: Page, broken: string[] = []): Promise<void> {
  await page.route('https://res.cloudinary.com/**', (route) =>
    broken.includes(route.request().url())
      ? route.fulfill({ status: 404, body: '' })
      : route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#579bb1"/></svg>',
        }),
  );
}
