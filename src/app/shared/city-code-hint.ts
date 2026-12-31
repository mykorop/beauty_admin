import { inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import type { AbstractControl } from '@angular/forms';
import { catchError, of } from 'rxjs';
import { CitiesClient, type MoldovaCity } from '../core/api/cities.client';
import type { TranslationParams } from '../i18n/i18n.service';
import type { TranslationKey } from '../i18n/translations';
import { cityWithRegion } from './address';
import { cityCode } from './field-rules';
import { refusalIn } from './refused-fields';

type Hint = { key: TranslationKey; params?: TranslationParams };

const UNLISTED: TranslationKey = 'field.error.cityCodeUnlisted';

/**
 * What to say under a CUATM code: the city it means, for the code of a wrong city is as valid as
 * that of the right one and would be saved without a word. Until there is a whole code and a list to
 * look it up in (`cities`, `null` without one), it says only which city is stored.
 */
export function cityCodeHint(
  field: AbstractControl<string>,
  storedCity: string,
  cities: readonly MoldovaCity[] | null,
): Hint {
  const stored: Hint = {
    key: 'salon.edit.cityCodeHint',
    params: { city: storedCity || '—' },
  };
  if (cities === null || cityCode(field) !== null) {
    return stored;
  }
  const code = field.value.trim();
  const city = cities.find((listed) => listed.code === code);
  if (city) {
    return {
      key: 'salon.edit.cityCodeNamed',
      params: { code, city: cityWithRegion(city.name, city.region) },
    };
  }
  // The backend may have said it by now, in the same words, right above the hint.
  return refusalIn(field) === UNLISTED ? stored : { key: UNLISTED };
}

/**
 * `cityCodeHint` of a form, made in its injection context. It has the list read, unless a form of
 * this session already has it, and does not wait for it: until it comes, and after a failed read,
 * the hint is the one without a list. Like `isMarked`, it is asked for in the template, at every
 * render.
 */
export function injectCityCodeHint(
  field: AbstractControl<string>,
  storedCity: () => string,
): () => Hint {
  const cities = toSignal(
    inject(CitiesClient)
      .get()
      .pipe(catchError(() => of(null))),
    { initialValue: null },
  );
  return () => cityCodeHint(field, storedCity(), cities());
}
