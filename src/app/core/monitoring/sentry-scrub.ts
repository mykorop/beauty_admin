import type { BrowserOptions, Event } from '@sentry/angular';

/** A span as the SDK sends it; the package does not export its name for the type. */
type SentSpan = Parameters<NonNullable<BrowserOptions['beforeSendSpan']>>[0];

/**
 * Fields left out whole: a query or a fragment that stands apart from its address, and what was
 * written to the console (`arguments`) — live objects, repeated as text in the breadcrumb's `message`.
 */
const LEFT_OUT: ReadonlySet<string> = new Set([
  'http.query',
  'http.fragment',
  'url.query',
  'url.fragment',
  'arguments',
]);

/**
 * `[aria-label="Maria Rusu · maria.rusu@example.com"]` in the SDK's description of an element. The
 * SDK does not escape the text, so a `"]` ends the label only before what may follow one: the end,
 * the next attribute, the next element, or the bracket of `[HTMLElement: …]`, an element written to
 * the console. A label that never ends is cut to the end of the text.
 */
const ELEMENT_LABEL = /\[(aria-label|title|alt)="[^]*?(?:"\](?=$|[[\]]| > )|$)/g;

/** An address without its query and fragment; any other word as it is. */
function cutAddress(word: string): string {
  const pathStart = word.indexOf('/');
  const pathLength = pathStart < 0 ? -1 : word.slice(pathStart).search(/[?#]/);
  if (pathLength < 0) {
    return word;
  }
  // «…/admin/activity?account=…: 503 Service Unavailable»: the colon is the sentence's.
  return word.slice(0, pathStart + pathLength) + (word.endsWith(':') ? ':' : '');
}

function scrub(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(ELEMENT_LABEL, '[$1]').replace(/\S+/g, cutAddress);
  }
  if (Array.isArray(value)) {
    return value.map(scrub);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([field]) => !LEFT_OUT.has(field))
        .map(([field, inner]) => [field, scrub(inner)]),
    );
  }
  return value;
}

/**
 * An error event or a transaction without what the admin looked for. The lists and the Журнал
 * активності keep a search — a phone, a name, an email — in the address, and an option of the
 * «Клієнт» picker is labelled with all three; the SDK copies both into a dozen fields of an event.
 * So every field is read, not only the known ones: addresses lose their query and fragment, and
 * descriptions of elements the text of their labels. The screen, the request and the element stay.
 */
export function scrubEvent(event: Event): Event {
  // The SDK's own notes on the event: live objects, which it takes off before it sends.
  const { sdkProcessingMetadata, ...sent } = event;
  return { ...(scrub(sent) as Event), sdkProcessingMetadata };
}

/** The same for a span: that of an interaction goes out on its own, as part of no event. */
export function scrubSpan(span: SentSpan): SentSpan {
  return scrub(span) as SentSpan;
}
