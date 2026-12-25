import {
  afterNextRender,
  Component,
  Directive,
  ElementRef,
  inject,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AnswerInView } from './answer-in-view';

/** Takes the focus once it is drawn, if it is to, and the page scrolls to it. */
@Directive({ selector: '[takesFocus]' })
class TakesFocus {
  readonly takesFocus = input.required<boolean>();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => {
      if (this.takesFocus()) {
        element.focus();
      }
    });
  }
}

@Component({
  imports: [AnswerInView, TakesFocus],
  template: `
    <button id="elsewhere"></button>
    <!--
      No scroll anchoring: the font of the panel may arrive during a test, the empty line of the field
      is then a pixel lower or higher, and the browser moves the window after it.
    -->
    <div
      id="window"
      tabindex="-1"
      style="position: relative; height: 200px; overflow: auto; overflow-anchor: none"
    >
      <form>
        <input style="display: block; box-sizing: border-box; height: 300px" />
        @if (answered()) {
          <div
            id="answer"
            style="scroll-margin: 8px"
            appAnswerInView
            [style.height.px]="height()"
          ></div>
          <!-- In the same view and after the answer, so that its hook is the later one. -->
          <button
            type="button"
            [takesFocus]="focused()"
            style="position: absolute; top: 0"
          ></button>
        }
        <button type="submit" style="display: block; box-sizing: border-box; height: 40px"></button>
      </form>
      <div style="height: 1000px"></div>
    </div>
  `,
})
class Host {
  readonly answered = signal(false);
  readonly focused = signal(false);
  readonly height = signal(100);
}

describe('AnswerInView', () => {
  let fixture: ComponentFixture<Host>;
  let host: HTMLElement;
  let frame: HTMLElement;

  const find = (selector: string) => host.querySelector<HTMLElement>(selector)!;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(Host);
    host = fixture.nativeElement;
    // Outside the document nothing has a height or a focus.
    document.body.append(host);
    fixture.detectChanges();
    frame = find('#window');
    // The button is at the very edge: 300 px of the field and its own 40.
    frame.scrollTop = 140;
  });

  afterEach(() => host.remove());

  const answer = async () => {
    fixture.componentInstance.answered.set(true);
    await fixture.whenStable();
  };

  it('brings the whole answer on the screen, with a margin, and leaves the focus alone', async () => {
    await answer();

    expect(frame.scrollTop).toBe(300 + 100 + 8 - 200);
    expect(document.activeElement).toBe(document.body);
  });

  it('shows one higher than the window from its beginning', async () => {
    fixture.componentInstance.height.set(500);

    await answer();

    expect(frame.scrollTop).toBe(300 - 8);
  });

  it('moves nothing for one that is on the screen already', async () => {
    frame.scrollTop = 250;

    await answer();

    expect(frame.scrollTop).toBe(250);
  });

  it('comes to one that opens above the window too', async () => {
    frame.scrollTop = 600;

    await answer();

    expect(frame.scrollTop).toBe(300 - 8);
  });

  it('moves only as it appears, not when it changes', async () => {
    await answer();
    frame.scrollTop = 0;

    fixture.componentInstance.height.set(150);
    await fixture.whenStable();

    expect(frame.scrollTop).toBe(0);
  });

  for (const [where, selector] of [
    ['in the form', 'input'],
    ['on what the form stands in', '#window'],
  ]) {
    it(`comes on the screen with the focus ${where}`, async () => {
      find(selector).focus({ preventScroll: true });

      await answer();

      expect(frame.scrollTop).toBe(300 + 100 + 8 - 200);
      expect(document.activeElement).toBe(find(selector));
    });
  }

  it('has the last word when the focus moves in the same render, and the page with it', async () => {
    fixture.componentInstance.focused.set(true);

    await answer();

    expect(document.activeElement).toBe(find('form [type=button]'));
    expect(frame.scrollTop).toBe(300 + 100 + 8 - 200);
  });

  it('leaves the page to a person who is busy outside the form', async () => {
    find('#elsewhere').focus({ preventScroll: true });

    await answer();

    expect(frame.scrollTop).toBe(140);
  });
});
