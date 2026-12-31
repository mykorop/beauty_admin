import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { SessionExpiry } from '../auth/session-expiry';
import { SessionNotRenewed } from '../auth/session-not-renewed';
import {
  adminApiInterceptor,
  REFUSAL_ABOUT,
  SILENT_ERROR_CODES,
  UNSAID_REFUSAL,
} from './admin-api.interceptor';
import { ApiError } from './api-error';
import { AppointmentsClient } from './appointments.client';
import { StatsClient } from './stats.client';

const ME_URL = `${environment.adminApiUrl}/admin/me`;
const NO_CONNECTION = 'Немає зв’язку із сервером. Перевірте з’єднання.';

/** Lets the interceptor's token promise settle so the request reaches the testing backend. */
const flushPromises = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

describe('adminApiInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: jasmine.SpyObj<AuthService>;
  let sessionExpiry: jasmine.SpyObj<SessionExpiry>;
  let messages: jasmine.SpyObj<MessageService>;
  /** The session every request of a test is made in, until the test ends it. */
  let sessionLasts: boolean;

  beforeEach(() => {
    sessionLasts = true;
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['getIdToken', 'thisSession']);
    auth.getIdToken.and.resolveTo('token-1');
    auth.thisSession.and.returnValue(() => sessionLasts);
    sessionExpiry = jasmine.createSpyObj<SessionExpiry>('SessionExpiry', ['expire', 'refusedLate']);
    sessionExpiry.expire.and.resolveTo();
    sessionExpiry.refusedLate.and.resolveTo();
    messages = jasmine.createSpyObj<MessageService>('MessageService', ['add']);

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([adminApiInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: SessionExpiry, useValue: sessionExpiry },
        { provide: MessageService, useValue: messages },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('sends the ID token and hands the caller the payload inside the envelope', async () => {
    let body: unknown;
    http.get(ME_URL).subscribe((value) => (body = value));
    await flushPromises();

    const request = backend.expectOne(ME_URL);
    expect(request.request.headers.get('Authorization')).toBe('Bearer token-1');
    request.flush({ success: true, data: { adminId: 'a1', email: 'admin@bookme.md' } });

    expect(body).toEqual({ adminId: 'a1', email: 'admin@bookme.md' });
  });

  it('names the panel, its version and its platform on every call', async () => {
    http.get(ME_URL).subscribe();
    await flushPromises();

    const request = backend.expectOne(ME_URL);
    // `admin/<version> (web)` — what the Журнал активності keeps as the entry's app.
    expect(request.request.headers.get('X-BookMe-Client')).toMatch(/^admin\/\d+\.\d+\.\d+\S* \(web\)$/);
    request.flush({ success: true, data: null });
  });

  it('leaves a request to any other origin untouched', () => {
    http.get('https://elsewhere.example/file.json').subscribe();

    const request = backend.expectOne('https://elsewhere.example/file.json');
    expect(request.request.headers.has('Authorization')).toBeFalse();
    expect(request.request.headers.has('X-BookMe-Client')).toBeFalse();
    expect(auth.getIdToken).not.toHaveBeenCalled();
    request.flush({});
  });

  it('turns a refusal into an ApiError and shows its code translated', async () => {
    let error: unknown;
    http.get(ME_URL).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush(
        { success: false, error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } },
        { status: 403, statusText: 'Forbidden' },
      );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('FORBIDDEN');
    expect((error as ApiError).status).toBe(403);
    expect(messages.add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ severity: 'error', detail: 'Недостатньо прав для цієї дії.' }),
    );
  });

  it('shows a code it has no wording for as it is', async () => {
    http.get(ME_URL).subscribe({ error: () => undefined });
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush(
        { success: false, error: { code: 'SALON_HAS_FUTURE_APPOINTMENTS', message: 'nope' } },
        { status: 409, statusText: 'Conflict' },
      );

    expect(messages.add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ detail: 'SALON_HAS_FUTURE_APPOINTMENTS' }),
    );
  });

  for (const status of [500, 502, 503, 504]) {
    it(`words a ${status} API Gateway answers itself as the backend’s own 500`, async () => {
      let error: unknown;
      http.get(ME_URL).subscribe({ error: (value: unknown) => (error = value) });
      await flushPromises();

      backend
        .expectOne(ME_URL)
        .flush({ message: 'Service Unavailable' }, { status, statusText: 'Refused' });

      expect(messages.add).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ detail: 'Помилка на сервері. Спробуйте пізніше.' }),
      );
      // The caller and Sentry still learn which status it was.
      expect((error as ApiError).code).toBe(`HTTP_${status}`);
      expect((error as ApiError).status).toBe(status);
    });
  }

  it('words a 429 API Gateway answers itself as too many requests', async () => {
    http.get(ME_URL).subscribe({ error: () => undefined });
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush({ message: 'Too Many Requests' }, { status: 429, statusText: 'Too Many Requests' });

    expect(messages.add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ detail: 'Забагато запитів. Спробуйте пізніше.' }),
    );
  });

  it('stays quiet about a code the caller said it words itself', async () => {
    let error: unknown;
    const context = new HttpContext().set(SILENT_ERROR_CODES, ['FORBIDDEN']);
    http.get(ME_URL, { context }).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush({ success: false, error: { code: 'FORBIDDEN', message: 'no' } }, { status: 403, statusText: '' });

    expect((error as ApiError).code).toBe('FORBIDDEN');
    expect(messages.add).not.toHaveBeenCalled();
  });

  it('tells a code the caller words itself once the caller is gone, in the words left for it', async () => {
    let gone = false;
    const refuse = async (code: string): Promise<void> => {
      const context = new HttpContext()
        .set(SILENT_ERROR_CODES, ['EDIT_CONFLICT'])
        .set(REFUSAL_ABOUT, () => (gone ? 'Beauty Lab' : null))
        .set(UNSAID_REFUSAL, (refusal) =>
          gone
            ? { title: 'Зміни не збережено.', reason: `${refusal.code} ${refusal.status}` }
            : null,
        );
      http.patch(ME_URL, {}, { context }).subscribe({ error: () => undefined });
      await flushPromises();
      backend
        .expectOne(ME_URL)
        .flush({ success: false, error: { code, message: 'no' } }, { status: 409, statusText: '' });
    };

    await refuse('EDIT_CONFLICT');
    expect(messages.add).not.toHaveBeenCalled();

    gone = true;
    await refuse('EDIT_CONFLICT');
    await refuse('SALON_DELETED');
    expect(messages.add.calls.allArgs().map(([{ summary, detail }]) => [summary, detail])).toEqual([
      ['Зміни не збережено.', 'Beauty Lab\nEDIT_CONFLICT 409'],
      ['Помилка', 'Beauty Lab\nСалон видалено — змінювати його не можна.'],
    ]);
  });

  it('tells nothing of a read nobody waits for, and still tells the same refusal of the next one', async () => {
    const refuse = async (context?: HttpContext): Promise<void> => {
      http.get(ME_URL, { context }).subscribe({ error: () => undefined });
      await flushPromises();
      backend
        .expectOne(ME_URL)
        .flush(
          { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'no' } },
          { status: 500, statusText: '' },
        );
    };

    await refuse(new HttpContext().set(SILENT_ERROR_CODES, 'all'));
    expect(messages.add).not.toHaveBeenCalled();

    await refuse();
    expect(messages.add).toHaveBeenCalledTimes(1);
  });

  it('names whom a refusal is about, once the caller has a name for it', async () => {
    let name: string | null = null;
    const refuse = async (): Promise<void> => {
      const context = new HttpContext().set(REFUSAL_ABOUT, () => name);
      http.post(ME_URL, {}, { context }).subscribe({ error: () => undefined });
      await flushPromises();
      // Taken when the refusal comes: the page may have been left since the request was sent.
      name = name === null ? 'Beauty Lab' : null;
      backend
        .expectOne(ME_URL)
        .flush(
          { success: false, error: { code: 'FORBIDDEN', message: 'no' } },
          { status: 403, statusText: '' },
        );
    };

    await refuse();
    await refuse();

    expect(messages.add.calls.allArgs().map(([{ summary, detail }]) => [summary, detail])).toEqual([
      ['Помилка', 'Beauty Lab\nНедостатньо прав для цієї дії.'],
      ['Помилка', 'Недостатньо прав для цієї дії.'],
    ]);
  });

  it('tells a read that fails after a refusal which spoke of somebody else', async () => {
    const context = new HttpContext().set(REFUSAL_ABOUT, () => 'Beauty Lab');
    http.post(ME_URL, {}, { context }).subscribe({ error: () => undefined });
    http.get(ME_URL).subscribe({ error: () => undefined });
    await flushPromises();
    const [action, read] = backend.match(ME_URL);
    for (const request of [action, read]) {
      request.flush(
        { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'no' } },
        { status: 500, statusText: '' },
      );
    }

    expect(messages.add.calls.allArgs().map(([{ detail }]) => detail)).toEqual([
      'Beauty Lab\nПомилка на сервері. Спробуйте пізніше.',
      'Помилка на сервері. Спробуйте пізніше.',
    ]);
  });

  it('tells a read about somebody by name although the same words were told moments ago', async () => {
    const context = new HttpContext().set(REFUSAL_ABOUT, () => 'Beauty Lab');
    http.get(ME_URL).subscribe({ error: () => undefined });
    http.get(ME_URL, { context }).subscribe({ error: () => undefined });
    await flushPromises();
    for (const request of backend.match(ME_URL)) {
      request.flush(
        { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'no' } },
        { status: 500, statusText: '' },
      );
    }

    expect(messages.add.calls.allArgs().map(([{ detail }]) => detail)).toEqual([
      'Помилка на сервері. Спробуйте пізніше.',
      'Beauty Lab\nПомилка на сервері. Спробуйте пізніше.',
    ]);
  });

  describe('a path no record of ours has', () => {
    const recordUrl = (id: string): string => `${environment.adminApiUrl}/admin/clients/${id}`;

    const ask = async (url: string, silent: string[] = []): Promise<unknown> => {
      const context = new HttpContext().set(SILENT_ERROR_CODES, silent);
      let error: unknown;
      http.get(url, { context }).subscribe({ error: (value: unknown) => (error = value) });
      await flushPromises();
      return error;
    };

    for (const id of [
      '..%2Fsalons%2Fs1',
      '..%2fsalons%2fs1',
      '..%5Csalons%5Cs1',
      'c1%3Frefresh%3Dtrue',
      'c1%23x',
      '%00',
      '..%252Fsalons%252Fs1',
      '%252E%252E',
      '.',
      '..',
      '...',
      '../appointments',
      '',
      '/masters/m1',
    ]) {
      it(`answers «${id}» as not found, without a request or a token`, async () => {
        const error = await ask(recordUrl(id), ['NOT_FOUND']);

        backend.expectNone(() => true);
        expect(auth.getIdToken).not.toHaveBeenCalled();
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).code).toBe('NOT_FOUND');
        expect((error as ApiError).status).toBe(404);
        expect(messages.add).not.toHaveBeenCalled();
      });
    }

    it('words it like the backend’s own NOT_FOUND where the caller does not', async () => {
      await ask(recordUrl('..%2Fsalons%2Fs1/media'));

      expect(messages.add).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ severity: 'error', detail: 'Не знайдено.' }),
      );
    });

    for (const path of [
      '/admin/clients/0b9f3a52-7c1e-4d0a-9a53-2f6f3c1d8e77',
      '/admin/salons/s1/masters/m1/time-off/2026-12-20',
    ]) {
      it(`sends ${path}`, async () => {
        await ask(environment.adminApiUrl + path);

        backend.expectOne(environment.adminApiUrl + path).flush({ success: true, data: null });
        expect(messages.add).not.toHaveBeenCalled();
      });
    }

    it('sends any text beside the path, in `params`', async () => {
      const url = `${environment.adminApiUrl}/admin/reviews`;
      const params = { salonId: '../clients/c1?x#y%2F' };
      http.get(url, { params }).subscribe();
      await flushPromises();

      const request = backend.expectOne((sent) => sent.url === url);
      expect(request.request.params.get('salonId')).toBe(params.salonId);
      request.flush({ success: true, data: null });
    });
  });

  it('reports a transport failure as NETWORK_ERROR', async () => {
    let error: unknown;
    http.get(ME_URL).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    backend.expectOne(ME_URL).error(new ProgressEvent('error'));

    expect((error as ApiError).code).toBe('NETWORK_ERROR');
    expect(messages.add).toHaveBeenCalledTimes(1);
  });

  describe('a write whose answer does not come', () => {
    const MAY_BE_SAVED =
      'Відповідь не надійшла. Можливо, зміну вже збережено: перевірте, перш ніж повторювати.';
    const SERVER_FAILED = 'Помилка на сервері. Спробуйте пізніше.';
    let online: jasmine.Spy;

    beforeEach(() => {
      online = spyOnProperty(navigator, 'onLine').and.returnValue(true);
    });

    /** Sends the request, has `fail` end it, and answers with what the caller gets. */
    const failed = async (
      request: Observable<unknown>,
      fail: (sent: TestRequest) => void,
    ): Promise<ApiError> => {
      let error: unknown;
      request.subscribe({ error: (value: unknown) => (error = value) });
      await flushPromises();
      fail(backend.expectOne(() => true));
      return error as ApiError;
    };
    const loseAnswer = (sent: TestRequest): void => sent.error(new ProgressEvent('error'));
    const told = (): (string | undefined)[] =>
      messages.add.calls.allArgs().map(([message]) => message.detail);

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      it(`says of a ${method} that it may be saved, under the same code`, async () => {
        const error = await failed(http.request(method, ME_URL), loseAnswer);

        expect(told()).toEqual([MAY_BE_SAVED]);
        expect(error).toEqual(
          jasmine.objectContaining({ code: 'NETWORK_ERROR', status: 0, mayBeDone: true }),
        );
      });
    }

    for (const [what, request] of [
      ['a read', () => http.get(ME_URL)],
      ['«Порахувати»', () => TestBed.inject(StatsClient).startDetailed()],
      ['«Зібрати Записи за день»', () => TestBed.inject(AppointmentsClient).startDay('2026-12-25')],
    ] as const) {
      it(`says only that there is no connection of ${what}, which changes nothing`, async () => {
        const error = await failed(request(), loseAnswer);

        expect(told()).toEqual([NO_CONNECTION]);
        expect(error.code).toBe('NETWORK_ERROR');
        expect(error.mayBeDone).toBeFalse();
      });
    }

    it('says only that there is no connection of a write made offline: it has never left', async () => {
      online.and.returnValue(false);

      const error = await failed(http.post(ME_URL, {}), (sent) => {
        // The line may be back by the time the request has failed.
        online.and.returnValue(true);
        loseAnswer(sent);
      });

      expect(told()).toEqual([NO_CONNECTION]);
      expect(error.mayBeDone).toBeFalse();
    });

    it('says that it may be saved when the browser went offline while it was on its way', async () => {
      const error = await failed(http.post(ME_URL, {}), (sent) => {
        online.and.returnValue(false);
        loseAnswer(sent);
      });

      expect(told()).toEqual([MAY_BE_SAVED]);
      expect(error.mayBeDone).toBeTrue();
    });

    it('says it of a write sent again under a renewed token too', async () => {
      const refuse = (sent: TestRequest): void =>
        sent.flush(
          { success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } },
          { status: 401, statusText: '' },
        );
      await failed(http.post(ME_URL, {}), refuse);
      await flushPromises();
      expect(told()).toEqual([]);

      loseAnswer(backend.expectOne(ME_URL));

      expect(told()).toEqual([MAY_BE_SAVED]);
    });

    for (const { status, detail, mayBeDone } of [
      // API Gateway has stopped waiting; the handler may have gone on.
      { status: 503, detail: MAY_BE_SAVED, mayBeDone: true },
      { status: 504, detail: MAY_BE_SAVED, mayBeDone: true },
      { status: 500, detail: SERVER_FAILED, mayBeDone: false },
      { status: 502, detail: SERVER_FAILED, mayBeDone: false },
    ]) {
      it(`words a ${status} API Gateway answers a write with: «${detail}»`, async () => {
        const error = await failed(http.post(ME_URL, {}), (sent) =>
          sent.flush({ message: 'Timeout' }, { status, statusText: 'Refused' }),
        );

        expect(told()).toEqual([detail]);
        expect(error.code).toBe(`HTTP_${status}`);
        expect(error.mayBeDone).toBe(mayBeDone);
      });
    }

    it('takes an answer of admin-api itself for one, whatever its status', async () => {
      const error = await failed(http.post(ME_URL, {}), (sent) =>
        sent.flush(
          { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'no' } },
          { status: 503, statusText: '' },
        ),
      );

      expect(told()).toEqual([SERVER_FAILED]);
      expect(error.mayBeDone).toBeFalse();
    });

    it('still tells that there is no connection when the read after it fails', async () => {
      await failed(http.post(ME_URL, {}), loseAnswer);
      await failed(http.get(ME_URL), loseAnswer);

      expect(told()).toEqual([MAY_BE_SAVED, NO_CONNECTION]);
    });
  });

  describe('refusals that repeat', () => {
    let now: number;

    beforeEach(() => {
      now = 60_000;
      spyOn(performance, 'now').and.callFake(() => now);
    });

    async function refuse(
      method: 'GET' | 'PATCH',
      code: string,
      silent: string[] = [],
    ): Promise<void> {
      const context = new HttpContext().set(SILENT_ERROR_CODES, silent);
      http.request(method, ME_URL, { context }).subscribe({ error: () => undefined });
      await flushPromises();
      backend
        .expectOne(ME_URL)
        .flush({ success: false, error: { code, message: code } }, { status: 409, statusText: '' });
    }

    it('tells two reads that failed for one reason once', async () => {
      await refuse('GET', 'CONFLICT');
      await refuse('GET', 'CONFLICT');

      expect(messages.add).toHaveBeenCalledTimes(1);
    });

    it('tells a read that failed for another reason beside the first', async () => {
      await refuse('GET', 'CONFLICT');
      await refuse('GET', 'FORBIDDEN');

      expect(messages.add).toHaveBeenCalledTimes(2);
    });

    it('tells an action every time, also right after a read with the same code', async () => {
      await refuse('GET', 'CONFLICT');
      await refuse('PATCH', 'CONFLICT');
      expect(messages.add).toHaveBeenCalledTimes(2);

      await refuse('PATCH', 'CONFLICT');
      expect(messages.add).toHaveBeenCalledTimes(3);
    });

    it('leaves out a read whose reason an action was just refused for', async () => {
      await refuse('PATCH', 'CONFLICT');
      await refuse('GET', 'CONFLICT');

      expect(messages.add).toHaveBeenCalledTimes(1);
    });

    it('tells a read again once the 8 s of the last toast are over', async () => {
      await refuse('GET', 'CONFLICT');
      now += 7_999;
      // Left out, so it does not hold the next one back either.
      await refuse('GET', 'CONFLICT');
      expect(messages.add).toHaveBeenCalledTimes(1);

      now += 1;
      await refuse('GET', 'CONFLICT');
      expect(messages.add).toHaveBeenCalledTimes(2);
    });

    it('does not count a refusal the caller worded itself as told', async () => {
      await refuse('GET', 'CONFLICT', ['CONFLICT']);
      await refuse('GET', 'CONFLICT');

      expect(messages.add).toHaveBeenCalledTimes(1);
    });
  });

  it('expires the session instead of sending a request without a token', async () => {
    auth.getIdToken.and.resolveTo(null);
    let error: unknown;
    http.get(ME_URL).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    backend.expectNone(ME_URL);
    expect(sessionExpiry.expire).toHaveBeenCalledTimes(1);
    expect((error as ApiError).code).toBe('UNAUTHORIZED');
    expect(messages.add).not.toHaveBeenCalled();
  });

  /** What Amplify throws when it could not renew the token. */
  const notRenewed = (name: string): SessionNotRenewed =>
    new SessionNotRenewed(Object.assign(new Error(name), { name }));

  for (const { cause, code, detail } of [
    {
      cause: 'NetworkError',
      code: 'NETWORK_ERROR',
      detail: NO_CONNECTION,
    },
    {
      cause: 'TooManyRequestsException',
      code: 'INTERNAL_SERVER_ERROR',
      detail: 'Помилка на сервері. Спробуйте пізніше.',
    },
  ]) {
    it(`tells that the token could not be renewed (${cause}), and leaves the session alone`, async () => {
      auth.getIdToken.and.rejectWith(notRenewed(cause));
      let error: unknown;
      http.post(ME_URL, {}).subscribe({ error: (value: unknown) => (error = value) });
      await flushPromises();

      backend.expectNone(ME_URL);
      expect(auth.getIdToken).toHaveBeenCalledTimes(1);
      expect(sessionExpiry.expire).not.toHaveBeenCalled();
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe(code);
      // For Sentry a request that got no answer, whatever Cognito said.
      expect((error as ApiError).status).toBe(0);
      expect(messages.add).toHaveBeenCalledOnceWith(jasmine.objectContaining({ detail }));
    });
  }

  it('tells it also after a 401, and does not send the request again', async () => {
    auth.getIdToken.and.callFake((options) =>
      options?.forceRefresh
        ? Promise.reject(notRenewed('NetworkError'))
        : Promise.resolve('token-1'),
    );
    let error: unknown;
    http.post(ME_URL, {}).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } },
        { status: 401, statusText: '' },
      );
    await flushPromises();

    backend.expectNone(ME_URL);
    expect(auth.getIdToken).toHaveBeenCalledTimes(2);
    expect(sessionExpiry.expire).not.toHaveBeenCalled();
    expect((error as ApiError).code).toBe('NETWORK_ERROR');
    // admin-api refused the only try that was sent, so nothing may be saved.
    expect(messages.add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ detail: NO_CONNECTION }),
    );
  });

  it('expires the session when Cognito refuses to renew it after a 401', async () => {
    auth.getIdToken.and.callFake((options) =>
      Promise.resolve(options?.forceRefresh ? null : 'token-1'),
    );
    http.get(ME_URL).subscribe({ error: () => undefined });
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } },
        { status: 401, statusText: '' },
      );
    await flushPromises();

    backend.expectNone(ME_URL);
    expect(sessionExpiry.expire).toHaveBeenCalledTimes(1);
    expect(messages.add).not.toHaveBeenCalled();
  });

  for (const { method, undone } of [
    { method: 'GET', undone: false },
    { method: 'POST', undone: true },
    { method: 'PUT', undone: true },
    { method: 'PATCH', undone: true },
    { method: 'DELETE', undone: true },
  ]) {
    it(`tells the end of the session whether an action was left undone: ${method}`, async () => {
      const refuse = async () => {
        backend
          .expectOne(ME_URL)
          .flush(
            { success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } },
            { status: 401, statusText: '' },
          );
        await flushPromises();
      };
      const send = async () => {
        http.request(method, ME_URL).subscribe({ error: () => undefined });
        await flushPromises();
      };

      // Never sent: there is no token for it.
      auth.getIdToken.and.resolveTo(null);
      await send();
      // Refused by admin-api, and Cognito renews no token to send it again with.
      auth.getIdToken.and.callFake((options) =>
        Promise.resolve(options?.forceRefresh ? null : 'token-1'),
      );
      await send();
      await refuse();
      // Refused by admin-api twice.
      auth.getIdToken.and.resolveTo('token-1');
      await send();
      await refuse();
      await refuse();

      expect(sessionExpiry.expire.calls.allArgs()).toEqual([
        [{ undone }],
        [{ undone }],
        [{ undone }],
      ]);
    });
  }

  describe('once the session a request was made in has ended', () => {
    const unauthorized = { success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } };
    let error: unknown;

    const post = async (): Promise<void> => {
      http.post(ME_URL, {}).subscribe({ error: (value: unknown) => (error = value) });
      await flushPromises();
    };

    beforeEach(() => (error = undefined));

    afterEach(() => {
      // Whatever the caller would ask next for another refusal, it asks nothing for this one.
      expect((error as ApiError).code).toBe('UNAUTHORIZED');
      expect(sessionExpiry.expire).not.toHaveBeenCalled();
      expect(messages.add).not.toHaveBeenCalled();
    });

    for (const [token, whose] of [
      ['token-2', 'a token, whoever is signed in by then'],
      [null, 'none'],
    ] as const) {
      it(`does not send one that waited for ${whose}`, async () => {
        let renewed!: (token: string | null) => void;
        auth.getIdToken.and.returnValue(new Promise((resolve) => (renewed = resolve)));
        await post();

        sessionLasts = false;
        renewed(token);
        await flushPromises();

        backend.expectNone(ME_URL);
        expect(sessionExpiry.refusedLate.calls.allArgs()).toEqual([[{ undone: true }]]);
      });
    }

    it('says nothing of a token that could not be renewed', async () => {
      let fail!: (reason: unknown) => void;
      auth.getIdToken.and.returnValue(new Promise((_, reject) => (fail = reject)));
      await post();

      sessionLasts = false;
      fail(new SessionNotRenewed(new Error('NetworkError')));
      await flushPromises();

      backend.expectNone(ME_URL);
      expect(sessionExpiry.refusedLate).not.toHaveBeenCalled();
    });

    it('asks for no other token after a 401', async () => {
      await post();

      sessionLasts = false;
      backend.expectOne(ME_URL).flush(unauthorized, { status: 401, statusText: '' });
      await flushPromises();

      backend.expectNone(ME_URL);
      expect(auth.getIdToken).toHaveBeenCalledTimes(1);
      expect(sessionExpiry.refusedLate.calls.allArgs()).toEqual([[{ undone: true }]]);
    });

    it('does not send again one that waited for its second token', async () => {
      await post();
      let renewed!: (token: string) => void;
      auth.getIdToken.and.returnValue(new Promise((resolve) => (renewed = resolve)));
      backend.expectOne(ME_URL).flush(unauthorized, { status: 401, statusText: '' });
      await flushPromises();

      sessionLasts = false;
      renewed('token-2');
      await flushPromises();

      backend.expectNone(ME_URL);
      expect(sessionExpiry.refusedLate.calls.allArgs()).toEqual([[{ undone: true }]]);
    });

    it('tells no refusal', async () => {
      await post();

      sessionLasts = false;
      backend
        .expectOne(ME_URL)
        .flush(
          { success: false, error: { code: 'FORBIDDEN', message: 'no' } },
          { status: 403, statusText: '' },
        );

      expect(sessionExpiry.refusedLate).not.toHaveBeenCalled();
    });
  });

  it('passes on any other failure to get a token as the bug it is', async () => {
    const bug = new TypeError('undefined is not a function');
    auth.getIdToken.and.rejectWith(bug);
    let error: unknown;
    http.get(ME_URL).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    expect(error).toBe(bug);
    expect(sessionExpiry.expire).not.toHaveBeenCalled();
    expect(messages.add).not.toHaveBeenCalled();
  });

  it('answers a 401 with one forced refresh and a retry', async () => {
    auth.getIdToken.and.callFake((options) => Promise.resolve(options?.forceRefresh ? 'token-2' : 'token-1'));
    let body: unknown;
    http.get(ME_URL).subscribe((value) => (body = value));
    await flushPromises();

    backend
      .expectOne(ME_URL)
      .flush({ success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } }, { status: 401, statusText: '' });
    await flushPromises();

    const retry = backend.expectOne(ME_URL);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer token-2');
    expect(retry.request.headers.has('X-BookMe-Client')).toBeTrue();
    retry.flush({ success: true, data: { ok: true } });

    expect(body).toEqual({ ok: true });
    expect(sessionExpiry.expire).not.toHaveBeenCalled();
    expect(messages.add).not.toHaveBeenCalled();
  });

  it('expires the session when the retried request is refused with 401 again', async () => {
    const unauthorized = { success: false, error: { code: 'UNAUTHORIZED', message: 'expired' } };
    let error: unknown;
    http.get(ME_URL).subscribe({ error: (value: unknown) => (error = value) });
    await flushPromises();

    backend.expectOne(ME_URL).flush(unauthorized, { status: 401, statusText: '' });
    await flushPromises();
    backend.expectOne(ME_URL).flush(unauthorized, { status: 401, statusText: '' });
    await flushPromises();

    expect(sessionExpiry.expire).toHaveBeenCalledTimes(1);
    expect((error as ApiError).code).toBe('UNAUTHORIZED');
    expect(messages.add).not.toHaveBeenCalled();
  });
});
