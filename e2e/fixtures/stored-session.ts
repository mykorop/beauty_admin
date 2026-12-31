import { expect, type Page } from '@playwright/test';
import { answerRenewal } from './cognito-mock';

/** Where Amplify keeps everything it stores of a session. */
const PREFIX = 'CognitoIdentityServiceProvider.';

/** What the browser keeps of a session, by the names Amplify gives it. */
export async function storedSession(page: Page): Promise<Record<string, string>> {
  const entries = await page.evaluate(() => [
    ...Object.entries(localStorage),
    ...Object.entries(sessionStorage),
  ]);
  return Object.fromEntries(entries.filter(([key]) => key.startsWith(PREFIX)));
}

/** Empties the browser of the session, as a sign-out in another tab does. */
export async function forgetTokens(page: Page): Promise<void> {
  await page.evaluate((prefix) => {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .forEach((key) => localStorage.removeItem(key));
  }, PREFIX);
}

/** Lets the token run out for every tab, as an hour would: the next request has to renew it. */
export async function expireToken(page: Page): Promise<void> {
  await page.evaluate((prefix) => {
    const key = Object.keys(localStorage).find(
      (name) => name.startsWith(prefix) && name.endsWith('.clockDrift'),
    );
    if (!key) throw new Error('no session is kept in this browser');
    localStorage.setItem(key, String(2 * 60 * 60 * 1000));
  }, PREFIX);
}

/** Lets the token run out, and holds the answer to its renewal until it is let go. */
export async function holdRenewal(
  page: Page,
): Promise<{ asked: () => Promise<void>; letGo: () => void }> {
  let letGo!: () => void;
  const released = new Promise<void>((resolve) => (letGo = resolve));
  const asked = await answerRenewal(page.context(), () => released.then(() => 'usual' as const));
  await expireToken(page);
  return { asked: () => expect.poll(() => asked.length).toBe(1), letGo };
}

/** Makes the kept session one of an account with another role, which the panel never lets stand. */
export async function changeStoredRole(page: Page, role: string): Promise<void> {
  await page.evaluate(
    ([prefix, value]) => {
      const key = Object.keys(localStorage).find(
        (name) => name.startsWith(prefix) && name.endsWith('.idToken'),
      );
      if (!key) throw new Error('no session is kept in this browser');
      const [header, payload, signature] = localStorage.getItem(key)!.split('.');
      const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as object;
      const changed = btoa(JSON.stringify({ ...claims, 'custom:role': value })).replace(/=+$/, '');
      localStorage.setItem(key, [header, changed, signature].join('.'));
    },
    [PREFIX, role],
  );
}
