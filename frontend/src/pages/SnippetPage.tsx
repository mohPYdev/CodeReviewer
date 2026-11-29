import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client.ts';
import { useAuth } from '../auth/auth-context.ts';
import { CodeView } from '../snippet-view/CodeView.tsx';
import { ReviewSummary } from '../snippet-view/ReviewSummary.tsx';
import { ReviewThread } from '../snippet-view/ReviewThread.tsx';
import { plural } from '../snippet-view/finding-display.ts';
import { useReview, useSnippet } from '../snippet-view/hooks.ts';
import { StatusBadge } from '../snippets/StatusBadge.tsx';
import { formatDateTime, languageLabel } from '../snippets/display.ts';

export function SnippetPage() {
  const id = Number(useParams().id);
  const { user } = useAuth();
  const snippet = useSnippet(id);
  const latestReview = snippet.data?.latestReview ?? null;
  const review = useReview(latestReview?.id, id);
  const [highlightedFindingId, setHighlightedFindingId] = useState<number>();

  const notFound =
    !Number.isInteger(id) || id <= 0 || (snippet.error instanceof ApiError && snippet.error.status === 404);
  if (notFound) {
    return (
      <section>
        <h1>Snippet not found</h1>
        <Link to="/">Back to snippets</Link>
      </section>
    );
  }
  if (snippet.isPending) return <p aria-busy="true">Loading snippet…</p>;
  if (snippet.isError) {
    return (
      <div role="alert" className="form-error">
        <p>Could not load the snippet. {snippet.error.message}</p>
        <button type="button" className="button button-secondary" onClick={() => snippet.refetch()}>
          Retry
        </button>
      </div>
    );
  }

  const data = snippet.data;
  const isOwner = user?.id === data.owner.id;
  // Findings belong to the latest review; hide them while a newer review is still running.
  const findings = review.data?.review.status === 'completed' ? review.data.findings : [];
  const openCount = findings.filter((f) => f.resolution === 'open').length;

  return (
    <section className="snippet-page">
      <p>
        <Link to="/">← Back to snippets</Link>
      </p>
      <header className="snippet-header">
        <h1>{data.title}</h1>
        <p className="snippet-meta">
          <StatusBadge status={data.reviewStatus} />
          <span>
            <strong>{data.owner.displayName}</strong> submitted{' '}
            <time dateTime={data.createdAt}>{formatDateTime(data.createdAt)}</time>
          </span>
        </p>
      </header>

      <ReviewSummary
        snippetId={data.id}
        latestReview={latestReview}
        review={review.data}
        reviewError={review.error}
        canRequestReview={isOwner}
      />

      <div className="code-file">
        <div className="code-file-header">
          <span className="code-file-name">{languageLabel(data.language)}</span>
          <span className="muted">{plural(data.lineCount, 'line')}</span>
          {findings.length > 0 && (
            <span className="muted code-file-findings">
              {plural(findings.length, 'finding')} · {openCount} open
            </span>
          )}
        </div>
        <CodeView
          code={data.code}
          language={data.language}
          findings={findings}
          highlightedFindingId={highlightedFindingId}
          renderThreads={(lineFindings) =>
            lineFindings.map((finding) => (
              <ReviewThread
                key={finding.id}
                finding={finding}
                canResolve={isOwner}
                onHighlight={setHighlightedFindingId}
              />
            ))
          }
        />
      </div>
    </section>
  );
}
