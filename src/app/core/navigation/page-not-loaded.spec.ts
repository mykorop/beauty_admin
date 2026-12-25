import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component, ErrorHandler, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  withNavigationErrorHandler,
  withRouterConfig,
} from '@angular/router';
import { MessageService, type ToastMessageOptions } from 'primeng/api';
import { tellPageNotLoaded } from './page-not-loaded';

@Component({ template: '' })
class Opened {}

describe('tellPageNotLoaded', () => {
  const failure = new TypeError('no such file');
  let router: Router;
  let told: ToastMessageOptions[];
  let reported: unknown[];

  beforeEach(() => {
    told = [];
    reported = [];
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(
          [
            { path: 'opens', component: Opened },
            { path: '**', loadComponent: () => Promise.reject(failure) },
          ],
          withNavigationErrorHandler(tellPageNotLoaded),
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideLocationMocks(),
        MessageService,
        {
          provide: ErrorHandler,
          useValue: { handleError: (error: unknown) => reported.push(error) },
        },
      ],
    });
    TestBed.inject(MessageService).messageObserver.subscribe((message) =>
      told.push(message as ToastMessageOptions),
    );
    router = TestBed.inject(Router);
  });

  it('tells a page that does not open for a while, reports it and leaves the page before it', async () => {
    await router.navigateByUrl('/opens');

    // Whoever started the navigation still hears of it.
    await expectAsync(router.navigateByUrl('/clients')).toBeRejectedWith(failure);

    expect(told.map(({ detail }) => detail)).toEqual([
      'Сторінку не вдалося відкрити. Перевірте з’єднання і спробуйте ще раз. Якщо не допоможе, оновіть сторінку.',
    ]);
    expect(told[0].sticky).toBeFalse();
    expect(told[0].life).toBeGreaterThan(0);
    expect(reported).toEqual([failure]);
    expect(TestBed.inject(Location).path()).toBe('/opens');
  });

  it('with no page open yet, tells it for good and keeps the address asked for', async () => {
    await expectAsync(router.navigateByUrl('/clients?q=Ana')).toBeRejectedWith(failure);

    expect(told.map(({ sticky }) => sticky)).toEqual([true]);
    expect(TestBed.inject(Location).path()).toBe('/clients?q=Ana');
  });

  it('with no page open after a reload, stays at the entry of the history that was reloaded', async () => {
    const location = TestBed.inject(Location);
    // As the router numbered them before the reload.
    ['/salons', '/salons/s1/profile', '/clients?q=Ana'].forEach((url, number) =>
      location.go(url, '', { navigationId: number + 1, ɵrouterPageId: number }),
    );

    await expectAsync(router.navigateByUrl('/clients?q=Ana')).toBeRejectedWith(failure);

    expect(location.path()).toBe('/clients?q=Ana');
    expect(location.getState()).toEqual({ navigationId: 3, ɵrouterPageId: 2 });
  });
});
