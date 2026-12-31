import {
  HttpContextToken,
  HttpErrorResponse,
  type HttpEvent,
  type HttpHandlerFn,
  type HttpInterceptorFn,
  type HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { MessageService, type ToastMessageOptions } from 'primeng/api';
import { catchError, from, map, type Observable, switchMap, throwError } from 'rxjs';
import { version } from '../../../../package.json';
import { environment } from '../../../environments/environment';
import { I18nService } from '../../i18n/i18n.service';
import { AuthService } from '../auth/auth.service';
import { SessionExpiry } from '../auth/session-expiry';
import { SessionNotRenewed } from '../auth/session-not-renewed';
import { ApiError, NETWORK_ERROR_CODE } from './api-error';
import { REFUSAL_LIFE_MS, ToldRefusals } from './told-refusals';

/**
 * Error codes the caller words itself, so the interceptor must not also raise a toast for them while
 * the caller is there (`UNSAID_REFUSAL`); `'all'` for a read nobody waits for, whose failure nobody is
 * told, or one whose caller has its own words for any failure. The `ApiError` is thrown either way.
 */
export const SILENT_ERROR_CODES = new HttpContextToken<readonly string[] | 'all'>(() => []);

/**
 * Whom the request of an action is about, by name, for its refusal: told after the page was left, it
 * would not say what was not done. `null` while the page stands, and for an action about nobody.
 * Asked when the refusal has come.
 */
export const REFUSAL_ABOUT = new HttpContextToken<() => string | null>(() => () => null);

/** What the toast of a refusal says: its title, and why. */
export type RefusalWords = { title: string; reason: string };

/**
 * The words for a refusal the caller was to word itself (`SILENT_ERROR_CODES`), once the caller is
 * gone and nobody else says it; `null` while it is there. Asked when such a refusal has come.
 */
export const UNSAID_REFUSAL = new HttpContextToken<(refusal: ApiError) => RefusalWords | null>(
  () => () => null,
);

/**
 * For a request that is no GET and still changes nothing, as one that only starts a count: without
 * an answer it fails like a read, because there is nothing that may be saved.
 */
export const CHANGES_NOTHING = new HttpContextToken<boolean>(() => false);

/**
 * How the panel names itself to `admin-api` — `admin/<version> (web)`, the version being this
 * build's `package.json` one — so a Журнал активності entry tells which build made the request
 * (`X-BookMe-Client`, which `admin-api`'s CORS lets through).
 */
const BOOKME_CLIENT_HEADERS = { 'X-BookMe-Client': `admin/${version} (web)` };

const UNAUTHORIZED = 401;

/** API Gateway has stopped waiting for the handler, which may have gone on with the request. */
const GATEWAY_GAVE_UP: readonly number[] = [503, 504];

/** What a write that may be done all the same is worded as, whatever its code. */
const MAY_BE_DONE_WORDING = 'MAY_BE_DONE';

/**
 * A path whose id, made up in the panel's own address, is no id: `..%2Fsalons%2F<id>`, `<id>%3F`,
 * `..` or nothing at all. API Gateway decodes a path before it chooses the route, and dots are
 * resolved on the way, so it would read another record than the one asked for. No id of ours needs
 * encoding, so any `%` is refused, not only the signs known to do harm. A later endpoint must
 * therefore carry a free text, such as an email or a phone, in `params` or the body, never in its
 * path.
 */
const NAMES_NO_RECORD = /%|\/\.*(\/|$)/;

type ErrorEnvelope = { success: false; error: { code: string; message: string; details?: unknown } };

function isSuccessEnvelope(body: unknown): body is { success: true; data: unknown } {
  return typeof body === 'object' && body !== null && (body as { success?: unknown }).success === true;
}

function isErrorEnvelope(body: unknown): body is ErrorEnvelope {
  const error = (body as { error?: { code?: unknown } } | null)?.error;
  return typeof error === 'object' && error !== null && typeof error.code === 'string';
}

/** `writeSent`: the request changes something, and it has left the browser. */
function toApiError(error: HttpErrorResponse | SessionNotRenewed, writeSent: boolean): ApiError {
  if (error instanceof SessionNotRenewed) {
    // The request was not sent, so whatever Cognito answered, it got no answer itself: status 0.
    const code = error.offline ? NETWORK_ERROR_CODE : 'INTERNAL_SERVER_ERROR';
    return new ApiError(code, error.message, 0);
  }
  if (error.status === 0) {
    return new ApiError(NETWORK_ERROR_CODE, 'Network error', 0, undefined, writeSent);
  }
  if (isErrorEnvelope(error.error)) {
    const { code, message, details } = error.error.error;
    return new ApiError(code, message, error.status, details);
  }
  // No envelope: the refusal came from API Gateway itself, not from a handler.
  const mayBeDone = writeSent && GATEWAY_GAVE_UP.includes(error.status);
  return new ApiError(`HTTP_${error.status}`, error.message, error.status, undefined, mayBeDone);
}

const noSuchRecordError = (): ApiError => new ApiError('NOT_FOUND', 'Path names no record', 404);

const sessionExpiredError = (): ApiError => new ApiError('UNAUTHORIZED', 'Session expired', UNAUTHORIZED);

/**
 * The toast a refusal is worded as, under the name it is `about` if there is one. Also for the rare
 * refusal the panel finds out on its own — a record a re-read no longer finds — so that it reads
 * exactly like the backend's.
 */
export function refusalMessage(
  i18n: I18nService,
  refusal: string | RefusalWords,
  about: string | null = null,
): ToastMessageOptions {
  const { title, reason } =
    typeof refusal === 'string'
      ? { title: i18n.t('error.title'), reason: i18n.errorMessage(refusal) }
      : refusal;
  return {
    severity: 'error',
    summary: title,
    // The toast keeps the line break (`pre-line`).
    detail: about ? `${about}\n${reason}` : reason,
    life: REFUSAL_LIFE_MS,
  };
}

/**
 * Everything a call to `/admin/*` has in common: the ID token and the panel's name go out, the
 * `{ success, data }` envelope comes off, and a refusal becomes an `ApiError` shown as a toast worded by its
 * `error.code`. A 401 gets one forced token refresh and one retry; if Cognito refuses the refresh
 * or the backend the retry, the session is over, and the login screen — not a toast — is the
 * feedback; of an action it says that it was not done. When Cognito could not be asked for a token,
 * the request is not sent and fails like any other. Of a write that was sent and got no answer the
 * toast says that it may be saved (`ApiError.mayBeDone`); its code stays the same.
 *
 * A request belongs to the session it was made in (`AuthService.thisSession`). Once that has ended, a
 * request that still waits for a token is not sent, whoever is signed in by then, no refusal is told,
 * and the caller hears `UNAUTHORIZED` instead of it, so that nothing further is asked for its sake.
 *
 * A path that names no record is refused as `NOT_FOUND` here, and nothing is sent.
 *
 * A failed read whose words were told moments ago adds no second toast (`ToldRefusals`), unless it is
 * about somebody by name (`REFUSAL_ABOUT`): the toast on screen does not say whom. The answer to an
 * action is told every time: nothing else says that the action was refused. So is a code its caller
 * words itself, once the caller is gone (`UNSAID_REFUSAL`).
 */
export const adminApiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${environment.adminApiUrl}/`)) {
    return next(req);
  }

  const auth = inject(AuthService);
  const sessionExpiry = inject(SessionExpiry);
  const i18n = inject(I18nService);
  const messages = inject(MessageService);
  const refusals = inject(ToldRefusals);

  // Certain, not a guess: without a token nothing is sent, and admin-api answers 401 only before it
  // begins on the request.
  const undone = req.method !== 'GET';
  const write = req.method !== 'GET' && !req.context.get(CHANGES_NOTHING);
  let writeSent = false;
  const sessionLasts = auth.thisSession();
  const expireSession = (): Observable<never> =>
    from(
      sessionLasts() ? sessionExpiry.expire({ undone }) : sessionExpiry.refusedLate({ undone }),
    ).pipe(switchMap(() => throwError(sessionExpiredError)));

  const send = (options: { forceRefresh: boolean }): Observable<HttpEvent<unknown>> =>
    from(auth.getIdToken(options)).pipe(
      switchMap((token) => {
        if (!token || !sessionLasts()) {
          return expireSession();
        }
        // Asked now, not once it has failed: when the line breaks on the way, the browser is offline
        // by then too, and admin-api may have the request.
        writeSent = write && navigator.onLine;
        return sendWithToken(req, next, token);
      }),
    );

  const answer = NAMES_NO_RECORD.test(req.url.slice(environment.adminApiUrl.length))
    ? throwError(noSuchRecordError)
    : send({ forceRefresh: false });

  return answer.pipe(
    catchError((error: unknown) =>
      isUnauthorizedResponse(error) && sessionLasts()
        ? send({ forceRefresh: true })
        : throwError(() => error),
    ),
    catchError((error: unknown) => (isUnauthorizedResponse(error) ? expireSession() : throwError(() => error))),
    catchError((error: unknown) => {
      // Anything else is a bug in the pipeline, not a refusal to word.
      if (
        !(error instanceof HttpErrorResponse) &&
        !(error instanceof SessionNotRenewed) &&
        !(error instanceof ApiError)
      ) {
        return throwError(() => error);
      }
      if (!sessionLasts()) {
        return throwError(sessionExpiredError);
      }
      const apiError = error instanceof ApiError ? error : toApiError(error, writeSent);
      const wordedAs = apiError.mayBeDone ? MAY_BE_DONE_WORDING : apiError.code;
      const silentCodes = req.context.get(SILENT_ERROR_CODES);
      const silent =
        apiError.status === UNAUTHORIZED ||
        silentCodes === 'all' ||
        silentCodes.includes(apiError.code);
      const about = req.context.get(REFUSAL_ABOUT)();
      const repeated = !about && req.method === 'GET' && refusals.toldRecently(wordedAs);
      if (silent) {
        const unsaid =
          apiError.status === UNAUTHORIZED ? null : req.context.get(UNSAID_REFUSAL)(apiError);
        if (unsaid) {
          messages.add(refusalMessage(i18n, unsaid, about));
        }
      } else if (!repeated) {
        // One that names somebody says nothing of the page shown now.
        if (!about) {
          refusals.record(wordedAs);
        }
        messages.add(refusalMessage(i18n, wordedAs, about));
      }
      return throwError(() => apiError);
    }),
  );
};

function isUnauthorizedResponse(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === UNAUTHORIZED;
}

function sendWithToken(req: HttpRequest<unknown>, next: HttpHandlerFn, token: string): Observable<HttpEvent<unknown>> {
  return next(req.clone({ setHeaders: { ...BOOKME_CLIENT_HEADERS, Authorization: `Bearer ${token}` } })).pipe(
    map((event) =>
      event instanceof HttpResponse && isSuccessEnvelope(event.body) ? event.clone({ body: event.body.data }) : event,
    ),
  );
}
