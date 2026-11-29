import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client.ts';
import { useAuth } from '../auth/auth-context.ts';
import { CodeView } from '../snippet-view/CodeView.tsx';
import { FindingCard } from '../snippet-view/FindingCard.tsx';
import { findingElementId, lineElementId } from '../snippet-view/finding-display.ts';
import { ReviewPanel } from '../snippet-view/ReviewPanel.tsx';
import { useReview, useSnippet } from '../snippet-view/hooks.ts';
import { StatusBadge } from '../snippets/StatusBadge.tsx';
import { formatDateTime, languageLabel } from '../snippets/display.ts';

function scrollToElement(id: string): void {
  // scrollIntoView is missing in some environments (e.g. jsdom).
  document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
}

export function SnippetPage() {
  const id = Number(useParams().id);
  const { user } = useAuth();
  const snippet = useSnippet(id);
  const latestReview = snippet.data?.latestReview ?? null;
  const review = useReview(latestReview?.id, id);
  const [selectedFindingId, setSelectedFindingId] = useState<number>();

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

  const selectFinding = (findingId: number) => {
    setSelectedFindingId(findingId);
    scrollToElement(findingElementId(findingId));
  };

  return (
    <section className="snippet-page">
      <p>
        <Link to="/">← Back to snippets</Link>
      </p>
      <header className="snippet-header">
        <h1>{data.title}</h1>
        <p className="snippet-meta">
          <span>{languageLabel(data.language)}</span>
          <span>{data.lineCount} lines</span>
          <span>by {data.owner.displayName}</span>
          <time dateTime={data.createdAt}>{formatDateTime(data.createdAt)}</time>
          <StatusBadge status={data.reviewStatus} />
        </p>
      </header>

      <div className="snippet-layout">
        <div className="snippet-code">
          <CodeView
            code={data.code}
            language={data.language}
            findings={findings}
            selectedFindingId={selectedFindingId}
            onSelectFinding={selectFinding}
          />
        </div>
        <aside className="snippet-sidebar">
          <ReviewPanel
            snippetId={data.id}
            latestReview={latestReview}
            review={review.data}
            reviewError={review.error}
            canRequestReview={isOwner}
          />
          {findings.length > 0 && (
            <ol className="finding-list" aria-label="Findings">
              {findings.map((finding) => (
                <li key={finding.id}>
                  <FindingCard
                    finding={finding}
                    reviewId={finding.reviewId}
                    canResolve={isOwner}
                    selected={finding.id === selectedFindingId}
                    onSelect={() => setSelectedFindingId(finding.id)}
                    onShowLines={() => scrollToElement(lineElementId(finding.lineStart))}
                  />
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </section>
  );
}
