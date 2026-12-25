import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import {
  Component,
  createEnvironmentInjector,
  EnvironmentInjector,
  provideZonelessChangeDetection,
  runInInjectionContext,
  signal,
  type WritableSignal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  createUrlTreeFromSnapshot,
  provideRouter,
  Router,
  RouterOutlet,
  withRouterConfig,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom } from 'rxjs';
import { reportUnsaved, UnsavedChanges, unsavedChangesGuard } from './unsaved-changes';

@Component({ template: '' })
class Opened {}

@Component({ imports: [RouterOutlet], template: '<router-outlet />' })
class Card {}

describe('UnsavedChanges', () => {
  let router: Router;
  let location: Location;
  let unsaved: UnsavedChanges;
  let typed: WritableSignal<boolean>;
  let form: EnvironmentInjector;
  /** The listeners of `beforeunload`: Karma has one of its own, which would end the run. */
  let unloadListeners: Set<unknown>;

  /** Opens a form that reports `typed` until its injector is destroyed. */
  const openForm = (): void => {
    typed = signal(false);
    form = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    runInInjectionContext(form, () => reportUnsaved(typed));
  };

  /** Lets the router and the history go as far as they can: a step of either waits for a timer. */
  const settle = async (): Promise<void> => {
    for (let step = 0; step < 10; step++) {
      await new Promise((resolve) => setTimeout(resolve));
    }
  };

  /** Whether the browser is told to ask when the tab is reloaded or closed. */
  const asksBeforeUnload = (): boolean => {
    const event = new Event('beforeunload', { cancelable: true });
    unloadListeners.forEach((listener) => (listener as EventListener)(event));
    return event.defaultPrevented;
  };

  beforeEach(async () => {
    unloadListeners = new Set();
    const divert = (
      method: 'addEventListener' | 'removeEventListener',
      change: 'add' | 'delete',
    ) => {
      const native = window[method].bind(window);
      spyOn(window, method).and.callFake(
        (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: EventListenerOptions,
        ) =>
          type === 'beforeunload'
            ? void unloadListeners[change](listener)
            : native(type, listener, options),
      );
    };
    divert('addEventListener', 'add');
    divert('removeEventListener', 'delete');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(
          [
            {
              path: 'card/:id',
              component: Card,
              canDeactivate: [unsavedChangesGuard],
              runGuardsAndResolvers: 'always',
              children: [{ path: ':tab', component: Opened }],
            },
            {
              path: 'day',
              component: Opened,
              canActivate: [
                (route) =>
                  route.queryParamMap.has('date') ||
                  createUrlTreeFromSnapshot(route, [], { date: 'today' }),
              ],
            },
            { path: 'lost', loadComponent: () => Promise.reject(new TypeError('no such file')) },
            { path: '**', component: Opened },
          ],
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideLocationMocks(),
      ],
    });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    unsaved = TestBed.inject(UnsavedChanges);
    router.setUpLocationChangeListener();
    await RouterTestingHarness.create('/start');
    await router.navigateByUrl('/list');
    await router.navigateByUrl('/card/1/profile');
    await settle();
    openForm();
  });

  it('asks nothing while nothing is typed', async () => {
    await router.navigateByUrl('/list');

    expect(unsaved.asked()).toBeFalse();
    expect(router.url).toBe('/list');
  });

  for (const [what, url] of [
    ['a tab', '/card/1/services'],
    ['the same tab of another card', '/card/2/profile'],
    ['a section', '/clients'],
  ]) {
    it(`asks once before ${what}, and stays or leaves as answered`, async () => {
      typed.set(true);

      const stayed = router.navigateByUrl(url);
      await settle();
      expect(unsaved.asked()).toBeTrue();
      unsaved.answer(false);
      expect(await stayed).toBeFalse();
      expect(unsaved.asked()).toBeFalse();
      expect(router.url).toBe('/card/1/profile');

      const left = router.navigateByUrl(url);
      await settle();
      expect(unsaved.asked()).toBeTrue();
      unsaved.answer(true);
      expect(await left).toBeTrue();
      expect(unsaved.asked()).toBeFalse();
      expect(router.url).toBe(url);
    });
  }

  it('leaves the history as it was when the administrator stays after Back', async () => {
    typed.set(true);

    location.back();
    await settle();
    expect(unsaved.asked()).toBeTrue();
    unsaved.answer(false);
    await settle();
    expect(location.path()).toBe('/card/1/profile');
    expect(router.url).toBe('/card/1/profile');

    location.back();
    await settle();
    unsaved.answer(true);
    await settle();
    expect(location.path()).toBe('/list');
    expect(router.url).toBe('/list');

    location.back();
    await settle();
    expect(router.url).toBe('/start');
  });

  it('asks once on a way that a guard of the page ahead redirects', async () => {
    typed.set(true);

    const left = router.navigateByUrl('/day');
    await settle();
    unsaved.answer(true);
    await settle();

    expect(unsaved.asked()).toBeFalse();
    expect(await left).toBeTrue();
    expect(router.url).toBe('/day?date=today');
  });

  it('asks again after a page that did not open: the form is still there', async () => {
    typed.set(true);
    const lost = router.navigateByUrl('/lost');
    await settle();
    unsaved.answer(true);
    await expectAsync(lost).toBeRejected();

    void router.navigateByUrl('/clients');
    await settle();

    expect(unsaved.asked()).toBeTrue();
  });

  it('asks about the last way out alone', async () => {
    typed.set(true);
    const signOut = firstValueFrom(unsaved.mayLeave());
    expect(unsaved.asked()).toBeTrue();

    const first = router.navigateByUrl('/clients');
    await settle();
    expect(await signOut).toBeFalse();
    const second = router.navigateByUrl('/list');
    await settle();
    expect(await first).toBeFalse();
    unsaved.answer(true);

    expect(await second).toBeTrue();
    expect(router.url).toBe('/list');
  });

  it('takes the question back with the way out it was about', async () => {
    typed.set(true);
    location.back();
    await settle();
    expect(unsaved.asked()).toBeTrue();

    location.forward();
    await settle();

    expect(unsaved.asked()).toBeFalse();
    expect(router.url).toBe('/card/1/profile');
  });

  it('has the browser ask before the page is unloaded, only while something is typed', () => {
    TestBed.tick();
    expect(unloadListeners.size).toBe(0);

    typed.set(true);
    TestBed.tick();
    expect(asksBeforeUnload()).toBeTrue();

    typed.set(false);
    expect(asksBeforeUnload()).withContext('before the next render').toBeFalse();
    TestBed.tick();
    expect(unloadListeners.size).toBe(0);
  });

  it('asks nothing of a form that is closed', async () => {
    typed.set(true);
    TestBed.tick();
    form.destroy();

    expect(asksBeforeUnload()).toBeFalse();
    await router.navigateByUrl('/list');
    expect(router.url).toBe('/list');
  });

  it('asks about any of several open forms', async () => {
    openForm();
    const last = typed;
    openForm();
    last.set(true);

    void router.navigateByUrl('/list');
    await settle();

    expect(unsaved.asked()).toBeTrue();
  });

  it('asks nothing more, and takes an open question back, once nothing typed can be kept', async () => {
    typed.set(true);
    location.back();
    await settle();
    expect(unsaved.asked()).toBeTrue();

    unsaved.forget();

    expect(unsaved.asked()).toBeFalse();
    expect(asksBeforeUnload()).withContext('before the next render').toBeFalse();
    await router.navigateByUrl('/login');
    expect(router.url).toBe('/login');
  });
});
