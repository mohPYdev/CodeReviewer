import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client.ts';
import { useAuth } from '../auth/auth-context.ts';
import { CodeView } from '../snippet-view/CodeView.tsx';
import { ReviewMargin } from '../snippet-view/ReviewMargin.tsx';
import { ReviewSummary } from '../snippet-view/ReviewSummary.tsx';
import { isRuledOut, plural } from '../snippet-view/finding-display.ts';
import { useReview, useSnippet } from '../snippet-view/hooks.ts';
import { StateBadge } from '../snippets/StateBadge.tsx';
import { StatusBadge } from '../snippets/StatusBadge.tsx';
import { formatDateTime, languageLabel } from '../snippets/display.ts';

export function SnippetPage() {
  const id = Number(useParams().id);
  const { user } = useAuth();
  const snippet = useSnippet(id);
  const latestReview = snippet.data?.latestReview ?? null;
  const review = useReview(latestReview?.id, id);
  const [openFindingId, setOpenFindingId] = useState<number>();
  const [hoveredFindingId, setHoveredFindingId] = useState<number>();
  const codeRef = useRef<HTMLDivElement>(null);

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
  // Static results Claude ruled out are listed in the summary, not beside the code.
  const findings =
    review.data?.review.status === 'completed' ? review.data.findings.filter((f) => !isRuledOut(f)) : [];
  const openCount = findings.filter((f) => f.resolution === 'open').length;

  return (
    <section className="snippet-page">
      <p>
        <Link to="/">← Back to snippets</Link>
      </p>
      <header className="snippet-header">
        <h1>{data.title}</h1>
        <p className="snippet-meta">
          <StateBadge state={data.state} />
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

      <div className={`code-review${findings.length > 0 ? ' has-margin' : ''}`}>
        <div className="code-file" ref={codeRef}>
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
            highlightedFindingId={hoveredFindingId ?? openFindingId}
          />
        </div>
        {findings.length > 0 && (
          <ReviewMargin
            findings={findings}
            codeRef={codeRef}
            openFindingId={openFindingId}
            onOpen={setOpenFindingId}
            onClose={() => setOpenFindingId(undefined)}
            onHighlight={setHoveredFindingId}
          />
        )}
      </div>
    </section>
  );
}
