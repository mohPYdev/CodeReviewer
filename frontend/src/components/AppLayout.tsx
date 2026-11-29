import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { useAuth } from '../auth/auth-context.ts';

export function AppLayout() {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <>
      <header className="app-header">
        <Link to="/" className="brand">
          Code Snippet Reviewer
        </Link>
        <div className="app-header-user">
          <span>{user?.displayName}</span>
          <button type="button" className="button button-secondary" onClick={handleLogout} disabled={loggingOut}>
            {loggingOut ? 'Logging out…' : 'Log out'}
          </button>
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </>
  );
}
