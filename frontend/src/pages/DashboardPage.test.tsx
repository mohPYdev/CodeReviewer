import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { SnippetSummary } from '../api/snippets.ts';
import { renderApp } from '../test/render.tsx';
import { apiError, server, signIn } from '../test/server.ts';

function snippet(overrides: Partial<SnippetSummary> = {}): SnippetSummary {
  return {
    id: 1,
    title: 'Sum numbers',
    language: 'python',
    lineCount: 3,
    reviewStatus: 'reviewed',
    state: 'open',
    openFindingCount: 2,
    createdAt: '2026-11-29T10:00:00.000Z',
    owner: { id: 1, displayName: 'Alice' },
    ...overrides,
  };
}

/** Serves a fixed list and records the query string of each request. */
function serveSnippets(snippets: SnippetSummary[], total = snippets.length) {
  const requests: URLSearchParams[] = [];
  server.use(
    http.get('/api/snippets', ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      return HttpResponse.json({
        snippets,
        total,
        limit: Number(params.get('limit')),
        offset: Number(params.get('offset')),
      });
    }),
  );
  return requests;
}

describe('dashboard', () => {
  it('lists snippets with language, status, owner, and a link to each', async () => {
    signIn();
    serveSnippets([
      snippet(),
      snippet({ id: 2, title: 'Parse JSON', language: 'typescript', reviewStatus: 'queued', owner: { id: 2, displayName: 'Bob' } }),
    ]);
    renderApp('/');

    const rows = await screen.findAllByRole('row');
    const first = within(rows[1]);
    expect(first.getByRole('link', { name: 'Sum numbers' })).toHaveAttribute('href', '/snippets/1');
    expect(first.getByText('Python')).toBeInTheDocument();
    expect(first.getByText('Reviewed')).toBeInTheDocument();
    expect(first.getByText('Alice')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Not yet reviewed')).toBeInTheDocument();
    expect(within(rows[2]).getByText('TypeScript')).toBeInTheDocument();
  });

  it('shows an empty state with a call to action', async () => {
    signIn();
    renderApp('/');
    expect(await screen.findByText('No snippets yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Submit your first snippet for review' })).toHaveAttribute(
      'href',
      '/snippets/new',
    );
  });

  it('filters by language, status, and ownership via the API', async () => {
    signIn();
    const requests = serveSnippets([snippet()]);
    const { user } = renderApp('/');
    await screen.findByRole('link', { name: 'Sum numbers' });

    await user.selectOptions(screen.getByLabelText('Language'), 'python');
    await user.selectOptions(screen.getByLabelText('Status'), 'in_progress');
    await user.click(screen.getByLabelText('Only my snippets'));

    await waitFor(() => {
      const last = requests.at(-1)!;
      expect(last.get('language')).toBe('python');
      expect(last.get('status')).toBe('in_progress');
      expect(last.get('mine')).toBe('true');
      expect(last.get('offset')).toBe('0');
    });
  });

  it('shows each snippet’s open/closed state and open finding count', async () => {
    signIn();
    serveSnippets([snippet(), snippet({ id: 2, title: 'Done', state: 'closed', openFindingCount: 0 })]);
    renderApp('/');

    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]).getByText('Open')).toBeInTheDocument();
    expect(within(rows[1]).getByText('2 open findings')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Closed')).toBeInTheDocument();
    expect(within(rows[2]).queryByText(/open finding/)).not.toBeInTheDocument();
  });

  it('filters open and closed snippets', async () => {
    signIn();
    const requests = serveSnippets([snippet()]);
    const { user } = renderApp('/');
    await screen.findByRole('link', { name: 'Sum numbers' });
    const tabs = screen.getByRole('group', { name: 'Open or closed' });
    expect(within(tabs).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(tabs).getByRole('button', { name: 'Closed' }));
    await waitFor(() => expect(requests.at(-1)!.get('state')).toBe('closed'));
    expect(within(tabs).getByRole('button', { name: 'Closed' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(tabs).getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(requests.at(-1)!.get('state')).toBe('open'));

    await user.click(within(tabs).getByRole('button', { name: 'All' }));
    await waitFor(() => expect(requests.at(-1)!.get('state')).toBeNull());
  });

  it('restores filters from the URL', async () => {
    signIn();
    const requests = serveSnippets([snippet()]);
    renderApp('/?language=typescript&status=failed&state=closed&mine=1&page=2');

    await screen.findByRole('link', { name: 'Sum numbers' });
    expect(screen.getByLabelText('Language')).toHaveValue('typescript');
    expect(screen.getByLabelText('Status')).toHaveValue('failed');
    expect(screen.getByLabelText('Only my snippets')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Closed' })).toHaveAttribute('aria-pressed', 'true');
    expect(requests[0].get('state')).toBe('closed');
    expect(requests[0].get('offset')).toBe('20');
  });

  it('distinguishes "no matches" from "no snippets" and can clear filters', async () => {
    signIn();
    const requests = serveSnippets([]);
    const { user } = renderApp('/?status=failed');
    expect(await screen.findByText('No snippets match these filters.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(requests.at(-1)!.get('status')).toBeNull());
    expect(screen.getByLabelText('Status')).toHaveValue('');
  });

  it('paginates', async () => {
    signIn();
    const page = Array.from({ length: 20 }, (_, i) => snippet({ id: i + 1, title: `Snippet ${i + 1}` }));
    const requests = serveSnippets(page, 45);
    const { user } = renderApp('/');

    expect(await screen.findByText('Showing 1–20 of 45')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(requests.at(-1)!.get('offset')).toBe('20'));
    expect(await screen.findByText('Showing 21–40 of 45')).toBeInTheDocument();
  });

  it('shows an error with retry when loading fails', async () => {
    signIn();
    server.use(http.get('/api/snippets', () => apiError(500, 'INTERNAL_ERROR', 'Internal server error')));
    const { user } = renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load snippets');
    serveSnippets([snippet()]);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'Sum numbers' })).toBeInTheDocument();
  });

  it('sends the user to login when the session has expired', async () => {
    signIn();
    server.use(http.get('/api/snippets', () => apiError(401, 'UNAUTHORIZED', 'Authentication required')));
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });
});
