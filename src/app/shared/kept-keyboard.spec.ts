import { tabFromPanel } from './kept-keyboard';

describe('tabFromPanel', () => {
  let panel: HTMLElement;
  let close: HTMLButtonElement;
  let reason: HTMLTextAreaElement;
  let confirm: HTMLButtonElement;

  beforeEach(() => {
    panel = document.createElement('div');
    panel.tabIndex = -1;
    panel.innerHTML = `
      <span class="p-hidden-focusable" tabindex="0">trap</span>
      <button>Close</button>
      <p>Text</p>
      <textarea></textarea>
      <button>Confirm</button>
      <span class="p-hidden-focusable" tabindex="0">trap</span>
    `;
    document.body.append(panel);
    [close, confirm] = Array.from(panel.querySelectorAll('button'));
    reason = panel.querySelector('textarea')!;
    panel.addEventListener('keydown', tabFromPanel);
  });

  afterEach(() => panel.remove());

  /** Presses a key on the element that has the focus, and says whether the browser may act on it. */
  const press = (key: string, shiftKey = false) =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
    );

  it('goes to the first control, and with Shift to the last', () => {
    panel.focus();
    expect(press('Tab')).toBeFalse();
    expect(document.activeElement).toBe(close);

    panel.focus();
    expect(press('Tab', true)).toBeFalse();
    expect(document.activeElement).toBe(confirm);
  });

  it('takes the controls as they are at the press', () => {
    close.remove();
    confirm.disabled = true;
    for (const shiftKey of [false, true]) {
      panel.focus();
      press('Tab', shiftKey);
      expect(document.activeElement).toBe(reason);
    }
  });

  it('stays on the panel while it has no control to go to', () => {
    [close, reason, confirm].forEach((control) => (control.disabled = true));
    panel.focus();
    expect(press('Tab')).toBeFalse();
    expect(document.activeElement).toBe(panel);
  });

  it('leaves Tab between the controls and every other key to the browser', () => {
    reason.focus();
    expect(press('Tab')).toBeTrue();
    panel.focus();
    expect(press('Escape')).toBeTrue();
    expect(document.activeElement).toBe(panel);
  });
});
