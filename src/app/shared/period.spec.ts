import { readPeriodNote, readPeriod } from './period';

const params = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

describe('a period either end of which may stand open', () => {
  it('is read as the address has it, and nothing is left out', () => {
    for (const asked of [
      { from: '2026-09-01', to: '2026-09-21' },
      { from: '2026-09-10', to: '2026-09-10' },
    ]) {
      expect(readPeriod(params(asked))).toEqual(asked);
      expect(readPeriodNote(params(asked))).toBeNull();
    }
  });

  it('may have one end or none', () => {
    expect(readPeriod(params({ to: '2026-09-21' }))).toEqual({ from: null, to: '2026-09-21' });
    expect(readPeriod(params({}))).toEqual({ from: null, to: null });
    expect(readPeriodNote(params({ to: '2026-09-21' }))).toBeNull();
    expect(readPeriodNote(params({}))).toBeNull();
  });

  it('loses an end before the start, and says which', () => {
    const reversed = params({ from: '2026-09-10', to: '2026-09-01' });

    expect(readPeriod(reversed)).toEqual({ from: '2026-09-10', to: null });
    expect(readPeriodNote(reversed)).toEqual({ kind: 'endLeftOut', to: '2026-09-01' });
  });

  it('has nothing to say of what is not a day', () => {
    expect(readPeriodNote(params({ from: '2026-09-10', to: '2026-02-31' }))).toBeNull();
    expect(readPeriodNote(params({ from: '10.09.2026', to: '2026-09-01' }))).toBeNull();
  });
});
