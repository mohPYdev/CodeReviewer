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
    resolvedByName: null,
    createdAt: '2026-11-29T10:00:09.000Z',
    commentCount: 0,
    source: 'claude',
    ruleId: null,
    aiVerdict: null,
    aiVerdictReason: null,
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
  // Mirrors the backend rule: closed once the completed review has no open findings.
  const snippetState = () => {
    const openFindingCount =
      state.review?.status === 'completed' ? state.findings.filter((f) => f.resolution === 'open').length : 0;
    const closed = state.review?.status === 'completed' && openFindingCount === 0;
    return { state: closed ? ('closed' as const) : ('open' as const), openFindingCount };
  };
  const snippet = (): SnippetDetail => ({
    id: 5,
    title: 'Divide',
    language: 'python',
    lineCount: 4,
    reviewStatus: snippetStatus(),
    ...snippetState(),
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
          ? {
              ...f,
              resolution,
              resolvedBy: resolution === 'open' ? null : TEST_USER.id,
              resolvedByName: resolution === 'open' ? null : TEST_USER.displayName,
            }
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


const CRITICAL_CHIP = 'Critical bug finding, line 2';
const STYLE_CHIP = 'Info style finding, lines 3–4';

/** Opens a finding from its margin chip and returns the card. */
async function openFinding(user: ReturnType<typeof renderApp>['user'], chipName: string | RegExp) {
  await user.click(await screen.findByRole('button', { name: chipName }));
  return screen.findByRole('region', { name: /line/i });
}

describe('snippet view: readable code with findings in the margin', () => {
  it('shows syntax-highlighted code with line numbers', async () => {
    signIn();
    serveSnippet();
    const { container } = renderApp('/snippets/5');

    expect(await screen.findByRole('heading', { name: 'Divide' })).toBeInTheDocument();
    const code = screen.getByRole('table', { name: 'Code' });
    expect(code).toHaveTextContent('def div(a, b):');
    expect(container.querySelector('#L2 .line-number')).toHaveAttribute('data-line-number', '2');
    expect(code.querySelector('.token.keyword')).toHaveTextContent('def');
  });

  it('keeps the code uninterrupted: findings start collapsed in the margin', async () => {
    signIn();
    serveSnippet();
    renderApp('/snippets/5');

    const margin = await screen.findByRole('list', { name: 'Findings' });
    const code = screen.getByRole('table', { name: 'Code' });
    expect(within(code).getAllByRole('row')).toHaveLength(4); // only code lines
    expect(within(margin).getByRole('button', { name: CRITICAL_CHIP })).toHaveAttribute('aria-expanded', 'false');
    expect(within(margin).getByRole('button', { name: STYLE_CHIP })).toBeInTheDocument();
    expect(screen.queryByText('Division by zero when b is 0.')).not.toBeInTheDocument();
  });

  it('flags open findings with a severity stripe', async () => {
    signIn();
    serveSnippet();
    const { container } = renderApp('/snippets/5');
    await screen.findByRole('button', { name: CRITICAL_CHIP });

    expect(container.querySelector('#L1')).not.toHaveClass('flagged');
    expect(container.querySelector('#L2')).toHaveClass('flagged', 'flag-critical');
    expect(container.querySelector('#L4')).toHaveClass('flagged', 'flag-info');
  });

  it("highlights a finding's lines while its chip is hovered", async () => {
    signIn();
    serveSnippet();
    const { user, container } = renderApp('/snippets/5');
    const chip = await screen.findByRole('button', { name: STYLE_CHIP });

    await user.hover(chip);
    expect(container.querySelector('#L3')).toHaveClass('in-range');
    expect(container.querySelector('#L4')).toHaveClass('in-range');
    await user.unhover(chip);
    expect(container.querySelector('#L3')).not.toHaveClass('in-range');
  });

  it("opens a finding into a card with Claude's note and suggested change", async () => {
    signIn();
    serveSnippet();
    const { user, container } = renderApp('/snippets/5');

    const card = await openFinding(user, CRITICAL_CHIP);
    expect(card).toHaveAccessibleName(/Critical\s+Bug\s+Line 2/);
    expect(within(card).getByText('Claude')).toBeInTheDocument();
    expect(within(card).getByText('Division by zero when b is 0.')).toBeInTheDocument();
    expect(within(card).getByText('Suggested change')).toBeInTheDocument();
    expect(within(card).getByText(/raise ValueError/)).toBeInTheDocument();
    expect(container.querySelector('#L2')).toHaveClass('in-range'); // stays highlighted while open
  });

  it('shows one open finding at a time and closes with the close button or Escape', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');

    await openFinding(user, CRITICAL_CHIP);
    await user.click(screen.getByRole('button', { name: STYLE_CHIP }));
    expect(screen.getByRole('region', { name: /Lines 3–4/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Line 2/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: CRITICAL_CHIP })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close finding' }));
    expect(screen.queryByRole('region', { name: /Lines 3–4/ })).not.toBeInTheDocument();

    await openFinding(user, CRITICAL_CHIP);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: /Line 2/ })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: CRITICAL_CHIP })).toHaveFocus());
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

  it('explains a queued review and shows findings once it completes', async () => {
    signIn();
    const state = serveSnippet({ latestReview: review({ status: 'queued', completedAt: null }) });
    renderApp('/snippets/5');

    expect(await screen.findByRole('status')).toHaveTextContent('Queued for review');
    expect(screen.queryByRole('list', { name: 'Findings' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run review' })).toBeDisabled();

    state.review = review(); // the worker finishes; the next poll (every 2s) picks it up
    expect(await screen.findByRole('button', { name: CRITICAL_CHIP }, { timeout: 4000 })).toBeInTheDocument();
  }, 10_000);

  it('shows that Claude is working while in progress', async () => {
    signIn();
    serveSnippet({ latestReview: review({ status: 'in_progress', completedAt: null }) });
    renderApp('/snippets/5');
    expect(await screen.findByRole('status')).toHaveTextContent("Running static analysis and Claude's review");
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

  it('only lets the owner re-run a review', async () => {
    signIn();
    serveSnippet({ owner: OTHER_USER });
    renderApp('/snippets/5');
    await screen.findByRole('button', { name: CRITICAL_CHIP });
    expect(screen.queryByRole('button', { name: 'Re-run review' })).not.toBeInTheDocument();
  });
});

describe('snippet view: resolving findings', () => {
  it('accepts a finding, shows who did it, and can reopen it', async () => {
    signIn();
    const state = serveSnippet();
    const { user, container } = renderApp('/snippets/5');
    const card = await openFinding(user, CRITICAL_CHIP);

    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    expect(await within(card).findByText('✓ Accepted by Alice')).toBeInTheDocument();
    expect(state.findings[0].resolution).toBe('accepted');
    expect(container.querySelector('#L2')).not.toHaveClass('flagged');
    expect(screen.getByRole('status')).toHaveTextContent('1 open.');

    await user.click(within(card).getByRole('button', { name: 'Reopen' }));
    expect(await within(card).findByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(state.findings[0].resolution).toBe('open');
  });

  it('dismisses a finding and marks its chip', async () => {
    signIn();
    const state = serveSnippet();
    const { user } = renderApp('/snippets/5');
    const card = await openFinding(user, STYLE_CHIP);

    await user.click(within(card).getByRole('button', { name: 'Dismiss' }));
    expect(await within(card).findByText('✕ Dismissed by Alice')).toBeInTheDocument();
    expect(state.findings[1].resolution).toBe('dismissed');

    await user.click(within(card).getByRole('button', { name: 'Close finding' }));
    expect(screen.getByRole('button', { name: `${STYLE_CHIP}, dismissed` })).toBeInTheDocument();
  });

  it('lets users who do not own the snippet triage findings too', async () => {
    signIn();
    const state = serveSnippet({ owner: OTHER_USER });
    const { user } = renderApp('/snippets/5');
    const card = await openFinding(user, CRITICAL_CHIP);
    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(state.findings[0].resolution).toBe('accepted'));
  });

  it('shows an error if resolving fails', async () => {
    signIn();
    serveSnippet();
    server.use(http.patch('/api/findings/:id', () => apiError(500, 'INTERNAL_ERROR', 'Internal server error')));
    const { user } = renderApp('/snippets/5');
    const card = await openFinding(user, CRITICAL_CHIP);
    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent('Could not update the finding');
  });
});

describe('snippet view: replies', () => {
  it('replies to a finding and updates the chip count', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');
    const card = await openFinding(user, CRITICAL_CHIP);

    await user.click(within(card).getByRole('button', { name: 'Reply…' }));
    await user.type(within(card).getByLabelText('Reply'), 'Should we raise or return None?');
    await user.click(within(card).getByRole('button', { name: 'Reply' }));

    const replies = await within(card).findByRole('list', { name: 'Replies' });
    expect(within(replies).getByText('Should we raise or return None?')).toBeInTheDocument();
    expect(within(replies).getByText('Alice')).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Close finding' }));
    expect(await screen.findByRole('button', { name: `${CRITICAL_CHIP}, 1 reply` })).toBeInTheDocument();
  });

  it('only fetches replies when a finding with replies is opened', async () => {
    signIn();
    const state = serveSnippet({ comments: [comment()] });
    const { user } = renderApp('/snippets/5');

    const chip = await screen.findByRole('button', { name: `${CRITICAL_CHIP}, 1 reply` });
    expect(state.commentRequests).toBe(0);
    await user.click(chip);
    expect(await screen.findByText('A reply')).toBeInTheDocument();
    expect(state.commentRequests).toBe(1);
  });

  it('renders markup in replies as plain text', async () => {
    signIn();
    serveSnippet({ comments: [comment({ body: '<img src=x onerror=alert(1)>' })] });
    const { user, container } = renderApp('/snippets/5');
    await openFinding(user, /Critical bug finding, line 2/);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('validates empty replies and can cancel', async () => {
    signIn();
    serveSnippet();
    const { user } = renderApp('/snippets/5');
    const card = await openFinding(user, CRITICAL_CHIP);
    await user.click(within(card).getByRole('button', { name: 'Reply…' }));
    await user.click(within(card).getByRole('button', { name: 'Reply' }));
    expect(within(card).getByLabelText('Reply')).toHaveAccessibleDescription('Write a comment first');

    await user.click(within(card).getByRole('button', { name: 'Cancel' }));
    expect(within(card).queryByLabelText('Reply')).not.toBeInTheDocument();
  });

  it('lets authors edit and delete only their own replies', async () => {
    signIn();
    serveSnippet({
      comments: [
        comment({ id: 1, body: 'My reply', author: { id: TEST_USER.id, displayName: 'Alice' } }),
        comment({ id: 2, body: 'Reply from Bob' }),
      ],
    });
    const { user } = renderApp('/snippets/5');
    const card = await openFinding(user, /Critical bug finding, line 2/);
    const items = within(await within(card).findByRole('list', { name: 'Replies' })).getAllByRole('listitem');
    expect(within(items[1]).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    await user.click(within(items[0]).getByRole('button', { name: 'Edit' }));
    const editor = within(items[0]).getByLabelText('Edit reply');
    await user.clear(editor);
    await user.type(editor, 'My edited reply');
    await user.click(within(items[0]).getByRole('button', { name: 'Update' }));
    expect(await within(card).findByText('My edited reply')).toBeInTheDocument();
    expect(within(card).getByText('· edited')).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(card).queryByText('My edited reply')).not.toBeInTheDocument());
    expect(within(card).getByText('Reply from Bob')).toBeInTheDocument();
  });
});

describe('snippet view: open/closed state', () => {
  it('closes the snippet once every finding is handled, and reopens it', async () => {
    signIn();
    serveSnippet();
    const { user, container } = renderApp('/snippets/5');
    const badge = () => container.querySelector('.snippet-header .state-badge');

    await screen.findByRole('button', { name: CRITICAL_CHIP });
    expect(badge()).toHaveTextContent('Open');

    let card = await openFinding(user, CRITICAL_CHIP);
    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    await within(card).findByText('✓ Accepted by Alice');
    expect(badge()).toHaveTextContent('Open'); // one finding still open

    card = await openFinding(user, STYLE_CHIP);
    await user.click(within(card).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(badge()).toHaveTextContent('Closed'));

    await user.click(within(card).getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(badge()).toHaveTextContent('Open'));
  });
});

describe('snippet view: static analysis (Semgrep)', () => {
  const STATIC_RUN = {
    promptVersion: 'review-v2',
    durationMs: 8000,
    aiError: null,
    staticAnalysis: { status: 'ok' as const, tool: 'semgrep', version: '1.187.0', durationMs: 4000, resultCount: 2 },
  };
  const CONFIRMED = finding({
    id: 200,
    lineStart: 2,
    lineEnd: 2,
    source: 'semgrep',
    ruleId: 'python.lang.security.audit.formatted-sql-query.formatted-sql-query',
    description: 'Detected possible formatted SQL query.',
    aiVerdict: 'confirmed',
    aiVerdictReason: 'The username reaches the query unescaped.',
    suggestedFix: null,
  });
  const RULED_OUT = finding({
    id: 201,
    lineStart: 4,
    lineEnd: 4,
    source: 'semgrep',
    ruleId: 'python.lang.security.audit.eval-detected.eval-detected',
    description: 'Detected the use of eval().',
    aiVerdict: 'false_positive',
    aiVerdictReason: 'The evaluated string is a constant.',
    resolution: 'dismissed',
    resolvedBy: null,
    suggestedFix: null,
  });

  it('shows a confirmed Semgrep finding with Claude\'s verdict', async () => {
    signIn();
    serveSnippet({ latestReview: review({ run: STATIC_RUN }), findings: [CONFIRMED] });
    const { user } = renderApp('/snippets/5');

    const chip = await screen.findByRole('button', { name: /Critical bug finding, line 2, from Semgrep/ });
    const card = await openFinding(user, chip.getAttribute('aria-label')!);
    expect(within(card).getByText('Semgrep')).toBeInTheDocument();
    expect(within(card).getByText('formatted-sql-query')).toBeInTheDocument();
    expect(within(card).getByText('Detected possible formatted SQL query.')).toBeInTheDocument();
    expect(within(card).getByText('Confirmed')).toBeInTheDocument();
    expect(within(card).getByText('The username reaches the query unescaped.')).toBeInTheDocument();
  });

  it('lists results Claude ruled out in the summary, not beside the code, and can reopen them', async () => {
    signIn();
    const state = serveSnippet({ latestReview: review({ run: STATIC_RUN }), findings: [CONFIRMED, RULED_OUT] });
    const { user } = renderApp('/snippets/5');

    const summary = await screen.findByRole('region', { name: 'AI review' });
    expect(await within(summary).findByText(/Semgrep 1\.187\.0: 2 results · 1 confirmed by Claude · 1 ruled out/)).toBeInTheDocument();
    expect(within(summary).getByRole('status')).toHaveTextContent('Review complete: 1 finding (1 critical). 1 open.');
    expect(screen.queryByRole('button', { name: /line 4/ })).not.toBeInTheDocument();

    await user.click(within(summary).getByRole('button', { name: 'Show' }));
    const list = within(summary).getByRole('list', { name: 'Ruled out by Claude' });
    expect(within(list).getByText('eval-detected')).toBeInTheDocument();
    expect(within(list).getByText('The evaluated string is a constant.')).toBeInTheDocument();

    await user.click(within(list).getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(state.findings[1].resolution).toBe('open'));
    expect(await screen.findByRole('button', { name: /line 4, from Semgrep/ })).toBeInTheDocument();
  });

  it('explains when the AI review was unavailable and only static results are shown', async () => {
    signIn();
    serveSnippet({
      latestReview: review({ run: { ...STATIC_RUN, aiError: 'The AI service is busy. Please retry shortly.' } }),
      findings: [{ ...CONFIRMED, aiVerdict: null, aiVerdictReason: null }],
    });
    const { user } = renderApp('/snippets/5');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'AI review unavailable: The AI service is busy. Please retry shortly. Showing static analysis results only.',
    );
    expect(screen.getByRole('button', { name: 'Retry review' })).toBeInTheDocument();
    const card = await openFinding(user, /line 2, from Semgrep/);
    expect(within(card).getByText(/Not reviewed by Claude/)).toBeInTheDocument();
  });

  it('says when static analysis did not run', async () => {
    signIn();
    serveSnippet({
      latestReview: review({
        run: { ...STATIC_RUN, staticAnalysis: { ...STATIC_RUN.staticAnalysis, status: 'skipped', resultCount: null } },
      }),
    });
    renderApp('/snippets/5');
    expect(await screen.findByText(/Static analysis not available for this language/)).toBeInTheDocument();
  });
});
