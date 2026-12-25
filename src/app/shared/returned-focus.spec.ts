import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { returnedFocus } from './returned-focus';

describe('returnedFocus', () => {
  let main: HTMLElement;
  let region: HTMLElement;
  let opener: HTMLButtonElement;
  let elsewhere: HTMLButtonElement;

  beforeEach(() => {
    main = document.createElement('main');
    main.tabIndex = -1;
    main.innerHTML = `
      <section data-focus-region tabindex="-1">
        <div data-focus-region tabindex="-1" id="nearest"><button id="opener">Close</button></div>
      </section>
      <button id="elsewhere">Next</button>
    `;
    document.body.append(main);
    region = main.querySelector('#nearest')!;
    opener = main.querySelector('#opener')!;
    elsewhere = main.querySelector('#elsewhere')!;
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  afterEach(() => main.remove());

  /** A dialog opened from the button, which has the focus of its own since. */
  const opened = () => {
    const focus = TestBed.runInInjectionContext(returnedFocus);
    opener.focus();
    focus.remember();
    elsewhere.focus();
    return focus;
  };

  it('goes back to what opened the dialog', () => {
    opened().giveBack();

    expect(document.activeElement).toBe(opener);
  });

  it('goes to the nearest region round it once that has gone, and leaves the page where it is', () => {
    const focus = opened();
    const given = spyOn(region, 'focus').and.callThrough();
    opener.remove();

    focus.giveBack();

    expect(document.activeElement).toBe(region);
    expect(given).toHaveBeenCalledOnceWith({ preventScroll: true });
  });

  it('goes to the page once the region has gone too', () => {
    const focus = opened();
    main.querySelector('section')!.remove();

    focus.giveBack();

    expect(document.activeElement).toBe(main);
  });

  it('goes to the page of an opener that stood in no region', () => {
    const focus = TestBed.runInInjectionContext(returnedFocus);
    elsewhere.focus();
    focus.remember();
    elsewhere.remove();

    focus.giveBack();

    expect(document.activeElement).toBe(main);
  });

  it('is given back once for each opening', () => {
    const focus = opened();
    focus.giveBack();
    elsewhere.focus();

    focus.giveBack();

    expect(document.activeElement).toBe(elsewhere);
  });
});
