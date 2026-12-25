import { ApplicationRef, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ScrollRegion } from './scroll-region';

@Component({
  imports: [ScrollRegion],
  template: `
    <div appScrollRegion="Зміни" style="width: 200px; overflow-x: auto">
      <div style="width: 200px; height: 20px"></div>
    </div>
  `,
})
class Host {}

describe('ScrollRegion', () => {
  let host: HTMLElement;
  let frame: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    host = TestBed.createComponent(Host).nativeElement;
    // Outside the document nothing has a width.
    document.body.append(host);
    frame = host.querySelector('div')!;
  });

  afterEach(() => host.remove());

  /** The element as wide as that, and drawn. */
  const setWidth = async (element: Element, width: number) => {
    (element as HTMLElement).style.width = `${width}px`;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await TestBed.inject(ApplicationRef).whenStable();
  };

  const regionAttributes = () =>
    ['role', 'tabindex', 'aria-label'].map((name) => frame.getAttribute(name));

  it('is a named stop only while its content is wider than it', async () => {
    const content = frame.firstElementChild!;

    await setWidth(frame, 199);
    expect(regionAttributes()).toEqual(['region', '0', 'Зміни']);
    await setWidth(frame, 200);
    expect(regionAttributes()).toEqual([null, null, null]);

    // The frame keeps its own size here.
    await setWidth(content, 201);
    expect(regionAttributes()).toEqual(['region', '0', 'Зміни']);
    await setWidth(content, 200);
    expect(regionAttributes()).toEqual([null, null, null]);
  });
});
