import { Route, Routes } from 'react-router';
import { GuestOnly, RequireAuth } from './auth/route-guards.tsx';
import { AppLayout } from './components/AppLayout.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NewSnippetPage } from './pages/NewSnippetPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { SignupPage } from './pages/SignupPage.tsx';
import { SnippetPage } from './pages/SnippetPage.tsx';

/** Route table. Providers (router, query client, auth) are set up by the caller. */
export function App() {
  return (
    <Routes>
      <Route element={<GuestOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="/snippets/new" element={<NewSnippetPage />} />
          <Route path="/snippets/:id" element={<SnippetPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
