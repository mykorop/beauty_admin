import { provideLocationMocks } from '@angular/common/testing';
import { DestroyRef, DOCUMENT, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { configureAmplify } from './auth.service';
import { SessionWatch } from './session-watch';

/** Where Amplify keeps the tokens of the panel's Cognito client. */
const KEYS = `CognitoIdentityServiceProvider.${environment.aws.userPoolClientId}`;

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: object): string => btoa(JSON.stringify(value)).replace(/=+$/, '');
  return `${encode({ alg: 'RS256' })}.${encode(claims)}.signature`;
}

function forgetSession(): void {
  Object.keys(localStorage)
    .filter((key) => key.startsWith(KEYS))
    .forEach((key) => localStorage.removeItem(key));
}

/** Leaves a session of `sub` in the browser, as a sign-in in any tab does. */
function keepSession(sub: string): void {
  forgetSession();
  localStorage.setItem(`${KEYS}.LastAuthUser`, sub);
  localStorage.setItem(`${KEYS}.${sub}.accessToken`, jwt({ sub }));
  localStorage.setItem(`${KEYS}.${sub}.idToken`, jwt({ sub, 'custom:role': 'admin' }));
  localStorage.setItem(`${KEYS}.${sub}.refreshToken`, `refresh-${sub}`);
}

/** The browser's document and window as the panel sees them, with a load that only counts. */
class Browser extends EventTarget {
  readonly body = { hidden: false };
  readonly location = jasmine.createSpyObj<Location>('location', ['replace', 'reload']);
  readonly defaultView = new EventTarget();
  visibilityState: DocumentVisibilityState = 'visible';
}

describe('SessionWatch', () => {
  const ACCESS_TOKEN_KEY = `${KEYS}.admin-a.accessToken`;
  let browser: Browser;
  let sessionWatch: SessionWatch;
  let closeShell: () => void;

  beforeEach(() => {
    configureAmplify();
    keepSession('admin-a');
    browser = new Browser();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideLocationMocks(),
        { provide: DOCUMENT, useValue: browser },
      ],
    });
    sessionWatch = TestBed.inject(SessionWatch);
  });

  afterEach(() => {
    closeShell();
    forgetSession();
  });

  /** Opens the shell, as the router does once the guard has let the administrator in. */
  function openShell(): void {
    const closing: (() => void)[] = [];
    closeShell = () => closing.forEach((close) => close());
    sessionWatch.watch({
      destroyed: false,
      onDestroy: (close) => {
        closing.push(close);
        return () => undefined;
      },
    } satisfies DestroyRef);
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve));

  /** What the browser tells a tab of a change another one has made to its storage. */
  async function hear(key: string | null, newValue: string | null): Promise<void> {
    browser.defaultView.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    await settle();
  }

  function expectLeft(): void {
    expect(browser.location.reload).toHaveBeenCalledTimes(1);
    expect(browser.body.hidden).toBeTrue();
  }

  function expectStayed(): void {
    expect(browser.location.reload).not.toHaveBeenCalled();
    expect(browser.body.hidden).toBeFalse();
  }

  describe('in an open panel', () => {
    beforeEach(async () => {
      await sessionWatch.rememberAdmin();
      openShell();
      await settle();
      expectStayed();
    });

    it('leaves when another tab has taken the access token out', async () => {
      forgetSession();
      await hear(ACCESS_TOKEN_KEY, null);

      expectLeft();
    });

    it('leaves when the storage of the browser was emptied', async () => {
      forgetSession();
      await hear(null, null);

      expectLeft();
    });

    it('stays for everything a renewal writes and takes out', async () => {
      await hear(ACCESS_TOKEN_KEY, jwt({ sub: 'admin-a', iat: 2 }));
      // Between two of its writes the storage says less than there is.
      localStorage.removeItem(`${KEYS}.admin-a.idToken`);
      await hear(`${KEYS}.admin-a.idToken`, null);
      await hear(`${KEYS}.admin-a.refreshToken`, null);
      await hear(`${KEYS}.admin-a.signInDetails`, null);

      expectStayed();
    });

    it('stays when it hears of a sign-out after the same administrator has signed in again', async () => {
      keepSession('admin-a');
      await hear(ACCESS_TOKEN_KEY, null);

      expectStayed();
    });

    it('leaves when it hears of it after another administrator has signed in', async () => {
      keepSession('admin-b');
      await hear(ACCESS_TOKEN_KEY, null);

      expectLeft();
      expect(localStorage.getItem(`${KEYS}.LastAuthUser`)).toBe('admin-b');
    });

    it('looks when the tab is shown, and not when it is hidden', async () => {
      forgetSession();
      browser.visibilityState = 'hidden';
      browser.dispatchEvent(new Event('visibilitychange'));
      await settle();
      expectStayed();

      browser.visibilityState = 'visible';
      browser.dispatchEvent(new Event('visibilitychange'));
      await settle();
      expectLeft();
    });

    it('looks when Back brings the page out of the browser’s memory', async () => {
      forgetSession();
      browser.defaultView.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      await settle();

      expectLeft();
    });

    it('leaves the sign-in form alone, also when the panel closes while it looks', async () => {
      forgetSession();
      const heard = hear(ACCESS_TOKEN_KEY, null);
      closeShell();
      await heard;
      await hear(ACCESS_TOKEN_KEY, null);

      expectStayed();
    });
  });

  for (const { title, now } of [
    { title: 'has ended', now: forgetSession },
    { title: 'has become another administrator’s', now: () => keepSession('admin-b') },
  ]) {
    it(`leaves at once when the session ${title} while the guard was asking`, async () => {
      await sessionWatch.rememberAdmin();
      now();
      openShell();
      await settle();

      expectLeft();
    });
  }
});
