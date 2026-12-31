import { Injectable } from '@angular/core';
import { firstValueFrom, fromEvent, race, timer } from 'rxjs';
import { environment } from '../../../environments/environment';

const COGNITO_URL = `https://cognito-idp.${environment.aws.region}.amazonaws.com/`;

/** As many tries in one go, and about as fast, as Amplify gives a request of its own. */
const TRIES_IN_A_ROW = 3;
const SHORT_PAUSE_MS = 300;
const LONG_PAUSE_MS = 30_000;
/** A line that takes the request and never answers: the next try may find a better one. */
const ANSWER_TIMEOUT_MS = 30_000;

/**
 * Tells Cognito that a session has ended, after this browser has let go of it. Nobody waits for
 * the answer and nobody hears of a failure, but the browser's files may still hold the removed
 * refresh token, so a request that got no answer is sent again for as long as the tab is open.
 * Meanwhile the token is kept in this page's memory only, never in a storage.
 */
@Injectable({ providedIn: 'root' })
export class TokenRevocation {
  private readonly taken = new Set<string>();

  /** Ends the session `refreshToken` belongs to, and no other. A token already taken is left out. */
  revoke(refreshToken: string): void {
    if (!this.taken.has(refreshToken)) {
      this.taken.add(refreshToken);
      void this.sendUntilAnswered(refreshToken);
    }
  }

  private async sendUntilAnswered(refreshToken: string): Promise<void> {
    // `keepalive` lets the request outlive the tab. A browser that refuses such a request says no
    // more than a dead line does, so every second try goes without.
    for (let tries = 1; !(await isAnswered(refreshToken, tries % 2 === 1)); tries++) {
      const longPause = tries % TRIES_IN_A_ROW === 0;
      await (longPause ? networkBackOrLongPause() : firstValueFrom(timer(SHORT_PAUSE_MS)));
    }
  }
}

function networkBackOrLongPause(): Promise<unknown> {
  return firstValueFrom(race(fromEvent(window, 'online'), timer(LONG_PAUSE_MS)));
}

/** Whether Cognito has had its say: done, or a refusal that another try would only repeat. */
async function isAnswered(refreshToken: string, keepalive: boolean): Promise<boolean> {
  try {
    const response = await fetch(COGNITO_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': 'AWSCognitoIdentityProviderService.RevokeToken',
      },
      body: JSON.stringify({ ClientId: environment.aws.userPoolClientId, Token: refreshToken }),
      keepalive,
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    return (
      response.ok ||
      (response.status < 500 && !(await response.text()).includes('TooManyRequestsException'))
    );
  } catch {
    return false;
  }
}
