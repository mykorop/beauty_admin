import { chosenLabel } from './chosen-label';

describe('chosenLabel', () => {
  const options = [
    { value: 'a', label: 'Ana Rusu' },
    { value: 'b', label: 'Ion Popa' },
  ];

  it('is the label of the chosen option', () => {
    expect(chosenLabel(options, 'b')).toBe('Ion Popa');
  });

  it('is empty with nothing chosen, or a value no option has', () => {
    expect(chosenLabel(options, null)).toBe('');
    expect(chosenLabel(options, 'c')).toBe('');
  });
});
