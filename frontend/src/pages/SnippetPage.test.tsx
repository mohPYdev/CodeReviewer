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

const STYLE_FINDING = finding({
  id: 101,
  lineStart: 3,
  lineEnd: 4,
  severity: 'info',
  category: 'style',
  description: 'Missing blank-line convention.',
  suggestedFix: null,
});

function comment(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 1,
    findingId: 100,
    body: 'A reply',
    author: { id: 2, displayName: 'Bob' },
    createdAt: '2026-11-29T11:00:00.000Z',
    editedAt: null,
    ...overrides,
  };
}

/** A small in-memory backend for one snippet, its latest review, and comment threads. */
function serveSnippet(
  options: {
    owner?: typeof TEST_USER;
    latestReview?: ReviewSummary | null;
    findings?: Finding[];
    comments?: Comment[];
  } = {},
) {
  const state = {
    review: options.latestReview === undefined ? review() : options.latestReview,
    findings: options.findings ?? [finding(), STYLE_FINDING],
    comments: options.comments ?? ([] as Comment[]),
    reviewRequests: 0,
    commentRequests: 0,
  };
  const owner = options.owner ?? TEST_USER;
  const snippetStatus = (): SnippetDetail['reviewStatus'] => {
    const status = state.review?.status;
    if (status === 'completed') return 'reviewed';
    if (status === 'failed' || status === 'queued' || status === 'in_progress') return status;
    return 'queued';
  };
  const snippet = (): SnippetDetail => ({
    id: 5,
    title: 'Divide',
    language: 'python',
    lineCount: 4,
    reviewStatus: snippetStatus(),
    createdAt: '2026-11-29T10:00:00.000Z',
    owner: { id: owner.id, displayName: owner.displayName },
    code: CODE,
    latestReview: state.review,
  });
  const withCounts = () =>
    state.findings.map((f) => ({
      ...f,
      commentCount: state.comments.filter((c) => c.findingId === f.id).length,
    }));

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
        f.id === Number(params.id)
          ? { ...f, resolution, resolvedBy: resolution === 'open' ? null : TEST_USER.id }
          : f,
      );
      return HttpResponse.json({ finding: withCounts().find((f) => f.id === Number(params.id)) });
    }),
    http.get('/api/findings/:id/comments', ({ params }) => {
      state.commentRequests += 1;
      return HttpResponse.json({
        comments: state.comments.filter((c) => c.findingId === Number(params.id)),
      });
    }),
    http.post('/api/findings/:id/comments', async ({ params, request }) => {
      const { body } = (await request.json()) as { body: string };
      const created = comment({
        id: state.comments.length + 1,
        findingId: Number(params.id),
        body,
        author: { id: TEST_USER.id, displayName: TEST_USER.displayName },
      });
      state.comments.push(created);
      return HttpResponse.json({ comment: created }, { status: 201 });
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

const thread = (name: RegExp) => screen.findByRole('region', { name });
const CRITICAL = /Critical Bug finding on line 2/;
const STYLE = /Info Style finding on lines 3–4/;

describe('snippet view: code with inline review threads', () => {
  it('shows syntax-highlighted code with line numbers', async () => {
    signIn();
    serveSnippet();
    const { container } = renderApp('/snippets/5');

    expect(await screen.findByRole('heading', { name: 'Divide' })).toBeInTheDocument();
    const code = screen.getByRole('table', { name: 'Code' });
    expect(code).toHaveTextContent('def div(a, b):');
    expect(container.querySelectorAll('tr.code-line')).toHaveLength(4);
    expect(container.querySelector('#L2 .line-number')).toHaveAttribute('data-line-number', '2');
    expect(container.querySelector('#L2')).toHaveTextContent('return a / b');
    expect(code.querySelector('.token.keyword')).toHaveTextContent('def');
  });

  it('places each thread directly under the last line it refers to', async () => {
    signIn();
    serveSnippet();
    const { container } = renderApp('/snippets/5');

    const critical = await thread(CRITICAL);
    expect(container.querySelector('#L2')?.nextElementSibling).toContainElement(critical);
    // A multi-line finding sits under its last line, like a GitHub multi-line comment.
    expect(container.querySelector('#L4')?.nextElementSibling).toContainElement(await thread(STYLE));
  });

  it("shows Claude's comment with labels and a suggested change", async () => {
    signIn();
    serveSnippet();
    renderApp('/snippets/5');

    const critical = await thread(CRITICAL);
    expect(within(critical).getByText('Claude')).toBeInTheDocument();
    expect(within(critical).getByText('AI', { selector: '.bot-badge' })).toBeInTheDocument();
    expect(within(critical).getByText('commented on line 2')).toBeInTheDocument();
    expect(within(critical).getByText('Critical')).toBeInTheDocument();
    expect(within(critical).getByText('Bug')).toBeInTheDocument();
    expect(within(critical).getByText('Division by zero when b is 0.')).toBeInTheDocument();
    expect(within(critical).getByText('Suggested change')).toBeInTheDocument();
    expect(within(critical).getByText(/raise ValueError/)).toBeInTheDocument();
    expect(within(await thread(STYLE)).queryByText('Suggested change')).not.toBeInTheDocument();
  });

  it('flags lines with a severity stripe instead of ambiguous numbers', async () => {
    signIn();
    serveSnippet();
    const { container } = renderApp('/snippets/5');
    await thread(CRITICAL);

    expect(container.querySelector('#L1')).not.toHaveClass('flagged');
    expect(container.querySelector('#L2')).toHaveClass('flagged', 'flag-critical');
    expect(container.querySelector('#L3')).toHaveClass('flagged', 'flag-info');
    expect(container.querySelector('#L4')).toHaveClass('flagged', 'flag-info');
  });

  it("highlights a finding's line range while its thread is hovered", async () => {
    signIn();
    serveSnippet();
    const { user, container } = renderApp('/snippets/5');

    await user.hover(await thread(STYLE));
    expect(container.querySelector('#L3')).toHaveClass('in-range');
    expect(container.querySelector('#L4')).toHaveClass('in-range');
    expect(container.querySelector('#L2')).not.toHaveClass('in-range');

    await user.unhover(await thread(STYLE));
    expect(container.querySelector('#L3')).not.toHaveClass('in-range');
  });

  it('shows a not-found page for unknown snippets', async () => {
    signIn();
    server.use(http.get('/api/snippets/999', () => apiError(404, 'NOT_FOUND', 'Snippet not found')));
    renderApp('/snippets/999');
    expect(await screen.findByRole('heading', { name: 'Snippet not found' })).toBeInTheDocument();
  });
});

describe('snippet view: review summary', () => {
  it('summarises a completed review', async () => {
    signIn();
    serveSnippet();
    renderApp('/snippets/5');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Review complete: 2 findings (1 critical, 1 info). 2 open.',
    );
  });

  it('explains a queued review and shows the threads once it completes', async () => {
    signIn();
    const state = serveSnippet({ latestReview: review({ status: 'queued', completedAt: null }) });
    renderApp('/snippets/5');

    expect(await screen.findByRole('status')).toHaveTextContent('Queued for review');
    expect(screen.queryByRole('region', { name: CRITICAL })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run review' })).toBeDisabled();

    state.review = review(); // the worker finishes; the next poll (every 2s) picks it up
    expect(await screen.findByRole('region', { name: CRITICAL }, { timeout: 4000 })).toBeInTheDocument();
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

describe('snippet view: resolving findings', () => {
  it('collapses an accepted finding like a resolved conversation, and can reopen it', async () => {
    signIn();
    const state = serveSnippet();
    const { user, container } = renderApp('/snippets/5');
    const critical = await thread(CRITICAL);

    await user.click(within(critical).getByRole('button', { name: 'Accept' }));

    expect(await within(critical).findByText(/Accepted/)).toBeInTheDocument();
    expect(state.findings[0].resolution).toBe('accepted');
    expect(within(critical).queryByText('Suggested change')).not.toBeInTheDocument();
    expect(container.querySelector('#L2')).not.toHaveClass('flagged'); // resolved: no stripe
    expect(screen.getByRole('status')).toHaveTextContent('1 open.');

    const toggle = within(critical).getByRole('button', { name: 'Show' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(within(critical).getByRole('button', { name: 'Reopen' }));
    expect(await within(critical).findByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(state.findings[0].resolution).toBe('open');
  });

  it('dismisses a finding', async () => {
    signIn();
    const state = serveSnippet();
    const { user } = renderApp('/snippets/5');
    const style = await thread(STYLE);
    await user.click(within(style).getByRole('button', { name: 'Dismiss' }));
    expect(await within(style).findByText(/Dismissed/)).toBeInTheDocument();
    expect(state.findings[1].resolution).toBe('dismissed');
  });

  it('shows an error if resolving fails', async () => {
    signIn();
    serveSnippet();
    server.use(http.patch('/api/findings/:id', () => apiError(500, 'INTERNAL_ERROR', 'Internal server error')));
    const { user } = renderApp('/snippets/5');
    const critical = await thread(CRITICAL);
    await user.click(within(critical).getByRole('button', { name: 'Accept' }));
    expect(await within(critical).findByRole('alert')).toHaveTextContent('Could not update the finding');
  });

  it('hides owner-only actions from other users but lets them reply', async () => {
    signIn();
    serveSnippet({ owner: OTHER_USER });
    renderApp('/snippets/5');
    const critical = await thread(CRITICAL);
    expect(within(critical).queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(within(critical).queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-run review' })).not.toBeInTheDocument();
    expect(within(critical).getByRole('button', { name: 'Reply…' })).toBeInTheDocument();
  });
});

describe('snippet view: replies', () => {
  it('replies to a finding', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');
    const critical = await thread(CRITICAL);

    await user.click(within(critical).getByRole('button', { name: 'Reply…' }));
    await user.type(within(critical).getByLabelText('Reply'), 'Should we raise or return None?');
    await user.click(within(critical).getByRole('button', { name: 'Reply' }));

    const replies = await within(critical).findByRole('list', { name: 'Replies' });
    expect(within(replies).getByText('Should we raise or return None?')).toBeInTheDocument();
    expect(within(replies).getByText('Alice')).toBeInTheDocument();
    expect(await within(critical).findByText('1 reply')).toBeInTheDocument();
    // The editor closes after posting, like GitHub.
    expect(within(critical).getByRole('button', { name: 'Reply…' })).toBeInTheDocument();
  });

  it('only fetches replies for threads that have some', async () => {
    signIn();
    const state = serveSnippet({ comments: [comment()] });
    renderApp('/snippets/5');
    expect(await within(await thread(CRITICAL)).findByText('A reply')).toBeInTheDocument();
    expect(state.commentRequests).toBe(1); // the style thread has none, so no request
  });

  it('renders markup in replies as plain text', async () => {
    signIn();
    serveSnippet({ comments: [comment({ body: '<img src=x onerror=alert(1)>' })] });
    const { container } = renderApp('/snippets/5');
    expect(await within(await thread(CRITICAL)).findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('validates empty replies and can cancel', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');
    const critical = await thread(CRITICAL);
    await user.click(within(critical).getByRole('button', { name: 'Reply…' }));
    await user.click(within(critical).getByRole('button', { name: 'Reply' }));
    expect(within(critical).getByLabelText('Reply')).toHaveAccessibleDescription('Write a comment first');

    await user.click(within(critical).getByRole('button', { name: 'Cancel' }));
    expect(within(critical).queryByLabelText('Reply')).not.toBeInTheDocument();
  });

  it('lets authors edit and delete only their own replies', async () => {
    signIn();
    serveSnippet({
      comments: [
        comment({ id: 1, body: 'My reply', author: { id: TEST_USER.id, displayName: 'Alice' } }),
        comment({ id: 2, body: "Bob's reply" }),
      ],
    });
    const { user } = renderApp('/snippets/5');
    const critical = await thread(CRITICAL);
    const items = within(await within(critical).findByRole('list', { name: 'Replies' })).getAllByRole('listitem');
    expect(within(items[1]).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    await user.click(within(items[0]).getByRole('button', { name: 'Edit' }));
    const editor = within(items[0]).getByLabelText('Edit reply');
    await user.clear(editor);
    await user.type(editor, 'My edited reply');
    await user.click(within(items[0]).getByRole('button', { name: 'Update' }));
    expect(await within(critical).findByText('My edited reply')).toBeInTheDocument();
    expect(within(critical).getByText('· edited')).toBeInTheDocument();

    await user.click(within(critical).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(critical).queryByText('My edited reply')).not.toBeInTheDocument());
    expect(within(critical).getByText("Bob's reply")).toBeInTheDocument();
  });
});
