import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Amplify } from 'aws-amplify';
import {
  type AuthTokens,
  confirmSignIn,
  decodeJWT,
  fetchAuthSession,
  type JWT,
  signIn,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import { Hub } from 'aws-amplify/utils';
import { filter, fromEvent, Subject } from 'rxjs';
import { environment } from '../../../environments/environment';
import { forgetAdmin, identifyAdmin } from '../monitoring/sentry';
import { AuthFailure, toAuthFailure } from './auth-failure';
import { endsSession, SessionNotRenewed } from './session-not-renewed';
import { TokenRevocation } from './token-revocation';

export const ADMIN_ROLE = 'admin';
const ROLE_CLAIM = 'custom:role';
const TOTP_STEP = 'CONFIRM_SIGN_IN_WITH_TOTP_CODE';

/**
 * Where Amplify keeps the access token of whoever is signed in. It takes this one out only when a
 * session ends: a renewal overwrites it, though it may take out others.
 */
const ACCESS_TOKEN_KEY = /^CognitoIdentityServiceProvider\..+\.accessToken$/;

/** Claims of an ID token, as they come: the type of each value is for the reader to check. */
type Claims = Record<string, unknown>;

/**
 * What is known of the session kept in this browser:
 * - `admin`: an administrator's, and its token is good or has just been renewed;
 * - `none`: nothing is kept, or the session is somebody else's;
 * - `over`: an administrator's, which Cognito has refused to renew;
 * - `unreachable`: an administrator's, which Cognito could not be asked about.
 */
export type SessionState = 'admin' | 'none' | 'over' | 'unreachable';

function hasAdminRole(claims: Claims | null | undefined): boolean {
  return claims?.[ROLE_CLAIM] === ADMIN_ROLE;
}

/** What Cognito calls the session of this token: a refresh changes the token, never that. */
function sessionOf(accessToken: JWT | undefined): string | null {
  const session = accessToken?.payload['origin_jti'];
  return typeof session === 'string' ? session : null;
}

export function configureAmplify(): void {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: environment.aws.userPoolId,
        userPoolClientId: environment.aws.userPoolClientId,
      },
    },
  });
}

