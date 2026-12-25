import { Location } from '@angular/common';
import { Component, inject, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { KeptScroll, SCROLL_TO } from './kept-scroll';

/** The height of a page whose rows have not arrived: too low to scroll. */
const EMPTY = 80;
const FULL = 1000;

@Component({ template: '' })
class Blank {}

/** Writes the view it shows into its address as it opens, like «Записи». */
@Component({ template: '' })
class Rewriting {
  constructor() {
    // The page left is gone by now, and the rows of this one are still to come.
    document.querySelector<HTMLElement>('[appKeptScroll]')!.style.height = `${EMPTY}px`;
    const router = inject(Router);
    if (!router.url.includes('?')) {
      void router.navigateByUrl(`${router.url}?date=2026-12-25`, { replaceUrl: true, info: null });
    }
  }
}

@Component({
  imports: [KeptScroll, RouterOutlet],
  template: `
    <main style="height: 100px; overflow: auto">
      <div appKeptScroll><router-outlet /></div>
    </main>
  `,
})
class Shell {}

describe('KeptScroll', () => {
  let router: Router;
  let shell: HTMLElement;
  let workspace: HTMLElement;
  let page: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: 'appointments', component: Rewriting },
          { path: '**', component: Blank },
        ]),
      ],
    });
    router = TestBed.inject(Router);
    // From here on it follows Back and Forward, as in the app.
    router.initialNavigation();
    shell = TestBed.createComponent(Shell).nativeElement;
    // Outside the document nothing has a height.
    document.body.append(shell);
    workspace = shell.querySelector('main')!;
    page = shell.querySelector('div')!;
  });

  afterEach(() => shell.remove());

  /** The page as high as that, and drawn. */
  const setHeight = async (height: number) => {
    page.style.height = `${height}px`;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  };

  /** Goes there. The rows of the page are still to come. */
  const open = async (url: string, info?: unknown) => {
    await router.navigateByUrl(url, { info });
    await setHeight(EMPTY);
  };

  const arrived = () =>
    firstValueFrom(router.events.pipe(filter((event) => event instanceof NavigationEnd)));

  /** The navigation that opens it never ends: the one that rewrites its address does. */
  const openRewriting = async (info: unknown) => {
    const end = arrived();
    void router.navigateByUrl('/appointments', { info });
    await end;
  };

  const goBack = async () => {
    const end = arrived();
    TestBed.inject(Location).back();
    await end;
    await setHeight(EMPTY);
  };

  /** Opens the list, reads it down to 400 and opens a card from there. */
  const leaveAt400 = async (list: string, card: string) => {
    await open(list);
    await setHeight(FULL);
    workspace.scrollTop = 400;
    await open(card);
    expect(workspace.scrollTop).toBe(0);
  };

  it('returns on Back to where the address was left, once the rows are there', async () => {
    await leaveAt400('/clients?page=2', '/clients/c1');

    await goBack();
    expect(workspace.scrollTop).toBe(0);

    await setHeight(FULL);
    expect(workspace.scrollTop).toBe(400);
  });

  it('holds the page there while its parts arrive, and at its end while they are too few', async () => {
    await leaveAt400('/dashboard', '/salons/s1');
    await goBack();

    await setHeight(300);
    expect(workspace.scrollTop).toBe(200);
    await setHeight(FULL);
    expect(workspace.scrollTop).toBe(400);

    await setHeight(EMPTY);
    await setHeight(FULL);
    expect(workspace.scrollTop).toBe(400);
  });

  for (const [what, act] of [
    ['a turn of the wheel', () => page.dispatchEvent(new WheelEvent('wheel', { deltaY: 10 }))],
    ['a click', () => page.dispatchEvent(new PointerEvent('pointerdown'))],
    ['a key', () => page.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))],
  ] as const) {
    it(`leaves the page to the person after ${what}`, async () => {
      await leaveAt400('/clients', '/clients/c1');
      await goBack();

      act();
      await setHeight(FULL);

      expect(workspace.scrollTop).toBe(0);
    });
  }

  it('leaves the page to whatever else has scrolled it', async () => {
    await leaveAt400('/clients', '/clients/c1');
    await goBack();
    await setHeight(FULL);

    workspace.scrollTop = 150;
    await setHeight(FULL);
    await setHeight(FULL + 100);

    expect(workspace.scrollTop).toBe(150);
  });

  it('is not put off by a swipe sideways, which is how a trackpad goes back', async () => {
    await leaveAt400('/clients', '/clients/c1');
    await goBack();

    page.dispatchEvent(new WheelEvent('wheel', { deltaX: -40, deltaY: 3 }));
    await setHeight(FULL);

    expect(workspace.scrollTop).toBe(400);
  });

  it('keeps the place of a page left again before its rows came', async () => {
    await leaveAt400('/clients', '/clients/c1');
    await goBack();
    await open('/clients/c1');

    await goBack();
    await setHeight(FULL);

    expect(workspace.scrollTop).toBe(400);
  });

  it('keeps it also when one way out overtakes another', async () => {
    await leaveAt400('/clients', '/clients/c1');
    await goBack();
    void router.navigateByUrl('/clients/c2');
    await open('/clients/c3');

    await goBack();
    await setHeight(FULL);

    expect(workspace.scrollTop).toBe(400);
  });

  it('keeps the place of a page left for one that rewrites its address as it opens', async () => {
    await open('/salons');
    await setHeight(FULL);
    workspace.scrollTop = 400;
    await openRewriting(SCROLL_TO.top);
    expect(router.url).toBe('/appointments?date=2026-12-25');

    await goBack();
    await setHeight(FULL);

    expect(workspace.scrollTop).toBe(400);
  });

  it('opens such a page from the top when asked', async () => {
    await open('/salons');
    await setHeight(FULL);
    workspace.scrollTop = 400;

    // Even empty it is high enough to scroll.
    workspace.style.height = '50px';
    await openRewriting(SCROLL_TO.top);

    expect(workspace.scrollTop).toBe(0);
  });

  it('returns there by a link that asks for it, from anywhere in the section', async () => {
    await leaveAt400('/clients?q=maria', '/clients/c1/profile');
    await open('/clients/c1/history');

    await open('/clients?q=maria', SCROLL_TO.placeLeft);
    await setHeight(FULL);

    expect(workspace.scrollTop).toBe(400);
  });

  it('goes by such a link to the top once the section was left', async () => {
    await leaveAt400('/clients', '/audit-log');
    await open('/clients/c1');
    await setHeight(FULL);
    workspace.scrollTop = 30;

    await router.navigateByUrl('/clients', { info: SCROLL_TO.placeLeft });

    expect(workspace.scrollTop).toBe(0);
  });

  it('does not return there by any other link', async () => {
    await leaveAt400('/clients', '/clients/c1');

    await open('/clients');
    await setHeight(FULL);

    expect(workspace.scrollTop).toBe(0);
  });

  it('goes to the top only when asked, at the address on the screen too', async () => {
    await open('/salons');
    await setHeight(FULL);
    workspace.scrollTop = 400;

    await router.navigateByUrl('/salons?status=active');
    expect(workspace.scrollTop).toBe(400);

    await router.navigateByUrl('/salons?status=active&page=2', { info: SCROLL_TO.top });
    expect(workspace.scrollTop).toBe(0);

    workspace.scrollTop = 400;
    await router.navigateByUrl('/salons?status=active&page=2', { info: SCROLL_TO.top });
    expect(workspace.scrollTop).toBe(0);
  });
});
