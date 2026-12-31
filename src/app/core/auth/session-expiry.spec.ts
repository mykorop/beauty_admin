import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import {
  Component,
  DOCUMENT,
  provideZonelessChangeDetection,
  signal,
  type Type,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { UnsavedChanges, unsavedChangesGuard } from '../navigation/unsaved-changes';
import { AuthService } from './auth.service';
import { SessionExpiry } from './session-expiry';

@Component({ template: '' })
class Opened {}

/** Something the test lets happen when it wants to. */
function held<T>(): { promise: Promise<T>; settle: (value: T | Promise<T>) => void } {
  let settle!: (value: T | Promise<T>) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

const CARD = '/salons/s1';
const EXPIRED = '/login?returnUrl=%2Fsalons%2Fs1&reason=sessionExpired';
const UNDONE = '/login?returnUrl=%2Fsalons%2Fs1&reason=sessionExpiredUndone';

describe('SessionExpiry', () => {
  const browser = {
    body: { hidden: false },
    location: jasmine.createSpyObj<globalThis.Location>('location', ['replace']),
    defaultView: new EventTarget(),
  };
  let auth: jasmine.SpyObj<AuthService>;
  let loginFile: ReturnType<typeof held<Type<unknown>>>;
  let router: Router;
  let expiry: SessionExpiry;

  const expireForRead = (): Promise<void> => expiry.expire({ undone: false });
  const expireForAction = (): Promise<void> => expiry.expire({ undone: true });

  beforeEach(async () => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['signOut']);
    auth.signOut.and.resolveTo();
    loginFile = held();
    browser.location.replace.calls.reset();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: 'login', loadComponent: () => loginFile.promise },
          { path: 'salons/:id', component: Opened, canDeactivate: [unsavedChangesGuard] },
          { path: '**', component: Opened },
        ]),
        provideLocationMocks(),
        { provide: AuthService, useValue: auth },
        { provide: DOCUMENT, useValue: browser },
      ],
    });
    router = TestBed.inject(Router);
    expiry = TestBed.inject(SessionExpiry);
    router.setUpLocationChangeListener();
    await router.navigateByUrl(CARD);
  });

  it('says of a refused read only that the session is over', async () => {
    loginFile.settle(Opened);
    await expireForRead();

    expect(router.url).toBe(EXPIRED);
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('brings back the page that asks whether it may be left, and asks no more', async () => {
    loginFile.settle(Opened);
    const unsaved = TestBed.inject(UnsavedChanges);
    unsaved.report({ typed: signal(true), element: null });
    void router.navigateByUrl('/clients');
    await settled();
    expect(unsaved.asked()).toBeTrue();

    await expireForRead();

    expect(unsaved.asked()).toBeFalse();
    expect(router.url).toBe(EXPIRED);
  });

  it('says of a refused action that it was not done, whatever is refused after it', async () => {
    loginFile.settle(Opened);
    await Promise.all([expireForAction(), expireForRead()]);
    expect(router.url).toBe(UNDONE);
    expect(auth.signOut).toHaveBeenCalledTimes(1);

    await expireForRead();
    expect(router.url).toBe(UNDONE);
  });

  describe('says it too when a read was refused first', () => {
    it('and the browser is still being signed out', async () => {
      loginFile.settle(Opened);
      const signedOut = held<void>();
      auth.signOut.and.returnValue(signedOut.promise);

      const ends = [expireForRead(), expireForAction()];
      signedOut.settle();
      await Promise.all(ends);

      expect(router.url).toBe(UNDONE);
      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });

    it('and the sign-in form is on its way', async () => {
      const read = expireForRead();
      await settled();
      expect(router.currentNavigation()).not.toBeNull();

      const action = expireForAction();
      loginFile.settle(Opened);
      await Promise.all([read, action]);

      expect(router.url).toBe(UNDONE);
      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });

    it('and the sign-in form is open', async () => {
      loginFile.settle(Opened);
      await expireForRead();
      await expireForAction();

      expect(router.url).toBe(UNDONE);
    });

    it('by a guard, whose way to the sign-in form is not over', async () => {
      const guarded = router.navigateByUrl(EXPIRED);
      await settled();
      expect(router.url).toBe(CARD);

      const action = expireForAction();
      loginFile.settle(Opened);
      await Promise.all([guarded, action]);

      expect(router.url).toBe(UNDONE);
    });

    afterEach(async () => {
      // One entry of the history for the form, whatever it said first.
      TestBed.inject(Location).back();
      await settled();
      expect(router.url).toBe(CARD);
    });
  });

  describe('of an action whose session had ended before it was refused', () => {
    const refuseLate = (): Promise<void> => expiry.refusedLate({ undone: true });

    it('says that it was not done, and signs nobody out', async () => {
      loginFile.settle(Opened);
      await expireForRead();
      auth.signOut.calls.reset();

      await expiry.refusedLate({ undone: false });
      expect(router.url).toBe(EXPIRED);
      await refuseLate();

      expect(router.url).toBe(UNDONE);
      expect(auth.signOut).not.toHaveBeenCalled();
    });

    it('says it while the browser is still being signed out', async () => {
      loginFile.settle(Opened);
      const signedOut = held<void>();
      auth.signOut.and.returnValue(signedOut.promise);

      const ends = [expireForRead(), refuseLate()];
      signedOut.settle();
      await Promise.all(ends);

      expect(router.url).toBe(UNDONE);
    });

    it('says nothing after «Вийти», nor of the next session', async () => {
      loginFile.settle(Opened);
      await router.navigateByUrl('/login');

      await refuseLate();

      expect(router.url).toBe('/login');
      expect(auth.signOut).not.toHaveBeenCalled();
      await router.navigateByUrl(CARD);
      await expireForRead();
      expect(router.url).toBe(EXPIRED);
    });
  });

  it('says it in a full load too, when the file of the sign-in form does not come', async () => {
    void expireForRead();
    await settled();
    void expireForAction();
    loginFile.settle(Promise.reject(new TypeError('no such file')));
    await settled();

    expect(browser.location.replace.calls.allArgs()).toEqual([[UNDONE]]);
  });

  it('forgets the action once it is told', async () => {
    loginFile.settle(Opened);
    await expireForAction();
    // Refused with the form open already: there is nothing more to say, and nothing is kept.
    await expireForAction();
    expect(router.url).toBe(UNDONE);

    await router.navigateByUrl(CARD);
    await expireForRead();
    expect(router.url).toBe(EXPIRED);
  });

  it('leaves alone a sign-in form that was opened for another reason', async () => {
    loginFile.settle(Opened);
    for (const address of ['/login', '/login?reason=notAdmin']) {
      await router.navigateByUrl(address);
      await expireForAction();
      expect(router.url).toBe(address);
    }

    await router.navigateByUrl(CARD);
    await expireForRead();
    expect(router.url).toBe(EXPIRED);
  });
});
