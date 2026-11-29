import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, type Location } from 'react-router';
import { FullPageMessage } from '../components/FullPageMessage.tsx';
import { useAuth } from './auth-context.ts';

export type RedirectState = { from?: Location };

function SessionGate({ children }: { children: ReactNode }) {
  const { status, retry } = useAuth();
  if (status === 'loading') return <FullPageMessage title="Loading…" busy />;
  if (status === 'error') {
    return (
      <FullPageMessage
        title="Can't reach the server"
        message="Check your connection and try again."
        action={{ label: 'Retry', onClick: retry }}
      />
    );
  }
  return children;
}

/** Only for signed-in users; others go to /login and come back afterwards. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  return (
    <SessionGate>
      {status === 'anonymous' ? (
        <Navigate to="/login" replace state={{ from: location } satisfies RedirectState} />
      ) : (
        <Outlet />
      )}
    </SessionGate>
  );
}

/** Login/signup pages: signed-in users are sent on to where they were going. */
export function GuestOnly() {
  const { status } = useAuth();
  const location = useLocation();
  const from = (location.state as RedirectState | null)?.from;
  const target = from ? `${from.pathname}${from.search}` : '/';
  return (
    <SessionGate>
      {status === 'authenticated' ? <Navigate to={target} replace /> : <Outlet />}
    </SessionGate>
  );
}
