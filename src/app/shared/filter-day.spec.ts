import { editsPart, finishedDay, leavesPart } from './filter-day';

const held = (value: string, badInput = false) => finishedDay({ value, validity: { badInput } });

describe('finishedDay', () => {
  it('is the day a date input holds', () => {
    expect(held('2026-12-28')).toBe('2026-12-28');
    expect(held('2000-01-01')).toBe('2000-01-01');
  });

  it('is empty for an input that was cleared', () => {
    expect(held('')).toBe('');
  });

  it('is none while a part of the date is missing', () => {
    // The browser reports such an input as empty too.
    expect(held('', true)).toBeNull();
  });

  it('is none while the year is being typed', () => {
    for (const day of ['0002-12-28', '0020-12-28', '0202-12-28', '1999-12-31']) {
      expect(held(day)).withContext(day).toBeNull();
    }
  });

  it('is none for a year with a digit too many', () => {
    // Chrome takes six digits, and an address that holds such a year reads as «not set».
    expect(held('20266-12-28')).toBeNull();
  });
});

describe('the keys of a date input', () => {
  const kinds = (key: string, altKey = false) => ({
    edits: editsPart({ key, altKey }),
    leaves: leavesPart({ key }),
  });

  it('change a part of the date', () => {
    for (const key of ['0', '9', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown']) {
      expect(kinds(key)).withContext(key).toEqual({ edits: true, leaves: false });
    }
  });

  it('move to another part', () => {
    for (const key of ['Tab', 'ArrowLeft', 'ArrowRight']) {
      expect(kinds(key)).withContext(key).toEqual({ edits: false, leaves: true });
    }
  });

  it('do neither when they finish the date or open the calendar', () => {
    for (const key of ['Enter', 'Escape', ' ', 'F1', 'F4', 'F10']) {
      expect(kinds(key)).withContext(key).toEqual({ edits: false, leaves: false });
    }
    expect(kinds('ArrowDown', true)).toEqual({ edits: false, leaves: false });
    // Chrome steps the date by this one as well.
    expect(kinds('ArrowUp', true).edits).toBeTrue();
  });
});
