import type { BrowserContext, Route } from '@playwright/test';
import { environment } from '../../src/environments/environment.e2e';
import { CITIES, CITIES_ROUTE } from './cities';

export type MockResponse = {
  /** Defaults to 200. */
  status?: number;
  body: unknown;
  /** Told once the answer has been handed to the browser, or the app no longer waited for it. */
  delivered?: () => void;
};

/**
 * Route table keyed by `"<METHOD> <pathname>"`, e.g. `"GET /admin/me"`. A function entry answers
 * from the request's URL and JSON body — for an endpoint whose response depends on either, or
 * changes from one call to the next — and may answer later than at once (`holdResponse`).
 */
export type MockRoutes = Record<
  string,
  MockResponse | ((url: URL, body: unknown) => MockResponse | Promise<MockResponse>)
>;

export type ApiMock = {
  /** Requests that matched no entry. The app fixture asserts this is empty when a test ends. */
  readonly unmatched: string[];
  /** `Authorization` header of every matched request, in order. */
  readonly authorizations: (string | undefined)[];
  /** `X-BookMe-Client` header of every matched request, in order — how the panel named itself. */
  readonly clientHeaders: (string | undefined)[];
  /** JSON body of every matched request under its route key, in order — what the app really sent. */
  readonly bodies: Record<string, unknown[]>;
};

/** Wraps a payload in the backend's success envelope. */
export function apiOk<T>(data: T): MockResponse {
  return { body: { success: true, data } };
}

/** A refusal in the backend's error envelope. */
export function apiError(status: number, code: string, message = code, details?: unknown): MockResponse {
  return { status, body: { success: false, error: { code, message, ...(details === undefined ? {} : { details }) } } };
}

/** The request reaches the backend, and the line breaks before its answer is back: status 0. */
export const NO_ANSWER: MockResponse = { status: 0, body: null };

/** An answer the spec lets go of itself: see `holdResponse`. */
export type HeldResponse = {
  /** The route entry, or what a function entry returns for the call it holds. */
  readonly respond: () => Promise<MockResponse>;
  /** Settles once the app's request has reached the mock. */
  readonly requested: Promise<void>;
  /**
   * Lets the answer go. Settles once the browser has it — or once the mock knows the app no longer
   * waits for it, which a spec about late answers cannot tell apart and need not.
   */
  release(): Promise<void>;
};

/**
 * Holds an answer until the spec releases it, so it lands after whatever the spec does meanwhile
 * — another card opened, another request answered first. Deterministic: nothing waits on a clock.
 */
export function holdResponse(response: MockResponse): HeldResponse {
  let arrive!: () => void;
  let letGo!: () => void;
  let deliver!: () => void;
  const requested = new Promise<void>((resolve) => (arrive = resolve));
  const released = new Promise<void>((resolve) => (letGo = resolve));
  const delivered = new Promise<void>((resolve) => (deliver = resolve));
  return {
    requested,
    respond: async () => {
      arrive();
      await released;
      return { ...response, delivered: deliver };
    },
    release: () => {
      letGo();
      return delivered;
    },
  };
}

/**
 * A route entry whose first call is answered at once and every later one held: what a screen opens
 * on, then what it asks for after that. `answer` is asked when the request arrives, so a held
 * answer says what was true then.
 */
export function holdAfterFirst(answer: (url: URL, call: number) => MockResponse): {
  readonly respond: (url: URL) => MockResponse | Promise<MockResponse>;
  /** The later calls, in the order they reached the mock. */
  readonly held: readonly (HeldResponse & { readonly url: URL })[];
} {
  const held: (HeldResponse & { readonly url: URL })[] = [];
  let calls = 0;
  return {
    held,
    respond: (url) => {
      const call = calls++;
      const response = answer(url, call);
      if (call === 0) {
        return response;
      }
      const later = { ...holdResponse(response), url };
      held.push(later);
      return later.respond();
    },
  };
}

/**
 * Intercepts every call to `admin-api` and answers it from `routes`. An unknown path is recorded
 * and answered with 599 rather than passed through: a spec that greens on data nobody mocked is
 * worse than a red one.
 *
 * The list of cities alone is answered to every spec that does not name it: each opening of a
 * «Профіль» for editing may read it, and hardly any spec is about it.
 */
export async function installApiMock(context: BrowserContext, routes: MockRoutes): Promise<ApiMock> {
  const mock: ApiMock = { unmatched: [], authorizations: [], clientHeaders: [], bodies: {} };

  await context.route(`${environment.adminApiUrl}/**`, async (route: Route): Promise<void> => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname}`;
    const matched = routes[key] ?? (key === CITIES_ROUTE ? apiOk(CITIES) : undefined);

    if (matched === undefined) {
      mock.unmatched.push(key);
      await route.fulfill({
        status: 599,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { code: 'UNMOCKED_REQUEST', message: key } }),
      });
      return;
    }

    const body: unknown = request.postDataJSON();
    mock.authorizations.push(request.headers()['authorization']);
    mock.clientHeaders.push(request.headers()['x-bookme-client']);
    (mock.bodies[key] ??= []).push(body);
    const entry = typeof matched === 'function' ? await matched(url, body) : matched;
    try {
      if (entry.status === NO_ANSWER.status) {
        await route.abort('connectionreset');
        return;
      }
      await route.fulfill({
        status: entry.status ?? 200,
        contentType: 'application/json',
        // The app runs on another origin; without this header the browser hides the response.
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(entry.body),
      });
    } finally {
      entry.delivered?.();
    }
  });

  return mock;
}
