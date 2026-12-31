import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { KeptFocus } from './kept-focus';

describe('KeptFocus', () => {
  let page: HTMLElement;
  let button: HTMLButtonElement;
  let other: HTMLButtonElement;

  beforeEach(() => {
    page = document.createElement('div');
    page.innerHTML = `
      <button>Save</button>
      <button>Other</button>
    `;
    document.body.append(page);
    [button, other] = Array.from(page.querySelectorAll('button'));
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.inject(KeptFocus);
  });

  afterEach(() => page.remove());

  /** Disables the button while it has the focus, and waits until the browser takes that from it. */
  const loseFocus = async () => {
    button.focus();
    const taken = new Promise((resolve) =>
      button.addEventListener('blur', resolve, { once: true }),
    );
    button.disabled = true;
    await taken;
    expect(document.activeElement).toBe(document.body);
  };

  /** Lets `KeptFocus` see the change as well. */
  const setDisabled = async (target: HTMLButtonElement, disabled: boolean) => {
    target.disabled = disabled;
    await new Promise((resolve) => setTimeout(resolve));
  };

  it('gives the focus back to a button that is enabled again, each time', async () => {
    for (let request = 0; request < 2; request++) {
      await loseFocus();
      await setDisabled(button, false);
      expect(document.activeElement).toBe(button);
    }
  });

  it('leaves the focus where it has gone meanwhile', async () => {
    await loseFocus();
    other.focus();

    await setDisabled(button, false);

    expect(document.activeElement).toBe(other);
  });

  it('gives nothing back once the pointer was pressed', async () => {
    await loseFocus();
    page.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

    await setDisabled(button, false);

    expect(document.activeElement).toBe(document.body);
  });

  it('gives nothing back while the button still waits, whatever else is enabled', async () => {
    other.disabled = true;
    await loseFocus();

    await setDisabled(other, false);
    expect(document.activeElement).toBe(document.body);

    await setDisabled(button, false);
    expect(document.activeElement).toBe(button);
  });

  it('gives nothing to a button that has left the page', async () => {
    await loseFocus();

    button.remove();
    await setDisabled(button, false);

    expect(document.activeElement).toBe(document.body);
  });

  it('gives the focus to a button that is to have it next, once it is enabled', async () => {
    button.disabled = true;
    TestBed.inject(KeptFocus).waitFor(button);

    await setDisabled(button, false);

    expect(document.activeElement).toBe(button);
  });

  it('has the place it is given hold the focus until that button is enabled', async () => {
    page.tabIndex = -1;
    const wait = () => {
      button.disabled = true;
      TestBed.inject(KeptFocus).waitFor(button, page);
      expect(document.activeElement).toBe(page);
    };
    wait();
    await setDisabled(button, false);
    expect(document.activeElement).toBe(button);

    button.blur();
    wait();
    other.focus();
    page.focus();
    await setDisabled(button, false);
    expect(document.activeElement).toBe(page);
  });

  it('waits for no button that could have the focus already, nor against another focus', async () => {
    const keptFocus = TestBed.inject(KeptFocus);
    keptFocus.waitFor(button);
    await setDisabled(other, true);
    expect(document.activeElement).toBe(document.body);

    await setDisabled(other, false);
    other.focus();
    button.disabled = true;
    keptFocus.waitFor(button);
    await setDisabled(button, false);
    expect(document.activeElement).toBe(other);
  });

  it('gives nothing to a button that was disabled after it had lost the focus', async () => {
    button.focus();
    button.blur();

    await setDisabled(button, true);
    await setDisabled(button, false);

    expect(document.activeElement).toBe(document.body);
  });
});
