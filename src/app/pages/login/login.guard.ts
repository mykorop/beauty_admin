import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { safeReturnUrl } from './return-url';

/**
 * Keeps the sign-in form from a signed-in administrator, because sending it ends the live session
 * before the password is checked. The panel opens instead, where a sign-in would have led; the
 * `reason` in the address is of an earlier session and is dropped.
 */
export const loginGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return (await auth.hasAdminSession())
    ? router.parseUrl(safeReturnUrl(route.queryParamMap.get('returnUrl')))
    : true;
};
