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
 * Error codes the caller words itself, so the interceptor must not also raise a toast for them;
 * `'all'` for a read nobody waits for, whose failure nobody is told, or one whose caller has its own
 * words for any failure. The `ApiError` is thrown either way.
 */
export const SILENT_ERROR_CODES = new HttpContextToken<readonly string[] | 'all'>(() => []);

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
 * The toast a refusal is worded as. Also for the rare refusal the panel finds out on its own — a
 * record a re-read no longer finds — so that it reads exactly like the backend's.
 */
export function refusalMessage(i18n: I18nService, code: string): ToastMessageOptions {
  return {
    severity: 'error',
    summary: i18n.t('error.title'),
    detail: i18n.errorMessage(code),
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
 * A path that names no record is refused as `NOT_FOUND` here, and nothing is sent.
 *
 * A failed read whose words were told moments ago adds no second toast (`ToldRefusals`). The answer
 * to an action is told every time: nothing else says that the action was refused.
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
  const expireSession = (): Observable<never> =>
    from(sessionExpiry.expire({ undone })).pipe(switchMap(() => throwError(sessionExpiredError)));

  const send = (options: { forceRefresh: boolean }): Observable<HttpEvent<unknown>> =>
    from(auth.getIdToken(options)).pipe(
      switchMap((token) => {
        if (!token) {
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
      isUnauthorizedResponse(error) ? send({ forceRefresh: true }) : throwError(() => error),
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
      const apiError = error instanceof ApiError ? error : toApiError(error, writeSent);
      const wordedAs = apiError.mayBeDone ? MAY_BE_DONE_WORDING : apiError.code;
      const silentCodes = req.context.get(SILENT_ERROR_CODES);
      const silent =
        apiError.status === UNAUTHORIZED ||
        silentCodes === 'all' ||
        silentCodes.includes(apiError.code);
      const repeated = req.method === 'GET' && refusals.toldRecently(wordedAs);
      if (!silent && !repeated) {
        refusals.record(wordedAs);
        messages.add(refusalMessage(i18n, wordedAs));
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
