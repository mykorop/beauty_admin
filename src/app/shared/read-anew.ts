import { catchError, type Observable, throwError } from 'rxjs';
import { ApiError } from '../core/api/api-error';

/**
 * For an action refused because what it is about is no longer as the screen shows it: another tab,
 * another administrator or the business was first, so the same request cannot succeed. After a
 * refusal with one of `codes`, `readAnew` reads that thing again, and what it gives, an answer or
 * the refusal, is the end of the action. The asker stays `busy` until then, so nothing can be sent
 * again over what is out of date. Any other refusal ends the action as it came.
 */
export function readAnewOn<R>(
  codes: readonly string[],
  readAnew: (refusal: ApiError) => Observable<R>,
): <T>(action: Observable<T>) => Observable<T | R> {
  return catchError((error: unknown) =>
    error instanceof ApiError && codes.includes(error.code)
      ? readAnew(error)
      : throwError(() => error),
  );
}
