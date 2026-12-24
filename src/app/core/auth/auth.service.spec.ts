import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AuthService, configureAmplify } from './auth.service';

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
function tokensOf(originJti: string | undefined, secondsLeft: number): Record<string, string> {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { sub: 'admin-sub', iat, exp: iat + secondsLeft };
  return {
    AccessToken: jwt({ ...claims, ...(originJti === undefined ? {} : { origin_jti: originJti }) }),
    IdToken: jwt({ ...claims, 'custom:role': 'admin' }),
  };
}

/** Leaves a session in the browser, as a sign-in does. */
function keepSession(
  originJti: string | undefined,
  refreshToken: string,
  secondsLeft = HOUR,
): void {
  const { AccessToken, IdToken } = tokensOf(originJti, secondsLeft);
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
