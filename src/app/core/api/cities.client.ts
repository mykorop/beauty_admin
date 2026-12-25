import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { type Observable, shareReplay } from 'rxjs';
import { SILENT_ERROR_CODES } from './admin-api.interceptor';
import { adminApiUrl } from './admin-api-url';

/**
 * A city, a town or a village of the backend's list. Many share their name and a few their region
 * too: only the code tells every one of them apart.
 */
export type MoldovaCity = {
  /** CUATM: seven digits. */
  code: string;
  name: string;
  /** The district, as a rule. Chișinău, Bălți and the centre of a district repeat their name here. */
  region: string;
};

/**
 * `GET /admin/locations/moldova/cities`: every city an address may be in. About 240 KB, so it is
 * not among the lists of `DictionariesClient`, which every «Каталог послуг» reads.
 */
@Injectable({ providedIn: 'root' })
export class CitiesClient {
  private readonly http = inject(HttpClient);
  private cached: Observable<MoldovaCity[]> | null = null;

  /**
   * Read once per session; a failed read is not remembered, and nobody is told of it: the list only
   * helps to type a code, which the backend judges by itself.
   */
  get(): Observable<MoldovaCity[]> {
    return (this.cached ??= this.http
      .get<MoldovaCity[]>(adminApiUrl('/admin/locations/moldova/cities'), {
        context: new HttpContext().set(SILENT_ERROR_CODES, 'all'),
      })
      .pipe(shareReplay({ bufferSize: 1, refCount: false })));
  }
}
