import { useMutation } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/auth-context.ts';
import { toFormErrors } from '../auth/form-errors.ts';
import { hasErrors, validateLogin, type Errors, type LoginValues } from '../auth/validation.ts';
import { TextField } from '../components/TextField.tsx';

export function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const [values, setValues] = useState<LoginValues>({ email: '', password: '' });
  const [errors, setErrors] = useState<Errors<LoginValues>>({});
  const [formError, setFormError] = useState<string>();
  // On success the session updates and GuestOnly redirects to where the user was going.
  const mutation = useMutation({ mutationFn: login });

  const update = (field: keyof LoginValues) => (event: ChangeEvent<HTMLInputElement>) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const clientErrors = validateLogin(values);
    setErrors(clientErrors);
    if (hasErrors(clientErrors)) return;

    try {
      await mutation.mutateAsync({ email: values.email.trim(), password: values.password });
    } catch (err) {
      const result = toFormErrors(err, ['email', 'password'] as const);
      setErrors(result.fieldErrors);
      setFormError(result.formError);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit} noValidate aria-labelledby="login-title">
        <h1 id="login-title">Log in</h1>
        {formError && (
          <p role="alert" className="form-error">
            {formError}
          </p>
        )}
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
          autoComplete="current-password"
          value={values.password}
          onChange={update('password')}
          error={errors.password}
        />
        <button type="submit" className="button" disabled={mutation.isPending}>
          {mutation.isPending ? 'Logging in…' : 'Log in'}
        </button>
        <p className="auth-switch">
          No account?{' '}
          <Link to="/signup" state={location.state}>
            Sign up
          </Link>
        </p>
      </form>
    </main>
  );
}
