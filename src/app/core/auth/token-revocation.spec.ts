import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { TokenRevocation } from './token-revocation';

/** Lets what needs no timer go on, the reading of an answer too; the clock stands still meanwhile. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        port1.close();
        resolve();
      };
      port2.postMessage(null);
    });
  }
}

const offline = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));
const answer = (status: number, body: object = {}): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('TokenRevocation', () => {
  let revocation: TokenRevocation;
  let request: jasmine.Spy<typeof fetch>;

  beforeEach(() => {
    jasmine.clock().install();
    request = spyOn(window, 'fetch').and.callFake(offline);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    revocation = TestBed.inject(TokenRevocation);
  });

  // A token still waiting for its answer gets it here: no try is left for the real network.
  afterEach(async () => {
    request.and.callFake(() => answer(200));
    window.dispatchEvent(new Event('online'));
    await pass(1_000);
    jasmine.clock().uninstall();
  });

  /** Lets `ms` go by in steps, so that a try and the pause after it can follow each other. */
  async function pass(ms: number): Promise<void> {
    await settle();
    for (let gone = 0; gone < ms; gone += 100) {
      jasmine.clock().tick(100);
      await settle();
    }
  }

  it('asks Cognito once to revoke the token, with nothing more than Amplify sends', async () => {
    request.and.callFake(() => answer(200));

    revocation.revoke('refresh-1');
    await pass(120_000);

    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.calls.mostRecent().args;
    expect(url).toBe('https://cognito-idp.eu-central-1.amazonaws.com/');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'content-type': 'application/x-amz-json-1.1',
      'x-amz-target': 'AWSCognitoIdentityProviderService.RevokeToken',
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      ClientId: environment.aws.userPoolClientId,
      Token: 'refresh-1',
    });
  });

  it('tries three times in a second, then again as soon as the network is back', async () => {
    revocation.revoke('refresh-1');
    await pass(1_000);
    expect(request).toHaveBeenCalledTimes(3);
    await pass(10_000);
    expect(request).toHaveBeenCalledTimes(3);

    request.and.callFake(() => answer(200));
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(request).toHaveBeenCalledTimes(4);

    window.dispatchEvent(new Event('online'));
    await pass(120_000);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('tries again every 30 seconds when nothing says that the network is back', async () => {
    revocation.revoke('refresh-1');
    await pass(29_000);
    expect(request).toHaveBeenCalledTimes(3);

    await pass(3_000);
    expect(request).toHaveBeenCalledTimes(6);

    request.and.callFake(() => answer(200));
    await pass(30_000);
    expect(request).toHaveBeenCalledTimes(7);
  });

  it('lets the request outlive the tab, and does without that if the browser refuses it', async () => {
    revocation.revoke('refresh-1');
    await pass(1_000);

    expect(request.calls.allArgs().map(([, init]) => init?.keepalive)).toEqual([true, false, true]);
  });

  for (const { title, refuse } of [
    {
      title: 'a failure of its own',
      refuse: () => answer(500, { __type: 'InternalErrorException' }),
    },
    {
      title: 'too many requests',
      refuse: () => answer(400, { __type: 'TooManyRequestsException', message: 'Rate exceeded' }),
    },
  ]) {
    it(`asks again after Cognito answers with ${title}`, async () => {
      request.and.callFake(refuse);
      revocation.revoke('refresh-1');
      await pass(1_000);
      expect(request).toHaveBeenCalledTimes(3);

      request.and.callFake(() => answer(200));
      await pass(120_000);
      expect(request).toHaveBeenCalledTimes(4);
    });
  }

  it('takes any other refusal for an answer', async () => {
    request.and.callFake(() => answer(400, { __type: 'UnsupportedTokenTypeException' }));

    revocation.revoke('refresh-1');
    await pass(120_000);

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('gives up a request nobody answers after 30 seconds, and sends another', async () => {
    const limit = new AbortController();
    const timeout = spyOn(AbortSignal, 'timeout').and.returnValue(limit.signal);
    request.and.callFake(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
        ),
    );

    revocation.revoke('refresh-1');
    await pass(29_000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledOnceWith(30_000);

    request.and.callFake(() => answer(200));
    limit.abort();
    await pass(1_000);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
