import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import * as Sentry from '@sentry/angular';
import { environment } from '../../../environments/environment';
import { AuthService, configureAmplify } from './auth.service';
import { SessionNotRenewed } from './session-not-renewed';

/** Where Amplify keeps the tokens of the panel's Cognito client. */
const KEYS = `CognitoIdentityServiceProvider.${environment.aws.userPoolClientId}`;

const HOUR = 3600;

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: object): string => btoa(JSON.stringify(value)).replace(/=+$/, '');
  return `${encode({ alg: 'RS256' })}.${encode(claims)}.signature`;
}

function storedKeys(): string[] {
  return Object.keys(localStorage).filter((key) => key.startsWith(KEYS));
}

function clearStoredTokens(): void {
  storedKeys().forEach((key) => localStorage.removeItem(key));
}

/** The tokens of an administrator's session. `originJti` is what Cognito names the session by. */
function tokensOf(
  originJti: string | undefined,
  secondsLeft: number,
  role = 'admin',
): Record<string, string> {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { sub: 'admin-sub', iat, exp: iat + secondsLeft };
  return {
    AccessToken: jwt({ ...claims, ...(originJti === undefined ? {} : { origin_jti: originJti }) }),
    IdToken: jwt({ ...claims, 'custom:role': role }),
  };
}

/** Leaves a session in the browser, as a sign-in does. */
function keepSession(
  originJti: string | undefined,
  refreshToken: string,
  secondsLeft = HOUR,
  role?: string,
): void {
  const { AccessToken, IdToken } = tokensOf(originJti, secondsLeft, role);
  localStorage.setItem(`${KEYS}.LastAuthUser`, 'admin-sub');
  localStorage.setItem(`${KEYS}.admin-sub.accessToken`, AccessToken);
  localStorage.setItem(`${KEYS}.admin-sub.idToken`, IdToken);
  localStorage.setItem(`${KEYS}.admin-sub.refreshToken`, refreshToken);
}

type Answer = Response | Promise<Response>;

