import { dayAfterKey, dayWithin, readDay, writeDay } from './date-field';

describe('readDay', () => {
  const cases: [typed: string, day: string | null][] = [
    ['28.12.2026', '2026-12-28'],
    ['01.02.2027', '2027-02-01'],
    // The day comes first, whatever stands between the parts.
    ['03/12/2026', '2026-12-03'],
    ['03-12-2026', '2026-12-03'],
    ['03 12 2026', '2026-12-03'],
    ['3.2.2026', '2026-02-03'],
    // Digits alone, as they are typed the fastest.
    ['28122026', '2026-12-28'],
    // As a day stands in an address of the panel.
    ['2026-12-28', '2026-12-28'],
    // What a paste brings around the date.
    [' 28.12.2026\t', '2026-12-28'],
    ['29.02.2028', '2028-02-29'],
    ['01.01.2000', '2000-01-01'],
    // Emptied.
    ['', ''],
    ['  ', ''],
    // On the way to a date. The year is never guessed: «20» is the beginning of 2026.
    ['2', null],
    ['28.12', null],
    ['28.12.', null],
    ['28.12.20', null],
    ['28.12.202', null],
    ['281220', null],
    ['2812202', null],
    // No such day.
    ['31.02.2026', null],
    ['29.02.2026', null],
    ['28.13.2026', null],
    ['00.12.2026', null],
    ['12282026', null],
    ['2026-02-31', null],
    // Older than anything on the platform, or a digit too many.
    ['31.12.1999', null],
    ['28.12.0202', null],
    ['28.12.20266', null],
    // Two different signs, a year in the middle, words.
    ['28.12/2026', null],
    ['2026.12.28', null],
    ['28.12.2026 10:00', null],
    ['abc', null],
  ];

  for (const [typed, day] of cases) {
    it(`takes «${typed}» for ${day === '' ? 'no day' : day}`, () => {
      expect(readDay(typed)).toBe(day);
    });
  }
});

describe('writeDay', () => {
  it('writes the day first', () => {
    expect(writeDay('2026-12-03')).toBe('03.12.2026');
  });

  it('writes nothing for no day', () => {
    expect(writeDay('')).toBe('');
  });
});

describe('dayWithin', () => {
  it('moves a day outside the limits to the nearer of them', () => {
    expect(dayWithin('2026-12-20', '2026-12-21', '2027-01-05')).toBe('2026-12-21');
    expect(dayWithin('2027-01-06', '2026-12-21', '2027-01-05')).toBe('2027-01-05');
    expect(dayWithin('2026-12-31', '2026-12-21', '2027-01-05')).toBe('2026-12-31');
  });

  it('takes a missing limit for none', () => {
    expect(dayWithin('2026-12-20', '', null)).toBe('2026-12-20');
    expect(dayWithin('2026-12-20', undefined, '2026-12-01')).toBe('2026-12-01');
  });
});

describe('dayAfterKey', () => {
  const after = (key: string, day = '2026-12-28') => dayAfterKey(key, day);

  it('goes by days and by weeks, into the next month and the next year', () => {
    expect(after('ArrowLeft')).toBe('2026-12-27');
    expect(after('ArrowRight')).toBe('2026-12-29');
    expect(after('ArrowUp')).toBe('2026-12-21');
    expect(after('ArrowDown')).toBe('2027-01-04');
    expect(after('ArrowLeft', '2027-01-01')).toBe('2026-12-31');
  });

  it('goes to the ends of the month', () => {
    expect(after('Home')).toBe('2026-12-01');
    expect(after('End')).toBe('2026-12-31');
    expect(after('End', '2028-02-10')).toBe('2028-02-29');
  });

  it('goes by months, and to the last day of one that is shorter', () => {
    expect(after('PageUp')).toBe('2026-11-28');
    expect(after('PageDown')).toBe('2027-01-28');
    expect(after('PageDown', '2027-01-31')).toBe('2027-02-28');
    expect(after('PageUp', '2027-03-31')).toBe('2027-02-28');
  });

  it('goes nowhere with any other key', () => {
    for (const key of ['Enter', ' ', 'Tab', 'Escape', '1']) {
      expect(after(key)).withContext(key).toBeNull();
    }
  });
});
