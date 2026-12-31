import type { Page } from '@playwright/test';
import { apiOk, type MockResponse, type MockRoutes } from './api-mock';
import { choose } from './select';

/** An id as the form of a new service makes it. */
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Opens «Нова послуга» and fills in all it asks for. */
export async function fillNewService(page: Page): Promise<void> {
  await page.getByTestId('service-new').click();
  await page.getByTestId('service-name').fill('Beard trim');
  await choose(page.getByTestId('service-category'), 'Барберинг');
  await page.getByTestId('service-duration').fill('20');
  await page.getByTestId('service-price').fill('250');
}

/**
 * The Каталог at `path` as `admin-api` keeps it: a service sent again under the id of a stored one is
 * answered with the stored one, and nothing is written. `inPlace` is what a POST, counted from 0, is
 * answered with instead; its service is stored all the same.
 */
export function catalogOf(
  path: string,
  service: (sent: Record<string, unknown>) => { serviceId: string },
  inPlace: (post: number) => MockResponse | false,
): { read: () => MockResponse; routes: MockRoutes } {
  const stored = new Map<string, unknown>();
  let posts = 0;
  const read = () => apiOk({ items: [...stored.values()], bookingCounts: {} });
  return {
    read,
    routes: {
      [`GET ${path}`]: read,
      [`POST ${path}`]: (_url, body) => {
        const sent = body as Record<string, unknown>;
        // Without an id of the form's the backend makes one of its own, every time.
        const serviceId = (sent['serviceId'] as string | undefined) ?? `made-${posts}`;
        if (!stored.has(serviceId)) {
          stored.set(serviceId, service({ ...sent, serviceId }));
        }
        return inPlace(posts++) || { ...apiOk(stored.get(serviceId)), status: 201 };
      },
    },
  };
}
