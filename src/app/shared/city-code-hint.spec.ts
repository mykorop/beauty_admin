import { FormControl, FormGroup } from '@angular/forms';
import { ApiError } from '../core/api/api-error';
import type { MoldovaCity } from '../core/api/cities.client';
import { cityCodeHint } from './city-code-hint';
import { cityCode } from './field-rules';
import { markRefused } from './refused-fields';

const CITIES: MoldovaCity[] = [
  { code: '0300000', name: 'Bălți', region: 'Bălți' },
  { code: '4519001', name: 'Nicolaevca', region: 'Florești' },
];

const STORED = { key: 'salon.edit.cityCodeHint', params: { city: 'Bălți' } } as const;
const UNLISTED = { key: 'field.error.cityCodeUnlisted' } as const;

describe('cityCodeHint', () => {
  const typed = (code: string) =>
    new FormControl(code, { nonNullable: true, validators: cityCode });

  it('names the city of the code in the field, whatever city is stored', () => {
    expect(cityCodeHint(typed('4519001'), 'Bălți', CITIES)).toEqual({
      key: 'salon.edit.cityCodeNamed',
      params: { code: '4519001', city: 'Nicolaevca, Florești' },
    });
  });

  it('leaves out a region that repeats the name, and the spaces a code was pasted with', () => {
    expect(cityCodeHint(typed(' 0300000 '), 'Bălți', CITIES)).toEqual({
      key: 'salon.edit.cityCodeNamed',
      params: { code: '0300000', city: 'Bălți' },
    });
  });

  it('says so of a whole code that the list does not hold', () => {
    expect(cityCodeHint(typed('9999999'), 'Bălți', CITIES)).toEqual(UNLISTED);
  });

  it('names only the stored city under a code that is not whole yet', () => {
    for (const code of ['', '451900', '45190011', 'abc']) {
      expect(cityCodeHint(typed(code), 'Bălți', CITIES))
        .withContext(code)
        .toEqual(STORED);
    }
  });

  it('claims nothing about the code without the list', () => {
    for (const code of ['4519001', '9999999', '']) {
      expect(cityCodeHint(typed(code), 'Bălți', null))
        .withContext(code)
        .toEqual(STORED);
    }
  });

  it('has a dash for a city that was never stored', () => {
    expect(cityCodeHint(typed(''), '', CITIES).params).toEqual({ city: '—' });
  });

  it('does not repeat what the backend’s refusal already says under the field', () => {
    const form = new FormGroup({ addressCityCode: typed('9999999') });
    markRefused(
      form,
      new ApiError('VALIDATION_ERROR', 'Validation failed', 422, {
        body: { addressCityCode: ['must identify a supported Moldova city'] },
      }),
    );

    expect(cityCodeHint(form.controls.addressCityCode, 'Bălți', CITIES)).toEqual(STORED);
  });
});
