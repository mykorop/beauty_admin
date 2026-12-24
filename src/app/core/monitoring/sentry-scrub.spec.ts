import type { Event } from '@sentry/angular';
import { scrubEvent, scrubSpan } from './sentry-scrub';

const PANEL = 'https://admin.bookme.md';
const ACTIVITY = 'https://admin-api.e2e.invalid/admin/activity';
const BY_PHONE = '/clients?q=%2B37360024008';
const BY_EMAIL = '/activity-log?account=maria.rusu@example.com';
const ACTIVITY_BY_EMAIL = `${ACTIVITY}?account=maria.rusu@example.com`;

/** An option of the «Клієнт» picker of Записи, as the SDK describes the element clicked. */
const OPTION = 'li#pn_id_7_0.p-select-option[aria-label="Maria Rusu · maria.rusu@example.com"]';

describe('scrubEvent', () => {
  it('cuts the query off the page’s address and off the one it was opened from', () => {
    const { request } = scrubEvent({
      request: {
        url: `${PANEL}${BY_PHONE}`,
        headers: { Referer: `${PANEL}/salons?q=Rusu#top`, 'User-Agent': 'Mozilla/5.0 (Macintosh)' },
      },
    });

    expect(request).toEqual({
      url: `${PANEL}/clients`,
      headers: { Referer: `${PANEL}/salons`, 'User-Agent': 'Mozilla/5.0 (Macintosh)' },
    });
  });

  it('cuts the previous address an expired session leaves in the login page’s own', () => {
    const { request } = scrubEvent({
      request: { url: `${PANEL}/login?returnUrl=%2Fclients%3Fq%3DRusu&reason=sessionExpired` },
    });

    expect(request?.url).toBe(`${PANEL}/login`);
  });

  it('cuts the query off the address of a trace, and keeps what names the screen', () => {
    const event = scrubEvent({
      type: 'transaction',
      transaction: '/clients/:clientId/',
      contexts: {
        trace: {
          trace_id: 't1',
          span_id: 's1',
          data: {
            'url.full': `${PANEL}${BY_PHONE}`,
            'url.path': '/clients',
            'url.template': '/clients/',
          },
        },
      },
    });

    expect(event.transaction).toBe('/clients/:clientId/');
    expect(event.contexts?.trace?.data).toEqual({
      'url.full': `${PANEL}/clients`,
      'url.path': '/clients',
      'url.template': '/clients/',
    });
  });

  it('cuts the query off the router’s own address, which names its span', () => {
    const { spans } = scrubEvent({
      spans: [
        { span_id: 's1', trace_id: 't1', start_timestamp: 1, description: BY_PHONE, data: {} },
      ],
    });

    expect(spans?.[0].description).toBe('/clients');
  });

  it('cuts the query off every address of a request’s span, and leaves out the query alone', () => {
    const { spans } = scrubEvent({
      spans: [
        {
          span_id: 's1',
          trace_id: 't1',
          start_timestamp: 1,
          description: `GET ${ACTIVITY}`,
          data: {
            url: ACTIVITY_BY_EMAIL,
            'http.url': ACTIVITY_BY_EMAIL,
            'url.full': ACTIVITY_BY_EMAIL,
            'http.query': '?account=maria.rusu@example.com',
            'http.fragment': '#maria.rusu',
            'http.method': 'GET',
            'http.response.status_code': 200,
          },
        },
      ],
    });

    expect(spans?.[0].description).toBe(`GET ${ACTIVITY}`);
    expect(spans?.[0].data).toEqual({
      url: ACTIVITY,
      'http.url': ACTIVITY,
      'url.full': ACTIVITY,
      'http.method': 'GET',
      'http.response.status_code': 200,
    });
  });

  it('cuts the query off the navigations and the requests that led to an event', () => {
    const { breadcrumbs } = scrubEvent({
      breadcrumbs: [
        { category: 'navigation', data: { from: BY_PHONE, to: BY_EMAIL } },
        { category: 'xhr', data: { method: 'GET', url: ACTIVITY_BY_EMAIL, status_code: 200 } },
      ],
    });

    expect(breadcrumbs).toEqual([
      { category: 'navigation', data: { from: '/clients', to: '/activity-log' } },
      { category: 'xhr', data: { method: 'GET', url: ACTIVITY, status_code: 200 } },
    ]);
  });

  it('cuts the query off the failed request the panel names, and keeps its method, status and admin', () => {
    const event = scrubEvent({
      user: { id: 'admin-sub' },
      tags: { 'http.method': 'GET', 'http.status_code': '503', 'error.code': 'HTTP_503' },
      contexts: { http: { method: 'GET', url: ACTIVITY_BY_EMAIL } },
    });

    expect(event).toEqual({
      user: { id: 'admin-sub' },
      tags: { 'http.method': 'GET', 'http.status_code': '503', 'error.code': 'HTTP_503' },
      contexts: { http: { method: 'GET', url: ACTIVITY } },
      sdkProcessingMetadata: undefined,
    });
  });

  it('cuts the query out of an exception’s text, and keeps the words after the address', () => {
    const failure = (address: string) =>
      `Http failure response for ${address}: 503 Service Unavailable`;

    const { exception, extra } = scrubEvent({
      exception: { values: [{ type: 'ApiError', value: failure(ACTIVITY_BY_EMAIL) }] },
      extra: { __serialized__: { message: failure(ACTIVITY_BY_EMAIL), url: ACTIVITY_BY_EMAIL } },
    });

    expect(exception?.values).toEqual([{ type: 'ApiError', value: failure(ACTIVITY) }]);
    expect(extra).toEqual({ __serialized__: { message: failure(ACTIVITY), url: ACTIVITY } });
  });

  it('cuts an address a text quotes or puts in brackets', () => {
    const { message } = scrubEvent({
      message: `Cannot parse url '${BY_PHONE}' at open (${PANEL}${BY_EMAIL}:1:2) why?`,
    });

    expect(message).toBe(`Cannot parse url '/clients at open (${PANEL}/activity-log why?`);
  });

  it('leaves out what a clicked element is labelled, and keeps which element it was', () => {
    const { breadcrumbs } = scrubEvent({
      breadcrumbs: [
        { category: 'ui.click', message: `ul#pn_id_7_list > ${OPTION}` },
        {
          category: 'ui.click',
          message: 'a[title="Салон "Нора" [Rusu] > 1"][name="x"] > img.avatar[alt="Maria Rusu"]',
        },
        { category: 'ui.input', message: 'input#q[aria-label="Maria' },
        { category: 'console', message: `[HTMLElement: ${OPTION}] clicked` },
      ],
    });

    expect(breadcrumbs?.map(({ message }) => message)).toEqual([
      'ul#pn_id_7_list > li#pn_id_7_0.p-select-option[aria-label]',
      'a[title][name="x"] > img.avatar[alt]',
      'input#q[aria-label]',
      '[HTMLElement: li#pn_id_7_0.p-select-option[aria-label]] clicked',
    ]);
  });

  it('leaves out the raw values written to the console, whose text the message already is', () => {
    const { breadcrumbs } = scrubEvent({
      breadcrumbs: [
        {
          category: 'console',
          message: `ApiError: Http failure response for ${ACTIVITY_BY_EMAIL}: 503`,
          data: { logger: 'console', arguments: [new Error(ACTIVITY_BY_EMAIL)] },
        },
      ],
    });

    expect(breadcrumbs).toEqual([
      {
        category: 'console',
        message: `ApiError: Http failure response for ${ACTIVITY}: 503`,
        data: { logger: 'console' },
      },
    ]);
  });

  it('works on a copy: the SDK sends the same breadcrumbs again with the next event', () => {
    const event: Event = {
      breadcrumbs: [{ category: 'navigation', data: { from: '/salons', to: BY_PHONE } }],
      sdkProcessingMetadata: { spanCountBeforeProcessing: 1 },
    };

    const scrubbed = scrubEvent(event);

    expect(event.breadcrumbs?.[0].data).toEqual({ from: '/salons', to: BY_PHONE });
    // The SDK's own notes, which never leave the browser, go on untouched.
    expect(scrubbed.sdkProcessingMetadata).toBe(event.sdkProcessingMetadata);
  });
});

describe('scrubSpan', () => {
  it('leaves the label out of an interaction’s span, which goes out on its own', () => {
    const span = scrubSpan({
      span_id: 's1',
      trace_id: 't1',
      start_timestamp: 1,
      op: 'ui.interaction.click',
      description: `ul#pn_id_7_list > ${OPTION}`,
      data: { transaction: '/appointments/', 'sentry.exclusive_time': 152 },
    });

    expect(span.description).toBe('ul#pn_id_7_list > li#pn_id_7_0.p-select-option[aria-label]');
    expect(span.data).toEqual({ transaction: '/appointments/', 'sentry.exclusive_time': 152 });
  });
});
