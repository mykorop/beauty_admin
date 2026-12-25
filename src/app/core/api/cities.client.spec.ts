import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SILENT_ERROR_CODES } from './admin-api.interceptor';
import { adminApiUrl } from './admin-api-url';
import { CitiesClient, type MoldovaCity } from './cities.client';

const URL = adminApiUrl('/admin/locations/moldova/cities');
const CITIES: MoldovaCity[] = [{ code: '4519001', name: 'Nicolaevca', region: 'Florești' }];

describe('CitiesClient', () => {
  let client: CitiesClient;
  let backend: HttpTestingController;
  let read: (MoldovaCity[] | 'failed')[];

  const ask = () =>
    client.get().subscribe({
      next: (cities) => read.push(cities),
      error: () => read.push('failed'),
    });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(CitiesClient);
    backend = TestBed.inject(HttpTestingController);
    read = [];
  });
  afterEach(() => backend.verify());

  it('reads the list once per session, also for a form closed before the answer', () => {
    ask().unsubscribe();
    ask();
    backend.expectOne(URL).flush(CITIES);
    ask();

    expect(read).toEqual([CITIES, CITIES]);
  });

  it('reads it again after a failure, and has nobody told of one', () => {
    ask();
    const refused = backend.expectOne(URL);
    expect(refused.request.context.get(SILENT_ERROR_CODES)).toBe('all');
    refused.flush(null, { status: 500, statusText: '' });

    ask();
    backend.expectOne(URL).flush(CITIES);

    expect(read).toEqual(['failed', CITIES]);
  });
});
