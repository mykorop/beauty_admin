import { provideLocationMocks } from '@angular/common/testing';
import { Component, DOCUMENT, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { PageOpener } from './page-opener';

@Component({ template: '' })
class Opened {}

describe('PageOpener', () => {
  const browser = {
    body: { hidden: false },
    location: jasmine.createSpyObj<Location>('location', ['replace', 'reload']),
    defaultView: new EventTarget(),
  };
  let pages: PageOpener;

  beforeEach(() => {
    browser.body.hidden = false;
    browser.location.replace.calls.reset();
    browser.location.reload.calls.reset();
    browser.defaultView = new EventTarget();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: 'opens', component: Opened },
          { path: '**', loadComponent: () => Promise.reject(new TypeError('no such file')) },
        ]),
        provideLocationMocks(),
        { provide: DOCUMENT, useValue: browser },
      ],
    });
    pages = TestBed.inject(PageOpener);
  });

  /** Lets the navigation end, and tells whether `opening` has ended with it. */
  const hasEnded = async (opening: Promise<void>): Promise<boolean> => {
    let ended = false;
    const end = () => (ended = true);
    opening.then(end, end);
    await new Promise((resolve) => setTimeout(resolve));
    return ended;
  };

  /** What the browser says when it shows the page again: as it was left, or opened anew. */
  const showAgain = (persisted: boolean) =>
    browser.defaultView.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));

  it('leaves a page that opens to the router', async () => {
    await pages.open('/opens');
    await pages.leaveFor('/opens?again=1');

    expect(TestBed.inject(Router).url).toBe('/opens?again=1');
    expect(browser.location.replace).not.toHaveBeenCalled();
    expect(browser.body.hidden).toBeFalse();
  });

  it('loads the panel anew at the address of a page that does not open, and does not end', async () => {
    expect(await hasEnded(pages.open('/clients?q=Ana Rusu'))).toBeFalse();

    expect(browser.location.replace.calls.allArgs()).toEqual([['/clients?q=Ana%20Rusu']]);
    expect(browser.body.hidden).toBeFalse();
  });

  it('loads a path of the panel, whatever the address looks like', async () => {
    void pages.open('//evil.example/x');
    await hasEnded(Promise.resolve());

    expect(browser.location.replace.calls.allArgs()).toEqual([['/evil.example/x']]);
  });

  it('takes the page of an ended session off the screen before the load', async () => {
    const login = TestBed.inject(Router).createUrlTree(['/login'], {
      queryParams: { returnUrl: '/clients?q=1', reason: 'sessionExpired' },
    });

    expect(await hasEnded(pages.leaveFor(login))).toBeFalse();

    expect(browser.body.hidden).toBeTrue();
    expect(browser.location.replace.calls.allArgs()).toEqual([
      ['/login?returnUrl=%2Fclients%3Fq%3D1&reason=sessionExpired'],
    ]);
  });

  it('loads the same page anew, and lets nothing lead away from it meanwhile', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/opens');

    pages.openAnew();

    expect(browser.body.hidden).toBeTrue();
    expect(browser.location.reload).toHaveBeenCalledTimes(1);
    expect(await hasEnded(pages.leaveFor('/opens?reason=sessionExpired'))).toBeFalse();
    expect(router.url).toBe('/opens');
    expect(browser.location.replace).not.toHaveBeenCalled();
  });

  it('opens the page that was left anew when Back brings it out of the browser’s memory', async () => {
    showAgain(true);
    await hasEnded(pages.leaveFor('/login'));
    showAgain(false);
    expect(browser.location.reload).not.toHaveBeenCalled();

    showAgain(true);
    expect(browser.location.reload).toHaveBeenCalledTimes(1);
  });
});
