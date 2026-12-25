import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { hasBegun, watchBegun } from './visit-begun';

const START = '2026-09-25T06:00:00.000Z';
const MINUTE = 60_000;

describe('hasBegun', () => {
  const at = (now: string): boolean => hasBegun({ startTime: START }, Date.parse(now));

  it('is false until the booked start, and true from it on, however long ago it was', () => {
    expect(at('2026-09-21T06:00:00.000Z')).toBe(false);
    expect(at('2026-09-25T05:59:59.999Z')).toBe(false);
    expect(at('2026-09-25T06:00:00.000Z')).toBe(true);
    expect(at('2026-09-25T06:45:00.000Z')).toBe(true);
    expect(at('2027-09-25T06:00:00.000Z')).toBe(true);
  });

  it('compares instants, whatever offset the start is written with', () => {
    const now = Date.parse('2026-09-25T06:30:00.000Z');

    expect(hasBegun({ startTime: '2026-09-25T09:00:00+03:00' }, now)).toBe(true);
    expect(hasBegun({ startTime: '2026-09-25T06:00:00-04:00' }, now)).toBe(false);
  });

  it('holds nothing back over a start that cannot be read, as the backend does', () => {
    for (const startTime of ['', 'soon']) {
      expect(hasBegun({ startTime }, Date.now())).withContext(startTime).toBe(true);
    }
  });
});

describe('watchBegun', () => {
  const shown = signal({ startTime: START });

  @Component({ template: '{{ begun() }}' })
  class Details {
    readonly begun = watchBegun(shown);
  }

  /** Opens the details `before` the start, and answers what they say. */
  const openedBefore = (before: number) => {
    jasmine.clock().mockDate(new Date(Date.parse(START) - before));
    const fixture = TestBed.createComponent(Details);
    TestBed.tick();
    return { fixture, begun: fixture.componentInstance.begun };
  };
  const pass = (time: number): void => {
    jasmine.clock().tick(time);
    TestBed.tick();
  };

  beforeEach(() => {
    jasmine.clock().install();
    shown.set({ startTime: START });
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  afterEach(() => jasmine.clock().uninstall());

  it('turns true by itself at the start of the visit', () => {
    const { begun } = openedBefore(10 * MINUTE);
    expect(begun()).toBe(false);

    pass(10 * MINUTE - 1);
    expect(begun()).toBe(false);

    pass(1);
    expect(begun()).toBe(true);
  });

  it('sees within a minute that the start has passed while the computer slept', () => {
    const { begun } = openedBefore(3 * 60 * MINUTE);

    // The timers stood still meanwhile; only the clock went on.
    jasmine.clock().mockDate(new Date(Date.parse(START) + MINUTE));
    pass(MINUTE);

    expect(begun()).toBe(true);
  });

  it('goes by the start the Запис has now', () => {
    const { begun } = openedBefore(-MINUTE);
    expect(begun()).toBe(true);

    shown.set({ startTime: '2026-09-25T06:05:00.000Z' });
    TestBed.tick();
    expect(begun()).toBe(false);

    pass(4 * MINUTE);
    expect(begun()).toBe(true);
  });

  it('looks at the clock no more once the details are closed', () => {
    const { fixture, begun } = openedBefore(10 * MINUTE);

    fixture.destroy();
    pass(10 * MINUTE);

    expect(begun()).toBe(false);
  });
});
