import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Comment, Finding } from '../api/reviews.ts';
import type { ReviewSummary, SnippetDetail } from '../api/snippets.ts';
import { renderApp } from '../test/render.tsx';
import { TEST_USER, apiError, server, signIn } from '../test/server.ts';

const OTHER_USER = { ...TEST_USER, id: 2, email: 'bob@example.com', displayName: 'Bob' };
const CODE = 'def div(a, b):\n    return a / b\n\nprint(div(1, 0))';

function review(overrides: Partial<ReviewSummary> = {}): ReviewSummary {
  return {
    id: 10,
    snippetId: 5,
    requestedBy: TEST_USER.id,
    status: 'completed',
    model: 'claude-opus-5-5',
    error: null,
    createdAt: '2026-11-29T10:00:00.000Z',
    startedAt: '2026-11-29T10:00:01.000Z',
    completedAt: '2026-11-29T10:00:09.000Z',
    ...overrides,
  };
}

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 100,
    reviewId: 10,
    lineStart: 2,
    lineEnd: 2,
    severity: 'critical',
    category: 'bug',
    description: 'Division by zero when b is 0.',
    suggestedFix: 'if b == 0: raise ValueError("b must not be 0")',
    resolution: 'open',
    resolvedBy: null,
    resolvedAt: null,
    createdAt: '2026-11-29T10:00:09.000Z',
    commentCount: 0,
    ...overrides,
  };
}

