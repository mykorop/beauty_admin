import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { EditFocus, focusReload } from './edit-focus';

@Component({
  imports: [EditFocus],
  template: `
    @if (shown()) {
      <main id="main" tabindex="-1">
        @if (editing(); as id) {
          <form [appEditFocus]="'edit-' + id">
            <input id="account" disabled />
            <span id="city" role="combobox" tabindex="-1" aria-disabled="true"></span>
            <input id="later" type="radio" name="when" />
            <input id="now" type="radio" name="when" checked />
            <input id="name" />
            <button id="reload" type="button">Reload</button>
          </form>
        } @else {
          <button id="edit-1">Edit</button>
          <button id="edit-2" [disabled]="full()">Edit</button>
          @if (table()) {
            <div id="table" role="region" tabindex="0"></div>
          }
        }
        @for (id of ['top', 'bottom']; track id) {
          <p>
            @if (asked() === id) {
              <input [id]="'reason-' + id" [appEditFocus]="'ask-' + id" />
            } @else {
              <button [id]="'ask-' + id">Ask</button>
            }
          </p>
        }
      </main>
    }
    <button id="outside">Outside</button>
  `,
})
class Page {
  readonly shown = signal(true);
  readonly editing = signal<string | null>(null);
  readonly full = signal(false);
  readonly table = signal(true);
  readonly asked = signal<string | null>(null);
}

describe('EditFocus', () => {
  let fixture: ComponentFixture<Page>;
  let page: Page;

  const byId = (id: string): HTMLElement => document.getElementById(id)!;
  const focused = (): string => document.activeElement!.id;

  /** Presses the control that opens the form of a record. */
  const open = async (id: string) => {
    byId(`edit-${id}`).focus();
    page.editing.set(id);
    await fixture.whenStable();
  };
  /** Cancels or saves, with the focus in the form. */
  const close = async () => {
    page.editing.set(null);
    await fixture.whenStable();
  };
  /** Whether a key pressed now does what it does by itself. */
  const press = (type: 'keydown' | 'keyup', init: KeyboardEventInit = {}): boolean =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true, ...init }),
    );

  beforeEach(async () => {
    // In the document: a detached element never gets the focus.
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(Page);
    document.body.append(fixture.nativeElement);
    page = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('opens the form on the first field that can be used: of a group, on the chosen one', async () => {
    await open('1');

    expect(focused()).toBe('now');
  });

  it('gives the focus back to the control of the same record', async () => {
    await open('2');
    await close();
    expect(focused()).toBe('edit-2');

    await open('1');
    await close();
    expect(focused()).toBe('edit-1');
  });

  it('gives it to the table when that control has gone or is disabled', async () => {
    await open('2');
    page.full.set(true);
    await close();
    expect(focused()).toBe('table');

    await open('1');
    page.editing.set('gone');
    await fixture.whenStable();
    await close();
    expect(focused()).toBe('table');
  });

  it('leaves the focus where it has gone meanwhile', async () => {
    await open('1');
    byId('outside').focus();

    await close();

    expect(focused()).toBe('outside');
  });

  it('gives nothing back once the place of the form has been left', async () => {
    await open('1');

    page.shown.set(false);
    page.editing.set(null);
    await fixture.whenStable();

    expect(document.activeElement).toBe(document.body);
  });

  it('gives it to the page when there is no table either', async () => {
    page.table.set(false);
    await open('1');
    page.editing.set('gone');
    await fixture.whenStable();

    await close();

    expect(focused()).toBe('main');
  });

  it('opens the form of another record as the last one closes, whichever comes first', async () => {
    for (const [from, to] of [
      ['top', 'bottom'],
      ['bottom', 'top'],
    ]) {
      page.asked.set(from);
      await fixture.whenStable();
      expect(focused()).toBe(`reason-${from}`);

      byId(`ask-${to}`).focus();
      page.asked.set(to);
      await fixture.whenStable();

      expect(focused()).toBe(`reason-${to}`);
      (document.activeElement as HTMLElement).blur();
      page.asked.set(null);
      await fixture.whenStable();
    }
  });

  it('opens a form nobody has pressed for without taking the focus', async () => {
    byId('outside').focus();

    page.editing.set('1');
    await fixture.whenStable();

    expect(focused()).toBe('outside');
  });

  it('presses nothing with a key still held down, until one is pressed anew', async () => {
    await open('1');
    expect(press('keydown', { repeat: true })).toBeFalse();
    // The key that led to the control may be let go after the one that pressed it.
    press('keyup', { key: 'Tab' });
    expect(press('keydown', { repeat: true })).toBeFalse();

    press('keyup');

    expect(press('keydown')).toBeTrue();
    expect(press('keydown', { repeat: true })).toBeTrue();
  });

  it('puts the focus on «Перезавантажити», unless it has left the form', async () => {
    await open('1');
    const form = document.querySelector('form')!;

    byId('outside').focus();
    focusReload(form, byId('reload'));
    expect(focused()).toBe('outside');

    byId('name').focus();
    focusReload(form, byId('reload'));
    expect(focused()).toBe('reload');
  });
});
