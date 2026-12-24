import { randomUUID } from 'node:crypto';
import type { BrowserContext, Route } from '@playwright/test';
import { environment } from '../../src/environments/environment.e2e';
import type { MockResponse } from './api-mock';

const COGNITO_ORIGIN = `https://cognito-idp.${environment.aws.region}.amazonaws.com`;

/** The only TOTP code the mocked pool accepts. */
export const VALID_TOTP = '123456';

/** How many times Amplify sends a request that gets no answer before it gives up. */
const AMPLIFY_TRIES = 3;

export type CognitoAccount = {
  email: string;
  /** Value of the `custom:role` claim in the issued ID token. */
  role: string;
  /** `false` answers the password with tokens straight away, as a pool user without TOTP would get. */
  totp?: boolean;
  /**
   * Refuses any password, as a wrong one or because of the temporary lock-out, or takes it and
   * refuses any TOTP code, as after the three minutes a challenge stays open.
   */
  refuses?: 'wrongPassword' | 'lockedOut' | 'lateCode';
  /**
   * Goes wrong once, and the next password or code is answered as usual: the first code was used
   * before, or the first password or code is sent without a connection.
   */
  failsOnce?: 'usedCode' | 'offlineCode' | 'offlinePassword';
};

function base64Url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Amplify reads claims out of a token but never verifies its signature — that is the backend's job. */
function jwt(claims: Record<string, unknown>): string {
  const now = Math.floor(Date.now() / 1000);
  return `${base64Url({ alg: 'RS256', kid: 'e2e' })}.${base64Url({ iat: now, exp: now + 3600, ...claims })}.signature`;
}

/** What a sign-in ends with: a session of its own each time, named by `origin_jti` as Cognito does. */
function authenticationResult(account: CognitoAccount): object {
  const sub = 'e2e-user-sub';
  const session = randomUUID();
  return {
    AuthenticationResult: {
      AccessToken: jwt({
        sub,
        username: sub,
        token_use: 'access',
        scope: 'aws.cognito.signin.user.admin',
        origin_jti: session,
      }),
      IdToken: jwt({
        sub,
        'cognito:username': sub,
        token_use: 'id',
        email: account.email,
        'custom:role': account.role,
      }),
      RefreshToken: `e2e-refresh-token-${session}`,
      ExpiresIn: 3600,
      TokenType: 'Bearer',
    },
    ChallengeParameters: {},
  };
}

/** The Cognito operation a request asks for, e.g. `RevokeToken`. */
function operationOf(route: Route): string | undefined {
  return (route.request().headers()['x-amz-target'] ?? '').split('.').pop();
}

async function fulfillJson(route: Route, status: number, body: object): Promise<void> {
  await route.fulfill({ status, contentType: 'application/x-amz-json-1.1', body: JSON.stringify(body) });
}

/**
 * Stands in for the Cognito user pool, so that the app's real Amplify code runs the whole sign-in:
 * SRP password step → `SOFTWARE_TOKEN_MFA` challenge → tokens. The SRP numbers are arbitrary — the
 * client proves the password to the server, never the other way round, and this server accepts any
 * unless the account `refuses` it or `failsOnce`.
 */
export async function installCognitoMock(context: BrowserContext, account: CognitoAccount): Promise<void> {
  const { failsOnce } = account;
  let failuresLeft = failsOnce === 'usedCode' ? 1 : AMPLIFY_TRIES;

  await context.route(`${COGNITO_ORIGIN}/**`, async (route: Route): Promise<void> => {
    const request = route.request();
    const target = operationOf(route);
    const body = (request.postDataJSON() ?? {}) as { ChallengeName?: string; ChallengeResponses?: Record<string, string> };

    const failsHere =
      failsOnce === 'offlinePassword'
        ? target === 'InitiateAuth'
        : failsOnce !== undefined && body.ChallengeName === 'SOFTWARE_TOKEN_MFA';
    if (failsHere && failuresLeft > 0) {
      failuresLeft -= 1;
      if (failsOnce === 'usedCode') {
        await fulfillJson(route, 400, {
          __type: 'ExpiredCodeException',
          message: 'Your software token has already been used once.',
        });
      } else {
        await route.abort('internetdisconnected');
      }
      return;
    }

    if (target === 'InitiateAuth' && account.refuses === 'lockedOut') {
      await fulfillJson(route, 400, {
        __type: 'NotAuthorizedException',
        message: 'Password attempts exceeded',
      });
      return;
    }

    if (target === 'InitiateAuth') {
      await fulfillJson(route, 200, {
        ChallengeName: 'PASSWORD_VERIFIER',
        ChallengeParameters: {
          SALT: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
          SECRET_BLOCK: Buffer.from('e2e-secret-block').toString('base64'),
          SRP_B: 'b7'.repeat(384),
          USERNAME: 'e2e-user-sub',
          USER_ID_FOR_SRP: 'e2e-user-sub',
        },
      });
      return;
    }

    if (
      target === 'RespondToAuthChallenge' &&
      body.ChallengeName === 'PASSWORD_VERIFIER' &&
      account.refuses === 'wrongPassword'
    ) {
      await fulfillJson(route, 400, {
        __type: 'NotAuthorizedException',
        message: 'Incorrect username or password.',
      });
      return;
    }

    if (target === 'RespondToAuthChallenge' && body.ChallengeName === 'PASSWORD_VERIFIER') {
      await fulfillJson(
        route,
        200,
        account.totp === false
          ? authenticationResult(account)
          : { ChallengeName: 'SOFTWARE_TOKEN_MFA', Session: 'e2e-session', ChallengeParameters: {} },
      );
      return;
    }

    if (
      target === 'RespondToAuthChallenge' &&
      body.ChallengeName === 'SOFTWARE_TOKEN_MFA' &&
      account.refuses === 'lateCode'
    ) {
      await fulfillJson(route, 400, {
        __type: 'NotAuthorizedException',
        message: 'Invalid session for the user, session is expired.',
      });
      return;
    }

    if (target === 'RespondToAuthChallenge' && body.ChallengeName === 'SOFTWARE_TOKEN_MFA') {
      if (body.ChallengeResponses?.['SOFTWARE_TOKEN_MFA_CODE'] === VALID_TOTP) {
        await fulfillJson(route, 200, authenticationResult(account));
      } else {
        await fulfillJson(route, 400, {
          __type: 'CodeMismatchException',
          message: 'Invalid code received for user',
        });
      }
      return;
    }

    // RevokeToken on sign-out: nothing to answer with.
    await fulfillJson(route, 200, {});
  });
}

/**
 * Answers RevokeToken as the spec says instead, on top of `installCognitoMock`: `'offline'` is a
 * request that never reaches Cognito. Returns the refresh tokens the panel asked to revoke, in order.
 */
export async function answerRevokeToken(
  context: BrowserContext,
  respond: () => MockResponse | 'offline' | Promise<MockResponse | 'offline'>,
): Promise<string[]> {
  const tokens: string[] = [];
  await context.route(`${COGNITO_ORIGIN}/**`, async (route: Route): Promise<void> => {
    if (operationOf(route) !== 'RevokeToken') {
      await route.fallback();
      return;
    }

    tokens.push((route.request().postDataJSON() as { Token: string }).Token);
    const answer = await respond();
    if (answer === 'offline') {
      await route.abort('internetdisconnected');
      return;
    }
    try {
      await fulfillJson(route, answer.status ?? 200, answer.body as object);
    } finally {
      answer.delivered?.();
    }
  });
  return tokens;
}
