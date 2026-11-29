import { useMutation } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { ApiError } from '../api/client.ts';
import { useAuth } from '../auth/auth-context.ts';
import { toFormErrors } from '../auth/form-errors.ts';
import {
  PASSWORD_MIN_LENGTH,
  hasErrors,
  validateSignup,
  type Errors,
  type SignupValues,
} from '../auth/validation.ts';
import { TextField } from '../components/TextField.tsx';

const EMPTY: SignupValues = { displayName: '', email: '', password: '', confirmPassword: '' };

export function SignupPage() {
  const { signup } = useAuth();
  const location = useLocation();
  const [values, setValues] = useState<SignupValues>(EMPTY);
  const [errors, setErrors] = useState<Errors<SignupValues>>({});
  const [formError, setFormError] = useState<string>();
  const mutation = useMutation({ mutationFn: signup });

  const update = (field: keyof SignupValues) => (event: ChangeEvent<HTMLInputElement>) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const clientErrors = validateSignup(values);
    setErrors(clientErrors);
    if (hasErrors(clientErrors)) return;

    try {
      await mutation.mutateAsync({
        displayName: values.displayName.trim(),
        email: values.email.trim(),
        password: values.password,
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT') {
        setErrors({ email: 'An account with this email already exists' });
        return;
      }
      const result = toFormErrors(err, ['displayName', 'email', 'password'] as const);
      setErrors(result.fieldErrors);
      setFormError(result.formError);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit} noValidate aria-labelledby="signup-title">
        <h1 id="signup-title">Create an account</h1>
        {formError && (
          <p role="alert" className="form-error">
            {formError}
          </p>
        )}
        <TextField
          label="Name"
          autoComplete="name"
          value={values.displayName}
          onChange={update('displayName')}
          error={errors.displayName}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={update('email')}
          error={errors.email}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
          value={values.password}
          onChange={update('password')}
          error={errors.password}
        />
        <TextField
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={update('confirmPassword')}
          error={errors.confirmPassword}
        />
        <button type="submit" className="button" disabled={mutation.isPending}>
          {mutation.isPending ? 'Creating account…' : 'Sign up'}
        </button>
        <p className="auth-switch">
          Already have an account?{' '}
          <Link to="/login" state={location.state}>
            Log in
          </Link>
        </p>
      </form>
    </main>
  );
}
