import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { SnippetDetail } from '../api/snippets.ts';
import { renderApp } from '../test/render.tsx';
import { TEST_USER, apiError, server, signIn } from '../test/server.ts';

const CREATED: SnippetDetail = {
  id: 42,
  title: 'Divide',
  language: 'python',
  lineCount: 2,
  reviewStatus: 'queued',
  state: 'open',
  openFindingCount: 0,
  createdAt: '2026-11-29T10:00:00.000Z',
  owner: { id: TEST_USER.id, displayName: TEST_USER.displayName },
  code: 'def div(a, b):\n    return a / b',
  latestReview: null,
};

async function fillForm(user: ReturnType<typeof renderApp>['user']) {
  await user.type(await screen.findByLabelText('Title'), 'Divide');
  await waitFor(() => expect(screen.getByLabelText('Language')).toBeEnabled());
  await user.selectOptions(screen.getByLabelText('Language'), 'python');
  await user.type(screen.getByLabelText('Code'), CREATED.code);
}

describe('new snippet', () => {
  it('submits the snippet and opens it', async () => {
    signIn();
    let body: unknown;
    server.use(
      http.post('/api/snippets', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ snippet: CREATED }, { status: 201 });
      }),
      http.get('/api/snippets/42', () => HttpResponse.json({ snippet: CREATED })),
    );
    const { user } = renderApp('/snippets/new');

    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Submit for review' }));

    expect(await screen.findByRole('heading', { name: 'Divide' })).toBeInTheDocument();
    expect(screen.getByText('Not yet reviewed')).toBeInTheDocument();
    expect(body).toEqual({ title: 'Divide', language: 'python', code: CREATED.code });
  });

  it('validates before submitting', async () => {
    signIn();
    const { user } = renderApp('/snippets/new');
    await user.click(await screen.findByRole('button', { name: 'Submit for review' }));

    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('Title is required');
    expect(screen.getByLabelText('Language')).toHaveAccessibleDescription('Choose a language');
    expect(screen.getByLabelText('Code')).toHaveAccessibleDescription(/Code is required/);
  });

  it('shows the line count as a hint', async () => {
    signIn();
    const { user } = renderApp('/snippets/new');
    await user.type(await screen.findByLabelText('Code'), 'a{Enter}b{Enter}c');
    expect(screen.getByLabelText('Code')).toHaveAccessibleDescription(/3 \/ 1,000 lines/);
  });

  it('shows server validation errors on the right field', async () => {
    signIn();
    server.use(
      http.post('/api/snippets', () =>
        apiError(400, 'BAD_REQUEST', 'Validation failed', { code: ['Code must not exceed 1000 lines'] }),
      ),
    );
    const { user } = renderApp('/snippets/new');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Submit for review' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Code')).toHaveAccessibleDescription(/Code must not exceed 1000 lines/),
    );
  });

  it('keeps the form and shows an error when the server fails', async () => {
    signIn();
    server.use(http.post('/api/snippets', () => apiError(500, 'INTERNAL_ERROR', 'Internal server error')));
    const { user } = renderApp('/snippets/new');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Submit for review' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The server had a problem');
    expect(screen.getByLabelText('Title')).toHaveValue('Divide');
  });

  it('is reachable from the dashboard', async () => {
    signIn();
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'New snippet' }));
    expect(screen.getByRole('heading', { name: 'New snippet' })).toBeInTheDocument();
  });
});
