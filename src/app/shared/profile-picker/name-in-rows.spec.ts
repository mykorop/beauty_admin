import { signal } from '@angular/core';
import { nameInRows } from './name-in-rows';

describe('nameInRows', () => {
  const setUp = (chosen: string | null, names: string[] | undefined) => {
    const filter = signal(chosen);
    const rows = signal(names);
    return { filter, rows, name: nameInRows(filter, rows) };
  };

  it('is the first name the rows of the chosen one say, once they are there', () => {
    const { rows, name } = setUp('m1', undefined);
    expect(name()).toBe('');

    rows.set(['', '  ', ' Olga Left ', 'Olga Before']);
    expect(name()).toBe('Olga Left');
  });

  it('stays while other rows of the same one are read, and when none of them names him', () => {
    const { rows, name } = setUp('m1', ['Olga Left']);
    expect(name()).toBe('Olga Left');

    for (const names of [undefined, [], ['']]) {
      rows.set(names);
      expect(name()).toBe('Olga Left');
    }
  });

  it('is never the name of the one chosen before, nor of anybody when none is chosen', () => {
    const { filter, rows, name } = setUp('m1', ['Olga Left']);
    expect(name()).toBe('Olga Left');

    filter.set('m3');
    rows.set(undefined);
    expect(name()).toBe('');

    filter.set(null);
    rows.set(['Ion Popa']);
    expect(name()).toBe('');
  });
});
