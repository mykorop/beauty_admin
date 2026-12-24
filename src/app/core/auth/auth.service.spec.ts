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

function clearStoredTokens(): void {
  Object.keys(localStorage)
    .filter((key) => key.startsWith(KEYS))
    .forEach((key) => localStorage.removeItem(key));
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
});
