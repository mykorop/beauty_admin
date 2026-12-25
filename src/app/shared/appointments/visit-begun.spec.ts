import { hasBegun } from './visit-begun';

const START = '2026-09-25T06:00:00.000Z';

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
