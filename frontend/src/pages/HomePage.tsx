import { useAuth } from '../auth/auth-context.ts';

/** Placeholder until the dashboard is built. */
export function HomePage() {
  const { user } = useAuth();
  return (
    <section>
      <h1>Welcome, {user?.displayName}</h1>
      <p>Your snippets dashboard will appear here.</p>
    </section>
  );
}
