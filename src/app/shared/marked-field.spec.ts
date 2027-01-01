import { FormControl, FormGroup, Validators } from '@angular/forms';
import { isMarked, openedWrong, typedTogether } from './marked-field';

const STORED = 'a name longer than the limit of today';

/** Types into a field as an administrator does: a value set by the form itself is not typed. */
const type = (control: FormControl<string>, value: string): void => {
  control.markAsDirty();
  control.setValue(value);
};

describe('isMarked', () => {
  const name = () =>
    new FormControl(STORED, { nonNullable: true, validators: Validators.maxLength(10) });

  it('leaves alone a stored value that breaks a rule and that nobody touched', () => {
    const field = name();

    expect(field.invalid).toBeTrue();
    expect(isMarked(field)).toBeFalse();
  });

  it('marks it once it is typed over with another wrong value, and no longer once it is right', () => {
    const field = name();

    type(field, `${STORED}!`);
    expect(isMarked(field)).toBeTrue();
    type(field, 'Ana');
    expect(isMarked(field)).toBeFalse();
  });

  it('finds a marked field in a form, and is not misled by an untouched wrong one beside a typed right one', () => {
    const form = new FormGroup({
      name: name(),
      city: new FormControl('', { nonNullable: true, validators: Validators.required }),
    });

    type(form.controls.city, '0100000');
    expect(form.invalid && form.dirty).toBeTrue();
    expect(isMarked(form)).toBeFalse();

    type(form.controls.city, '');
    expect(isMarked(form)).toBeTrue();
  });
});

describe('openedWrong', () => {
  const price = (stored: number | null) =>
    new FormControl<number | null>(stored, [Validators.required, Validators.max(10)]);

  it('tells of a stored value that breaks a rule, until the field is typed into', () => {
    const field = price(11);

    expect(openedWrong(field)).toBeTrue();
    expect(isMarked(field)).toBeFalse();
    field.markAsDirty();
    field.setValue(12);
    expect(openedWrong(field)).toBeFalse();
    expect(isMarked(field)).toBeTrue();
  });

  it('says nothing of a right value, nor of an empty field nobody came to', () => {
    expect(openedWrong(price(10))).toBeFalse();
    expect(price(null).invalid).toBeTrue();
    expect(openedWrong(price(null))).toBeFalse();
  });
});

describe('typedTogether', () => {
  let form: FormGroup<{ city: FormControl<string>; street: FormControl<string> }>;

  beforeEach(() => {
    const required = () =>
      new FormControl('', { nonNullable: true, validators: Validators.required });
    form = new FormGroup({ city: required(), street: required() });
    typedTogether([form.controls.city, form.controls.street]);
    form.reset({ city: '0100000', street: '' });
  });

  it('marks what is wrong in any of the fields once one of them is typed into', () => {
    expect(isMarked(form)).toBeFalse();

    type(form.controls.city, '0110000');

    expect(isMarked(form.controls.street)).toBeTrue();
  });

  it('starts over with the form', () => {
    type(form.controls.city, '0110000');

    form.reset({ city: '0100000', street: '' });

    expect(form.dirty).toBeFalse();
    expect(isMarked(form)).toBeFalse();
  });
});
