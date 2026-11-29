import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse, delay } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render.tsx';
import { TEST_USER, apiError, server, signIn } from '../test/server.ts';

/** Simulates a backend where login/signup succeed and then /me reports the user. */
function acceptCredentials() {
  const handler = async ({ request }: { request: Request }) => {
    const body = (await request.json()) as Record<string, string>;
    signIn({ ...TEST_USER, email: body.email, displayName: body.displayName ?? TEST_USER.displayName });
    return HttpResponse.json({ user: { ...TEST_USER, displayName: body.displayName ?? TEST_USER.displayName } });
  };
  server.use(http.post('/api/auth/login', handler), http.post('/api/auth/register', handler));
}

/** The signed-in app shell: dashboard heading plus the user's name in the header. */
async function expectSignedIn(displayName = 'Alice') {
  expect(await screen.findByRole('heading', { name: 'Snippets' })).toBeInTheDocument();
  expect(screen.getByRole('banner')).toHaveTextContent(displayName);
}

describe('routing', () => {
  it('sends signed-out users to the login page', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });

  it('sends signed-in users away from the login page', async () => {
    signIn();
    renderApp('/login');
    await expectSignedIn();
  });

  it('shows a retry screen when the server is unreachable', async () => {
    server.use(http.get('/api/auth/me', () => HttpResponse.error()));
    const { user } = renderApp('/');
    expect(await screen.findByRole('heading', { name: "Can't reach the server" })).toBeInTheDocument();

    signIn();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await expectSignedIn();
  });
});

describe('login', () => {
  it('logs in and shows the app with the user name', async () => {
    acceptCredentials();
    const { user } = renderApp('/login');

    await user.type(await screen.findByLabelText('Email'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'password-123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    await expectSignedIn();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
  });

  it('returns to the originally requested page after logging in', async () => {
    acceptCredentials();
    const { user } = renderApp('/snippets/new');
    await user.type(await screen.findByLabelText('Email'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'password-123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('heading', { name: 'New snippet' })).toBeInTheDocument();
  });

  it('shows the server message for wrong credentials', async () => {
    server.use(
      http.post('/api/auth/login', () => apiError(401, 'UNAUTHORIZED', 'Invalid email or password')),
    );
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });

  it('validates on the client without calling the server', async () => {
    // No login handler: an unexpected request would fail the test.
    const { user } = renderApp('/login');
    await user.click(await screen.findByRole('button', { name: 'Log in' }));

    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Email is required');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Password is required');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });

  it('disables the button while the request is in flight', async () => {
    server.use(
      http.post('/api/auth/login', async () => {
        await delay(50);
        return apiError(401, 'UNAUTHORIZED', 'Invalid email or password');
      }),
    );
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(screen.getByRole('button', { name: 'Logging in…' })).toBeDisabled();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('shows a friendly message when the server is down', async () => {
    server.use(http.post('/api/auth/login', () => HttpResponse.error()));
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
  });
});

describe('signup', () => {
  async function fillSignup(user: ReturnType<typeof renderApp>['user'], overrides: Record<string, string> = {}) {
    const values = {
      Name: 'Bob',
      Email: 'bob@example.com',
      Password: 'password-123',
      'Confirm password': 'password-123',
      ...overrides,
    };
    for (const [label, value] of Object.entries(values)) {
      if (value) await user.type(await screen.findByLabelText(label), value);
    }
    await user.click(screen.getByRole('button', { name: 'Sign up' }));
  }

  it('creates an account and signs the user in', async () => {
    acceptCredentials();
    const { user } = renderApp('/signup');
    await fillSignup(user);
    await expectSignedIn('Bob');
  });

  it('checks passwords match before calling the server', async () => {
    const { user } = renderApp('/signup');
    await fillSignup(user, { 'Confirm password': 'different-1' });
    expect(screen.getByLabelText('Confirm password')).toHaveAccessibleDescription('Passwords do not match');
  });

  it('shows a duplicate email on the email field', async () => {
    server.use(
      http.post('/api/auth/register', () =>
        apiError(409, 'CONFLICT', 'An account with this email already exists'),
      ),
    );
    const { user } = renderApp('/signup');
    await fillSignup(user);
    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
        'An account with this email already exists',
      ),
    );
  });

  it('maps server validation details to fields', async () => {
    server.use(
      http.post('/api/auth/register', () =>
        apiError(400, 'BAD_REQUEST', 'Validation failed', { password: ['Too weak'] }),
      ),
    );
    const { user } = renderApp('/signup');
    await fillSignup(user);
    await waitFor(() => expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Too weak'));
  });

  it('links between login and signup', async () => {
    const { user } = renderApp('/login');
    await user.click(await screen.findByRole('link', { name: 'Sign up' }));
    expect(screen.getByRole('heading', { name: 'Create an account' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Log in' }));
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });
});

describe('logout', () => {
  it('ends the session and returns to the login page', async () => {
    signIn();
    let loggedOut = false;
    server.use(
      http.post('/api/auth/logout', () => {
        loggedOut = true;
        server.use(http.get('/api/auth/me', () => apiError(401, 'UNAUTHORIZED', 'Authentication required')));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(loggedOut).toBe(true);
  });
});