/** A small in-memory backend for one snippet, its latest review, and comment threads. */
function serveSnippet(options: {
  owner?: typeof TEST_USER;
  latestReview?: ReviewSummary | null;
  findings?: Finding[];
  comments?: Comment[];
} = {}) {
  const state = {
    review: options.latestReview === undefined ? review() : options.latestReview,
    findings: options.findings ?? [finding(), finding({ id: 101, lineStart: 3, lineEnd: 4, severity: 'info', category: 'style', description: 'Missing blank-line convention.', suggestedFix: null })],
    comments: options.comments ?? ([] as Comment[]),
    reviewRequests: 0,
  };
  const owner = options.owner ?? TEST_USER;
  const snippet = (): SnippetDetail => ({
    id: 5,
    title: 'Divide',
    language: 'python',
    lineCount: 4,
    reviewStatus: state.review?.status === 'completed' ? 'reviewed' : state.review?.status === 'failed' ? 'failed' : state.review ? (state.review.status as 'queued') : 'queued',
    createdAt: '2026-11-29T10:00:00.000Z',
    owner: { id: owner.id, displayName: owner.displayName },
    code: CODE,
    latestReview: state.review,
  });
  const withCounts = () =>
    state.findings.map((f) => ({ ...f, commentCount: state.comments.filter((c) => c.findingId === f.id).length }));

  server.use(
    http.get('/api/snippets/5', () => HttpResponse.json({ snippet: snippet() })),
    http.get('/api/reviews/:id', ({ params }) =>
      Number(params.id) === state.review?.id
        ? HttpResponse.json({ review: state.review, findings: withCounts() })
        : apiError(404, 'NOT_FOUND', 'Review not found'),
    ),
    http.post('/api/snippets/5/reviews', () => {
      state.reviewRequests += 1;
      state.review = review({ id: 11, status: 'queued', completedAt: null, startedAt: null, model: null });
      return HttpResponse.json({ review: state.review }, { status: 202 });
    }),
    http.patch('/api/findings/:id', async ({ params, request }) => {
      const { resolution } = (await request.json()) as { resolution: Finding['resolution'] };
      state.findings = state.findings.map((f) =>
        f.id === Number(params.id) ? { ...f, resolution, resolvedBy: resolution === 'open' ? null : TEST_USER.id } : f,
      );
      return HttpResponse.json({ finding: withCounts().find((f) => f.id === Number(params.id)) });
    }),
    http.get('/api/findings/:id/comments', ({ params }) =>
      HttpResponse.json({ comments: state.comments.filter((c) => c.findingId === Number(params.id)) }),
    ),
    http.post('/api/findings/:id/comments', async ({ params, request }) => {
      const { body } = (await request.json()) as { body: string };
      const comment: Comment = {
        id: state.comments.length + 1,
        findingId: Number(params.id),
        body,
        author: { id: TEST_USER.id, displayName: TEST_USER.displayName },
        createdAt: '2026-11-29T11:00:00.000Z',
        editedAt: null,
      };
      state.comments.push(comment);
      return HttpResponse.json({ comment }, { status: 201 });
    }),
    http.patch('/api/comments/:id', async ({ params, request }) => {
      const { body } = (await request.json()) as { body: string };
      state.comments = state.comments.map((c) =>
        c.id === Number(params.id) ? { ...c, body, editedAt: '2026-11-29T12:00:00.000Z' } : c,
      );
      return HttpResponse.json({ comment: state.comments.find((c) => c.id === Number(params.id)) });
    }),
    http.delete('/api/comments/:id', ({ params }) => {
      state.comments = state.comments.filter((c) => c.id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return state;
}

const findingCard = (name: RegExp) => screen.findByRole('article', { name });

describe('snippet view: code and findings', () => {
  it('shows syntax-highlighted code with line numbers', async () => {
    signIn();
    serveSnippet();
    const { container } = renderApp('/snippets/5');

    expect(await screen.findByRole('heading', { name: 'Divide' })).toBeInTheDocument();
    const code = screen.getByLabelText('Code');
    expect(code).toHaveTextContent('def div(a, b):');
    expect(container.querySelectorAll('.code-line')).toHaveLength(4);
    expect(container.querySelector('#L2')).toHaveTextContent('return a / b');
    expect(code.querySelector('.token.keyword')).toHaveTextContent('def');
  });

  it('lists findings with severity, category, lines, description, and fix', async () => {
    signIn();
    serveSnippet();
    renderApp('/snippets/5');

    const critical = await findingCard(/Critical Bug finding, Line 2/);
    expect(within(critical).getByText('Division by zero when b is 0.')).toBeInTheDocument();
    expect(within(critical).getByText(/raise ValueError/)).toBeInTheDocument();
    expect(await findingCard(/Info Style finding, Lines 3–4/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Review complete: 2 findings (1 critical, 1 info).');
  });

  it('marks finding lines in the gutter and links them to the finding', async () => {
    signIn();
    serveSnippet();
    const { user, container } = renderApp('/snippets/5');

    const marker = await screen.findByRole('button', { name: '1 finding on line 2' });
    expect(container.querySelector('#L3')).toHaveClass('has-finding');
    expect(container.querySelector('#L1')).not.toHaveClass('has-finding');

    await user.click(marker);
    expect(await findingCard(/Line 2/)).toHaveAttribute('aria-current', 'true');
    expect(container.querySelector('#L2')).toHaveClass('is-selected');

    await user.click(within(await findingCard(/Lines 3–4/)).getByRole('button', { name: 'Lines 3–4' }));
    expect(container.querySelector('#L3')).toHaveClass('is-selected');
    expect(container.querySelector('#L4')).toHaveClass('is-selected');
    expect(container.querySelector('#L2')).not.toHaveClass('is-selected');
  });

  it('shows comment counts on line markers', async () => {
    signIn();
    serveSnippet({
      comments: [
        { id: 1, findingId: 100, body: 'hm', author: { id: 2, displayName: 'Bob' }, createdAt: '2026-11-29T11:00:00.000Z', editedAt: null },
      ],
    });
    renderApp('/snippets/5');
    expect(await screen.findByRole('button', { name: '1 finding on line 2, 1 comment' })).toBeInTheDocument();
  });

  it('shows a not-found page for unknown snippets', async () => {
    signIn();
    server.use(http.get('/api/snippets/999', () => apiError(404, 'NOT_FOUND', 'Snippet not found')));
    renderApp('/snippets/999');
    expect(await screen.findByRole('heading', { name: 'Snippet not found' })).toBeInTheDocument();
  });
});

describe('snippet view: review progress', () => {
  it('explains a queued review and updates when it completes', async () => {
    signIn();
    const state = serveSnippet({ latestReview: review({ status: 'queued', completedAt: null }) });
    renderApp('/snippets/5');

    expect(await screen.findByRole('status')).toHaveTextContent('Queued for review');
    expect(screen.queryByRole('list', { name: 'Findings' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run review' })).toBeDisabled();

    state.review = review(); // the worker finishes; the next poll (every 2s) picks it up
    expect(
      await screen.findByRole('article', { name: /Line 2/ }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Review complete');
  }, 10_000);

  it('shows that Claude is working while in progress', async () => {
    signIn();
    serveSnippet({ latestReview: review({ status: 'in_progress', completedAt: null }) });
    renderApp('/snippets/5');
    expect(await screen.findByRole('status')).toHaveTextContent('Claude is reviewing this snippet');
  });

  it('surfaces failures clearly and lets the owner retry', async () => {
    signIn();
    const state = serveSnippet({
      latestReview: review({ status: 'failed', error: 'The AI service is busy. Please retry shortly.' }),
    });
    const { user } = renderApp('/snippets/5');

    expect(await screen.findByRole('alert')).toHaveTextContent('Review failed. The AI service is busy.');
    await user.click(screen.getByRole('button', { name: 'Retry review' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Queued for review');
    expect(state.reviewRequests).toBe(1);
  });

  it('lets the owner re-run a completed review', async () => {
    signIn();
    const state = serveSnippet();
    const { user } = renderApp('/snippets/5');
    await user.click(await screen.findByRole('button', { name: 'Re-run review' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Queued for review');
    expect(state.reviewRequests).toBe(1);
  });
});

describe('snippet view: owner actions', () => {
  it('lets the owner accept, dismiss, and reopen findings', async () => {
    signIn();
    const state = serveSnippet();
    const { user } = renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);

    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    expect(await within(card).findByText('Accepted')).toBeInTheDocument();
    expect(state.findings[0].resolution).toBe('accepted');

    await user.click(within(card).getByRole('button', { name: 'Reopen' }));
    await user.click(await within(card).findByRole('button', { name: 'Dismiss' }));
    expect(await within(card).findByText('Dismissed')).toBeInTheDocument();
    expect(state.findings[0].resolution).toBe('dismissed');
  });

  it('shows an error if resolving fails', async () => {
    signIn();
    serveSnippet();
    server.use(http.patch('/api/findings/:id', () => apiError(500, 'INTERNAL_ERROR', 'Internal server error')));
    const { user } = renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);
    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent('Could not update the finding');
  });

  it('hides owner-only actions from other users', async () => {
    signIn();
    serveSnippet({ owner: OTHER_USER });
    renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);
    expect(within(card).queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-run review' })).not.toBeInTheDocument();
    // Anyone can still join the discussion.
    expect(within(card).getByRole('button', { name: /Discussion/ })).toBeInTheDocument();
  });
});

describe('snippet view: discussion', () => {
  it('opens a finding thread and posts a comment', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);

    const toggle = within(card).getByRole('button', { name: 'Discussion (0 comments)' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await within(card).findByText('No comments yet. Start the discussion.')).toBeInTheDocument();

    await user.type(within(card).getByLabelText('Add a comment'), 'Should we raise or return None?');
    await user.click(within(card).getByRole('button', { name: 'Post comment' }));

    const comments = await within(card).findByRole('list', { name: 'Comments' });
    expect(within(comments).getByText('Should we raise or return None?')).toBeInTheDocument();
    expect(within(comments).getByText('Alice')).toBeInTheDocument();
    expect(await within(card).findByRole('button', { name: 'Discussion (1 comment)' })).toBeInTheDocument();
    expect(within(card).getByLabelText('Add a comment')).toHaveValue('');
  });

  it('renders markup in comments as plain text', async () => {
    signIn();
    serveSnippet({
      comments: [
        { id: 1, findingId: 100, body: '<img src=x onerror=alert(1)>', author: { id: 2, displayName: 'Bob' }, createdAt: '2026-11-29T11:00:00.000Z', editedAt: null },
      ],
    });
    const { user, container } = renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);
    await user.click(within(card).getByRole('button', { name: /Discussion/ }));

    expect(await within(card).findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('validates empty comments', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);
    await user.click(within(card).getByRole('button', { name: /Discussion/ }));
    await user.click(await within(card).findByRole('button', { name: 'Post comment' }));
    expect(within(card).getByLabelText('Add a comment')).toHaveAccessibleDescription('Write a comment first');
  });

  it('lets authors edit and delete only their own comments', async () => {
    signIn();
    serveSnippet({
      comments: [
        { id: 1, findingId: 100, body: 'My comment', author: { id: TEST_USER.id, displayName: 'Alice' }, createdAt: '2026-11-29T11:00:00.000Z', editedAt: null },
        { id: 2, findingId: 100, body: "Bob's comment", author: { id: 2, displayName: 'Bob' }, createdAt: '2026-11-29T11:05:00.000Z', editedAt: null },
      ],
    });
    const { user } = renderApp('/snippets/5');
    const card = await findingCard(/Line 2/);
    await user.click(within(card).getByRole('button', { name: /Discussion/ }));

    const items = within(await within(card).findByRole('list', { name: 'Comments' })).getAllByRole('listitem');
    expect(within(items[1]).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    await user.click(within(items[0]).getByRole('button', { name: 'Edit' }));
    const editor = within(items[0]).getByLabelText('Edit comment');
    await user.clear(editor);
    await user.type(editor, 'My edited comment');
    await user.click(within(items[0]).getByRole('button', { name: 'Save' }));
    expect(await within(card).findByText('My edited comment')).toBeInTheDocument();
    expect(within(card).getByText('(edited)')).toBeInTheDocument();

    await user.click(within(card).getAllByRole('button', { name: 'Delete' })[0]);
    await waitFor(() => expect(within(card).queryByText('My edited comment')).not.toBeInTheDocument());
    expect(within(card).getByText("Bob's comment")).toBeInTheDocument();
  });
});
