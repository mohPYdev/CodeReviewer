import { describe, expect, it } from 'vitest';
import { hasErrors, validateLogin, validateSignup } from './validation.ts';

const validSignup = {
  displayName: 'Alice',
  email: 'alice@example.com',
  password: 'password-123',
  confirmPassword: 'password-123',
};

describe('validateLogin', () => {
  it('accepts valid input', () => {
    expect(hasErrors(validateLogin({ email: ' alice@example.com ', password: 'x' }))).toBe(false);
  });

  it('requires a valid email and a password', () => {
    expect(validateLogin({ email: '', password: '' })).toEqual({
      email: 'Email is required',
      password: 'Password is required',
    });
    expect(validateLogin({ email: 'nope', password: 'x' }).email).toBe('Enter a valid email address');
  });
});

describe('validateSignup', () => {
  it('accepts valid input', () => {
    expect(hasErrors(validateSignup(validSignup))).toBe(false);
  });

  it('enforces the same rules as the server', () => {
    expect(validateSignup({ ...validSignup, displayName: '   ' }).displayName).toBe('Name is required');
    expect(validateSignup({ ...validSignup, displayName: 'x'.repeat(51) }).displayName).toMatch(/at most 50/);
    expect(validateSignup({ ...validSignup, password: 'short', confirmPassword: 'short' }).password).toMatch(
      /at least 8/,
    );
    expect(
      validateSignup({ ...validSignup, password: 'x'.repeat(129), confirmPassword: 'x'.repeat(129) }).password,
    ).toMatch(/at most 128/);
  });

  it('requires matching passwords', () => {
    expect(validateSignup({ ...validSignup, confirmPassword: 'different-1' }).confirmPassword).toBe(
      'Passwords do not match',
    );
  });
});