/**
 * The only place that talks to Cognito, `TokenRevocation` aside. Sign-in is two calls — password,
 * then TOTP — and yields a session only for an account whose ID token carries `custom:role = admin`;
 * anybody else is signed out again before the caller hears about it. The backend checks the role on
 * its own on every request, so this is about not showing the shell to the wrong person, not about
 * protecting data.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly revocation = inject(TokenRevocation);
  /** The sessions ended here or in another tab, as `sessionOf` names them. */
  private readonly endedSessions = new Set<string>();

  /** How many times this page has signed out; `thisSession` tells one session from the next by it. */
  private signOuts = 0;
  private readonly signOutBegins = new Subject<void>();
  /** This page signs out: told before anything else of it is done. */
  readonly signingOut = this.signOutBegins.asObservable();

  /** Another tab has taken the session out of this browser, or the storage was emptied. */
  readonly endedElsewhere = fromEvent<StorageEvent>(inject(DOCUMENT).defaultView!, 'storage').pipe(
    filter(
      ({ key, newValue }) => key === null || (newValue === null && ACCESS_TOKEN_KEY.test(key)),
    ),
  );

  constructor() {
    this.endedElsewhere.pipe(takeUntilDestroyed()).subscribe(({ oldValue }) => {
      const session = oldValue && sessionOf(decodeJWT(oldValue));
      if (session) {
        this.endedSessions.add(session);
      }
    });
    const stopListening = Hub.listen('auth', ({ payload }) => {
      if (payload.event === 'tokenRefresh') {
        void this.endRevivedSession();
      }
    });
    inject(DestroyRef).onDestroy(stopListening);
  }

  /**
   * Submits email and password. Resolves when Cognito asks for the TOTP code — the only outcome
   * that may continue. The pool keeps MFA `OPTIONAL` (it is shared with clients and salons), so an
   * account that gets a session from the password alone is an admin account set up wrongly, and it
   * is refused rather than let in on one factor.
   */
  async signInWithPassword(email: string, password: string): Promise<void> {
    try {
      // Amplify refuses to start a sign-in over a live session. To an administrator's the sign-in
      // page gives way (`loginGuard`, `LoginPage`), unless it could not be renewed just then.
      await this.signOut();

      const { isSignedIn, nextStep } = await signIn({ username: email, password });
      if (nextStep.signInStep === TOTP_STEP) {
        return;
      }

      if (isSignedIn) {
        // Clients, salons and masters have no TOTP, so this is where they end up: tell them they
        // have no access, and keep the TOTP wording for an admin account that was set up wrongly.
        const isAdmin = await this.hasAdminSession();
        await this.signOut();
        throw new AuthFailure(isAdmin ? 'mfaRequired' : 'notAdmin');
      }
      throw new AuthFailure('unsupportedStep', nextStep.signInStep);
    } catch (error) {
      throw toAuthFailure(error, 'password');
    }
  }

  /**
   * Answers the TOTP challenge. A wrong code and a used one keep the challenge open, so it can
   * simply be answered again; so does a lost connection, unless only Cognito's answer was lost.
   */
  async confirmTotp(code: string): Promise<void> {
    try {
      const { isSignedIn, nextStep } = await confirmSignIn({ challengeResponse: code });
      if (!isSignedIn) {
        throw new AuthFailure('unsupportedStep', nextStep.signInStep);
      }

      if (!(await this.hasAdminSession())) {
        await this.signOut();
        throw new AuthFailure('notAdmin');
      }
    } catch (error) {
      throw toAuthFailure(error, 'totp');
    }
  }

  /**
   * Every way out passes here — the header button, an expired session, a refused role — so this is
   * also where Sentry stops putting the admin's id on events.
   *
   * An action may outlive the page it was taken on, but not this (`thisSession`).
   */
  async signOut(): Promise<void> {
    this.signOuts++;
    this.signOutBegins.next();
    await this.endStoredSession();
  }

  /**
   * The session leaves this browser first, for every tab, and only then is Cognito told, which
   * nobody waits for. Amplify's own `signOut` does it the other way round: on a line that answers
   * nothing the session would stay, and a late answer would clear the session of whoever signed in
   * meanwhile.
   */
  private async endStoredSession(): Promise<void> {
    forgetAdmin();
    const tokens = await cognitoUserPoolsTokenProvider.authTokenStore.loadTokens();
    const session = sessionOf(tokens?.accessToken);
    if (session) {
      this.endedSessions.add(session);
    }
    await cognitoUserPoolsTokenProvider.tokenOrchestrator.clearTokens();
    if (session && tokens?.refreshToken) {
      this.revocation.revoke(tokens.refreshToken);
    }
  }

  /**
   * The session of this moment, for whatever goes on after the page it was begun on: says whether it
   * still lasts. Once it does not, nothing of it may be sent, under the token of whoever is signed in
   * by then, nor told on the sign-in form or to the next administrator.
   */
  thisSession(): () => boolean {
    const signOuts = this.signOuts;
    return () => this.signOuts === signOuts;
  }

  /**
   * A token refresh under way in this tab during a sign-out, here or in another one, stores its
   * answer afterwards: it goes again. Nobody signs out of this page by that. If it still stands, its
   * requests find no session and lead it to the sign-in form, as an expired one does.
   */
  private async endRevivedSession(): Promise<void> {
    const tokens = await cognitoUserPoolsTokenProvider.authTokenStore.loadTokens();
    const session = sessionOf(tokens?.accessToken);
    if (session && this.endedSessions.has(session)) {
      await this.endStoredSession();
    }
  }

  /**
   * The ID token `admin-api` expects, or `null` when there is no session, or none any more: nothing
   * is kept, or Cognito refuses to renew it. Amplify renews an expired token on this call itself,
   * which is the whole of "the session renews silently". When Cognito could not be asked, the
   * session is still there, and this throws `SessionNotRenewed`.
   */
  async getIdToken(options: { forceRefresh?: boolean } = {}): Promise<string | null> {
    try {
      const session = await fetchAuthSession({ forceRefresh: options.forceRefresh ?? false });
      return session.tokens?.idToken?.toString() ?? null;
    } catch (error) {
      if (endsSession(error)) {
        return null;
      }
      throw new SessionNotRenewed(error);
    }
  }

  /**
   * Whether an administrator is signed in here. A session Cognito could not be asked about does not
   * count.
   */
  async hasAdminSession(): Promise<boolean> {
    return (await this.sessionState()) === 'admin';
  }

  /**
   * Looks at the session kept here, which renews an expired token. If it is an administrator's,
   * also one that could not be renewed just now, the Sentry events that follow are marked as his by
   * its `sub` — taken from the token, so that even a failing `GET /admin/me` is reported as his.
   */
  async sessionState(): Promise<SessionState> {
    // Read before Cognito is asked: a refusal clears the tokens, and Amplify answers it as it does
    // in a browser nobody is signed in to.
    const kept = await this.storedIdTokenClaims();
    let tokens: AuthTokens | undefined;
    try {
      ({ tokens } = await fetchAuthSession());
    } catch (error) {
      if (!endsSession(error)) {
        return this.identifyIfAdmin(kept) ? 'unreachable' : 'none';
      }
    }
    if (!tokens) {
      forgetAdmin();
      return hasAdminRole(kept) ? 'over' : 'none';
    }
    return this.identifyIfAdmin(tokens.idToken?.payload) ? 'admin' : 'none';
  }

  /** Whether the claims are an administrator's. If so, the Sentry events that follow are his. */
  private identifyIfAdmin(claims: Claims | null | undefined): boolean {
    if (!hasAdminRole(claims)) {
      return false;
    }
    if (typeof claims?.['sub'] === 'string') {
      identifyAdmin(claims['sub']);
    }
    return true;
  }

  /**
   * What the ID token kept in this browser says of whoever is signed in, or `null` when none is
   * kept. It is read as it is stored, an expired one too: `fetchAuthSession` would ask Cognito to
   * renew that, and fail when Cognito cannot be reached.
   */
  async storedIdTokenClaims(): Promise<Claims | null> {
    const tokens = await cognitoUserPoolsTokenProvider.authTokenStore.loadTokens();
    return tokens?.idToken?.payload ?? null;
  }

  /** Whose session this browser keeps, by the `sub` of its ID token, or `null` when it keeps none. */
  async storedSub(): Promise<string | null> {
    const sub = (await this.storedIdTokenClaims())?.['sub'];
    return typeof sub === 'string' ? sub : null;
  }
}
