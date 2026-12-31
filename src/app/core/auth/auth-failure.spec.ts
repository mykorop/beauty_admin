import { toAuthFailure } from './auth-failure';

/** As Amplify throws it: the name is Cognito's `__type`, the message is Cognito's own. */
function cognitoError(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

describe('toAuthFailure', () => {
  it('tells the temporary lock-out from a wrong password, though Cognito names both the same', () => {
    const lockedOut = cognitoError('NotAuthorizedException', 'Password attempts exceeded');
    const wrongPassword = cognitoError('NotAuthorizedException', 'Incorrect username or password.');

    expect(toAuthFailure(lockedOut, 'password').reason).toBe('tooManyAttempts');
    expect(toAuthFailure(wrongPassword, 'password').reason).toBe('credentials');
  });

  it('tells the lock-out from an expired challenge on the code step', () => {
    const lockedOut = cognitoError('NotAuthorizedException', 'Password attempts exceeded');
    const expired = cognitoError(
      'NotAuthorizedException',
      'Invalid session for the user, session is expired.',
    );

    expect(toAuthFailure(lockedOut, 'totp').reason).toBe('tooManyAttempts');
    expect(toAuthFailure(expired, 'totp').reason).toBe('totpExpired');
  });

  it('tells a used code from an expired one by Cognito’s words, on the code step only', () => {
    const used = cognitoError(
      'ExpiredCodeException',
      'Your software token has already been used once.',
    );
    const expired = cognitoError('ExpiredCodeException', 'Invalid code provided, code is expired.');

    expect(toAuthFailure(used, 'totp').reason).toBe('totpUsed');
    expect(toAuthFailure(expired, 'totp').reason).toBe('totpExpired');
    expect(toAuthFailure(used, 'password').reason).toBe('totpExpired');
  });

  it('names a lost connection on either step', () => {
    // Amplify's own error: Cognito has not answered.
    const offline = Object.assign(new Error('A network error has occurred.'), {
      name: 'NetworkError',
    });

    expect(toAuthFailure(offline, 'password').reason).toBe('offline');
    expect(toAuthFailure(offline, 'totp').reason).toBe('offline');
  });
});
