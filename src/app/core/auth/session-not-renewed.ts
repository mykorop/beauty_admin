/**
 * The errors with which Amplify says that Cognito has refused the session for good: those it
 * clears the tokens on (`isAuthenticationError` of its `TokenOrchestrator`), and the one for a
 * session kept without a refresh token, which can never be renewed. On any other error it keeps the
 * tokens.
 */
const REFUSALS: readonly string[] = [
  'NotAuthorizedException',
  'TokenRevokedException',
  'UserNotFoundException',
  'PasswordResetRequiredException',
  'UserNotConfirmedException',
  'RefreshTokenReuseException',
  'TokenRefreshException',
];

/**
 * Whether `error` of a renewal means that the session is over. By its name, as Amplify decides, and
 * not by what is left in the browser: Amplify does not wait for its own clearing.
 */
export function endsSession(error: unknown): boolean {
  return error instanceof Error && REFUSALS.some((name) => error.name.startsWith(name));
}

/**
 * Cognito could not be asked for a new token: no connection, a failure of its own, too many
 * requests. The session is still there, so nobody is signed out and the next request asks again.
 */
export class SessionNotRenewed extends Error {
  /** No answer came at all. Otherwise something did answer, with neither a token nor a refusal. */
  readonly offline: boolean;

  constructor(cause: unknown) {
    const name = cause instanceof Error ? cause.name : typeof cause;
    super(`Session not renewed: ${name}`, { cause });
    this.name = 'SessionNotRenewed';
    this.offline = name === 'NetworkError';
  }
}
