import { shownName, shownNames } from './shown-name';

describe('shownName', () => {
  it('is the name, without the spaces around it', () => {
    expect(shownName('Beauty Lab')).toBe('Beauty Lab');
    expect(shownName('  Beauty Lab ', 's1')).toBe('Beauty Lab');
  });

  it('is «—» for a missing name, and one of spaces only is missing', () => {
    for (const name of [null, undefined, '', '   ', '\t\u00a0\n']) {
      expect(shownName(name)).toBe('—');
    }
  });

  it('is the fallback of the place where it has one of its own', () => {
    expect(shownName('   ', 's1')).toBe('s1');
    expect(shownName('', 's1')).toBe('s1');
  });
});

describe('shownNames', () => {
  it('is the names in one line, a missing one among them too', () => {
    expect(shownNames(['Стрижка', 'Укладка'])).toBe('Стрижка, Укладка');
    expect(shownNames(['   ', 'Укладка'])).toBe('—, Укладка');
  });

  it('is «—» when there are none', () => {
    expect(shownNames([])).toBe('—');
  });
});