function answer(status: number, body: object = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

/** Stands in for Cognito: an operation nobody named is a network failure. */
function answerCognito(operations: Record<string, () => Answer>): jasmine.Spy<typeof fetch> {
  return spyOn(window, 'fetch').and.callFake((_url, init) => {
    const target = new Headers(init?.headers).get('x-amz-target')?.split('.').pop() ?? '';
    return Promise.resolve(
      operations[target]?.() ?? Promise.reject(new TypeError('Failed to fetch')),
    );
  });
}

/** The refresh tokens Cognito was asked to revoke, in order. */
function revokedTokens(request: jasmine.Spy<typeof fetch>): string[] {
  return request.calls
    .allArgs()
    .filter(([, init]) => new Headers(init?.headers).get('x-amz-target')?.endsWith('.RevokeToken'))
    .map(([, init]) => (JSON.parse(String(init?.body)) as { Token: string }).Token);
}

/** How many times Cognito was asked to renew a session. */
function renewals(request: jasmine.Spy<typeof fetch>): number {
  return request.calls
    .allArgs()
    .filter(([, init]) =>
      new Headers(init?.headers).get('x-amz-target')?.endsWith('.GetTokensFromRefreshToken'),
    ).length;
}

/** Lets every promise that can settle do so; no timer is needed for it. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 100; turn++) await Promise.resolve();
}

describe('AuthService', () => {
  let auth: AuthService;

  beforeEach(() => {
    clearStoredTokens();
    configureAmplify();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    auth = TestBed.inject(AuthService);
  });

  afterEach(clearStoredTokens);

  it('reads the claims of an expired token from the browser, without asking Cognito', async () => {
    const request = spyOn(window, 'fetch').and.rejectWith(new TypeError('Failed to fetch'));
    const exp = Math.floor(Date.now() / 1000) - HOUR;
    localStorage.setItem(`${KEYS}.LastAuthUser`, 'admin-sub');
    localStorage.setItem(`${KEYS}.admin-sub.accessToken`, jwt({ sub: 'admin-sub', exp }));
    localStorage.setItem(
      `${KEYS}.admin-sub.idToken`,
      jwt({ sub: 'admin-sub', exp, email: 'admin@bookme.md', 'custom:role': 'admin' }),
    );
    localStorage.setItem(`${KEYS}.admin-sub.refreshToken`, 'refresh-token');

    const claims = await auth.storedIdTokenClaims();

    expect(claims).toEqual({
      sub: 'admin-sub',
      exp,
      email: 'admin@bookme.md',
      'custom:role': 'admin',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('has no claims to read in a browser nobody is signed in to', async () => {
    expect(await auth.storedIdTokenClaims()).toBeNull();
  });

  describe('when the ID token has expired', () => {
    /** Amplify's own number, for an answer worth another try. */
    const AMPLIFY_TRIES = 3;
    const refused = (name: string) => () => answer(400, { __type: name, message: name });

    it('renews it and goes on', async () => {
      keepSession('session-1', 'refresh-1', -HOUR);
      answerCognito({
        GetTokensFromRefreshToken: () =>
          answer(200, { AuthenticationResult: tokensOf('session-1', HOUR) }),
      });

      expect(await auth.sessionState()).toBe('admin');
      expect(await auth.getIdToken()).toBe(localStorage.getItem(`${KEYS}.admin-sub.idToken`));
    });

    // Those Amplify clears the tokens on.
    for (const name of [
      'NotAuthorizedException',
      'TokenRevokedException',
      'UserNotFoundException',
      'PasswordResetRequiredException',
      'UserNotConfirmedException',
      'RefreshTokenReuseException',
    ]) {
      it(`takes ${name} for the end of the session`, async () => {
        const request = answerCognito({ GetTokensFromRefreshToken: refused(name) });

        keepSession('session-1', 'refresh-1', -HOUR);
        expect(await auth.sessionState()).toBe('over');
        await settle();
        keepSession('session-1', 'refresh-1', -HOUR);
        expect(await auth.getIdToken()).toBeNull();
        await settle();

        expect(storedKeys()).toEqual([]);
        expect(renewals(request)).toBe(2);
      });
    }

    it('takes a session without a refresh token for one that is over', async () => {
      const request = answerCognito({});
      keepSession('session-1', 'refresh-1', -HOUR);
      localStorage.removeItem(`${KEYS}.admin-sub.refreshToken`);

      expect(await auth.sessionState()).toBe('over');
      expect(await auth.getIdToken()).toBeNull();
      expect(request).not.toHaveBeenCalled();
    });

    for (const { title, respond, offline, tries } of [
      {
        title: 'a lost connection',
        respond: () => Promise.reject(new TypeError('Failed to fetch')),
        offline: true,
        tries: AMPLIFY_TRIES,
      },
      {
        title: 'a failure of Cognito',
        respond: () => answer(500, { __type: 'InternalErrorException' }),
        offline: false,
        tries: AMPLIFY_TRIES,
      },
      {
        title: 'too many requests',
        respond: refused('TooManyRequestsException'),
        offline: false,
        tries: AMPLIFY_TRIES,
      },
      {
        title: 'a limit of Cognito',
        respond: refused('LimitExceededException'),
        offline: false,
        tries: AMPLIFY_TRIES,
      },
      {
        title: 'a request somebody on the way forbids',
        respond: () => answer(403, { __type: 'ForbiddenException' }),
        offline: false,
        tries: 1,
      },
      {
        title: 'a page in place of the answer',
        respond: () => new Response('<html></html>', { status: 200 }),
        offline: false,
        tries: 1,
      },
    ]) {
      it(`keeps the session through ${title}`, async () => {
        const request = answerCognito({ GetTokensFromRefreshToken: respond });
        keepSession('session-1', 'refresh-1', -HOUR);
        const kept = { ...localStorage };

        const [state, failure] = await Promise.all([
          auth.sessionState(),
          auth.getIdToken().catch((error: unknown) => error),
        ]);
        await settle();

        expect(state).toBe('unreachable');
        expect(failure).toBeInstanceOf(SessionNotRenewed);
        expect((failure as SessionNotRenewed).offline).toBe(offline);
        expect({ ...localStorage }).toEqual(kept);
        expect(revokedTokens(request)).toEqual([]);
        expect(renewals(request)).toBe(tries);
      });
    }

    it('reports to Sentry as the admin until Cognito refuses the session', async () => {
      let refuses = false;
      answerCognito({
        GetTokensFromRefreshToken: () =>
          refuses ? refused('NotAuthorizedException')() : answer(403, { __type: 'Forbidden' }),
      });
      keepSession('session-1', 'refresh-1', -HOUR);
      const reportedAs = () => Sentry.getIsolationScope().getUser()?.id;

      expect(await auth.sessionState()).toBe('unreachable');
      expect(reportedAs()).toBe('admin-sub');

      refuses = true;
      expect(await auth.sessionState()).toBe('over');
      expect(reportedAs()).toBeUndefined();
    });

    for (const { title, respond } of [
      { title: 'refuses', respond: refused('NotAuthorizedException') },
      { title: 'has revoked it', respond: refused('TokenRevokedException') },
      { title: 'cannot be asked', respond: () => answer(403, { __type: 'ForbiddenException' }) },
    ]) {
      it(`never takes a Клієнт’s token for a session of the panel (Cognito ${title})`, async () => {
        answerCognito({ GetTokensFromRefreshToken: respond });
        keepSession('session-1', 'refresh-1', -HOUR, 'client');

        expect(await auth.sessionState()).toBe('none');
      });
    }
  });

  it('finds no session in a browser nobody is signed in to, without asking Cognito', async () => {
    const request = answerCognito({});

    expect(await auth.sessionState()).toBe('none');
    expect(await auth.getIdToken()).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('ends the session for this page at once, before the browser has let go of it', async () => {
    answerCognito({ RevokeToken: () => answer(200) });
    keepSession('session-1', 'refresh-1');
    const lasts = auth.thisSession();
    let ended = 0;
    const listening = auth.signingOut.subscribe(() => ended++);
    expect(lasts()).toBeTrue();

    const signedOut = auth.signOut();

    expect(lasts()).toBeFalse();
    expect(ended).toBe(1);
    expect(storedKeys()).not.toEqual([]);
    await signedOut;
    keepSession('session-2', 'refresh-2');
    expect(lasts()).withContext('nor is the next session the same one').toBeFalse();
    expect(auth.thisSession()()).toBeTrue();
    listening.unsubscribe();
  });

  for (const { title, rotated, revoked } of [
    { title: 'with the same refresh token', rotated: {}, revoked: ['refresh-1'] },
    {
      title: 'with a new refresh token',
      rotated: { RefreshToken: 'refresh-2' },
      revoked: ['refresh-1', 'refresh-2'],
    },
  ]) {
    it(`stays signed out when a token refresh ends after the sign-out, ${title}`, async () => {
      keepSession('session-1', 'refresh-1', -HOUR);
      let endRefresh!: (response: Response) => void;
      const refreshing = new Promise<Response>((resolve) => (endRefresh = resolve));
      const request = answerCognito({
        GetTokensFromRefreshToken: () => refreshing,
        RevokeToken: () => answer(200),
      });
      const idToken = auth.getIdToken();
      await settle();

      await auth.signOut();
      expect(storedKeys()).toEqual([]);
      endRefresh(
        answer(200, { AuthenticationResult: { ...tokensOf('session-1', HOUR), ...rotated } }),
      );
      await idToken;
      await settle();

      expect(storedKeys()).toEqual([]);
      expect(revokedTokens(request)).toEqual(revoked);
    });
  }

  describe('when another tab takes a session out of the browser', () => {
    /** What that tab does to the storage, and what this one hears of it. */
    function endElsewhere(): void {
      const key = `${KEYS}.admin-sub.accessToken`;
      const oldValue = localStorage.getItem(key);
      clearStoredTokens();
      window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null }));
    }

    it('undoes a token refresh of its own that ends afterwards', async () => {
      keepSession('session-1', 'refresh-1', -HOUR);
      let endRefresh!: (response: Response) => void;
      const refreshing = new Promise<Response>((resolve) => (endRefresh = resolve));
      answerCognito({
        GetTokensFromRefreshToken: () => refreshing,
        RevokeToken: () => answer(200),
      });
      const lasts = auth.thisSession();
      const idToken = auth.getIdToken();
      await settle();

      endElsewhere();
      expect(storedKeys()).toEqual([]);
      endRefresh(answer(200, { AuthenticationResult: tokensOf('session-1', HOUR) }));
      await idToken;
      await settle();

      expect(storedKeys()).toEqual([]);
      // The page still stands, and it is its requests that lead it to the sign-in form.
      expect(lasts()).toBeTrue();
    });

    it('leaves the session alone that has come instead', async () => {
      const request = answerCognito({
        GetTokensFromRefreshToken: () =>
          answer(200, { AuthenticationResult: tokensOf('session-2', HOUR) }),
        RevokeToken: () => answer(200),
      });
      keepSession('session-1', 'refresh-1');
      endElsewhere();

      keepSession('session-2', 'refresh-2', -HOUR);
      expect(await auth.getIdToken()).not.toBeNull();
      await settle();

      expect(localStorage.getItem(`${KEYS}.admin-sub.refreshToken`)).toBe('refresh-2');
      expect(revokedTokens(request)).toEqual([]);
    });

    it('says so, and says nothing of a renewal or of another entry', () => {
      let ended = 0;
      const listening = auth.endedElsewhere.subscribe(() => ended++);
      const hear = (key: string | null, newValue: string | null = null) =>
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }));

      hear(`${KEYS}.admin-sub.accessToken`, 'renewed');
      // `storeTokens` takes these out when the answer to a renewal lacks them.
      hear(`${KEYS}.admin-sub.idToken`);
      hear(`${KEYS}.admin-sub.refreshToken`);
      hear(`${KEYS}.admin-sub.signInDetails`);
      hear('language');
      expect(ended).toBe(0);

      hear(`${KEYS}.admin-sub.accessToken`);
      expect(ended).toBe(1);
      // The whole storage was emptied.
      hear(null);
      expect(ended).toBe(2);
      listening.unsubscribe();
    });
  });

  for (const { title, next } of [
    { title: 'another session', next: 'session-2' },
    { title: 'a session Cognito gave no name', next: undefined },
  ]) {
    it(`leaves ${title} alone when it refreshes after a sign-out`, async () => {
      const request = answerCognito({
        GetTokensFromRefreshToken: () =>
          answer(200, { AuthenticationResult: tokensOf(next, HOUR) }),
        RevokeToken: () => answer(200),
      });
      keepSession('session-1', 'refresh-1');
      await auth.signOut();
      keepSession(undefined, 'refresh-0');
      await auth.signOut();

      keepSession(next, 'refresh-2', -HOUR);
      expect(await auth.getIdToken()).not.toBeNull();
      await settle();

      expect(localStorage.getItem(`${KEYS}.admin-sub.refreshToken`)).toBe('refresh-2');
      expect(revokedTokens(request)).toEqual(['refresh-1']);
    });
  }
});
