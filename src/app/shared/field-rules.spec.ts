import { FormControl, type ValidatorFn } from '@angular/forms';
import { SERVICE_PRICE } from './field-limits';
import {
  brandColor,
  cityCode,
  numberWithin,
  optionalText,
  phoneNumber,
  postalCode,
  requiredText,
} from './field-rules';

const takes = (rule: ValidatorFn, value: string): boolean => new FormControl(value, rule).valid;

describe('the rules of a typed field', () => {
  it('counts nothing but spaces as an empty required text', () => {
    expect(takes(requiredText(60), '')).toBeFalse();
    expect(takes(requiredText(60), ' \u00a0\t ')).toBeFalse();
    expect(takes(requiredText(60), ' Ana ')).toBeTrue();
  });

  it('measures a text as it is sent, without its outer spaces', () => {
    const longest = 'a'.repeat(60);

    for (const rule of [requiredText(60), optionalText(60)]) {
      expect(takes(rule, `  ${longest}  `)).toBeTrue();
      expect(takes(rule, `${longest}a`)).toBeFalse();
    }
  });

  it('lets an optional text be empty', () => {
    expect(takes(optionalText(500), '')).toBeTrue();
    expect(takes(optionalText(500), '   ')).toBeTrue();
  });

  it('takes the price of a service from 0 to 10 000 000', () => {
    const takesPrice = (value: number | null) =>
      new FormControl(value, numberWithin(SERVICE_PRICE)).valid;

    for (const price of [0, 10_000_000]) {
      expect(takesPrice(price)).withContext(`${price}`).toBeTrue();
    }
    for (const price of [null, -1, 10_000_001, Number.MAX_SAFE_INTEGER]) {
      expect(takesPrice(price)).withContext(`${price}`).toBeFalse();
    }
  });

  const coded: [string, ValidatorFn, string[], string[]][] = [
    ['a city code', cityCode, ['0100000', ' 0100000 '], ['', '123', '01000000', '01OOOOO']],
    ['a postal code', postalCode, ['MD-2012', 'MD-2012\n'], ['', '2012', 'md-2012', 'MD-20123']],
    [
      'a phone',
      phoneNumber,
      [
        '+373 60 024 062',
        '(373) 60-024-062',
        ' +37360024062 ',
        '60024062',
        '37360024062',
        '+380 50 123 45 67',
        // Landlines and Transnistria: no code by SMS reaches them, but people call them.
        '+373 22 123 456',
        '+373 77 712 345',
        '380441234567',
      ],
      [
        '',
        'abc',
        '+37',
        '+373 60 024 06',
        '+373 60 024 0622',
        '6002406',
        '+60024062',
        '+380 50 123 45 6',
        '501234567',
        '+40 712 345 678',
        // The backend takes no number that opens with a zero.
        '060024062',
        '0037360024062',
      ],
    ],
    ['a colour', brandColor, ['#aa3366', ' #AA3366 ', '', '  '], ['red', '#a36', '#aa33667']],
  ];
  for (const [what, rule, right, wrong] of coded) {
    it(`takes ${what} with the spaces it was pasted with, and nothing else`, () => {
      for (const value of right) {
        expect(takes(rule, value)).withContext(`«${value}»`).toBeTrue();
      }
      for (const value of wrong) {
        expect(takes(rule, value)).withContext(`«${value}»`).toBeFalse();
      }
    });
  }
});
