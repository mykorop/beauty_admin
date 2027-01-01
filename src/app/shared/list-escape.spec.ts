import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { renderOnEscape } from './list-escape';

/** Closes as a `p-select` does: at the press, and the event goes no farther. */
@Component({ template: '<button (keydown)="close($event)">{{ state() }}</button>' })
class List {
  readonly state = signal('open');

  close(event: Event): void {
    this.state.set('closed');
    event.stopPropagation();
  }
}

describe('renderOnEscape', () => {
  let button: HTMLButtonElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.runInInjectionContext(renderOnEscape);
    const fixture = TestBed.createComponent(List);
    await fixture.whenStable();
    button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
  });

  const press = (key: string) =>
    button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

  it('shows what an Escape has changed before anything else can happen', () => {
    expect(button.textContent).toBe('open');
    press('Escape');
    expect(button.textContent).toBe('closed');
  });

  it('leaves any other key to the next render', () => {
    press('Enter');
    expect(button.textContent).toBe('open');
  });
});
