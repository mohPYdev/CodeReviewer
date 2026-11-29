import { useState } from 'react';
import type { Finding, ReviewWithFindings } from '../api/reviews.ts';
import type { ReviewSummary as ReviewInfo } from '../api/snippets.ts';
import { formatDateTime } from '../snippets/display.ts';
import { Avatar } from './Avatar.tsx';
import { SEVERITY_LABELS, countBySeverity, isRuledOut, lineLabel, plural, shortRuleName } from './finding-display.ts';
import { isReviewPending, useRequestReview, useResolveFinding } from './hooks.ts';

type Props = {
  snippetId: number;
  latestReview: ReviewInfo | null;
  review: ReviewWithFindings | undefined;
  reviewError: Error | null;
  canRequestReview: boolean;
};

function severitySummary(findings: Finding[]): string {
  const counts = countBySeverity(findings);
  return (['critical', 'warning', 'info'] as const)
    .filter((severity) => counts[severity] > 0)
    .map((severity) => `${counts[severity]} ${SEVERITY_LABELS[severity].toLowerCase()}`)
    .join(', ');
}

/** The review's top-level summary, like the review box at the top of a GitHub PR review. */
export function ReviewSummary({ snippetId, latestReview, review, reviewError, canRequestReview }: Props) {
  const request = useRequestReview(snippetId);
  const status = review?.review.status ?? latestReview?.status;
  const pending = isReviewPending(status);
  const run = review?.review.run ?? null;

  let headline: string;
  let body;
  if (reviewError) {
    headline = 'Review unavailable';
    body = (
      <p role="alert" className="form-error">
        Could not load the review: {reviewError.message}
      </p>
    );
  } else if (!latestReview) {
    headline = 'Not reviewed yet';
    body = <p>This snippet has not been reviewed yet.</p>;
  } else if (status === 'queued') {
    headline = 'Review queued';
    body = (
      <p role="status" className="review-progress">
        <span className="spinner" aria-hidden="true" /> Queued for review. It will start shortly.
      </p>
    );
  } else if (status === 'in_progress') {
    headline = 'Reviewing';
    body = (
      <p role="status" className="review-progress">
        <span className="spinner" aria-hidden="true" /> Running static analysis and Claude's review…
      </p>
    );
  } else if (status === 'failed') {
    headline = 'Review failed';
    body = (
      <p role="alert" className="form-error">
        <strong>Review failed.</strong> {review?.review.error ?? latestReview.error ?? 'Please try again.'}
      </p>
    );
  } else if (review) {
    const visible = review.findings.filter((f) => !isRuledOut(f));
    const open = visible.filter((f) => f.resolution === 'open').length;
    headline = run?.aiError ? 'Static analysis only' : visible.length === 0 ? 'Approved' : 'Reviewed';
    body = (
      <>
        {run?.aiError && (
          <p role="alert" className="form-error">
            <strong>AI review unavailable:</strong> {run.aiError} Showing static analysis results only.
          </p>
        )}
        <p role="status">
          {visible.length === 0
            ? 'Review complete: no issues found.'
            : `Review complete: ${plural(visible.length, 'finding')} (${severitySummary(visible)}). ${open} open.`}
        </p>
        <StaticAnalysisSummary review={review} />
      </>
    );
  } else {
    headline = 'Loading review';
    body = <p aria-busy="true">Loading review…</p>;
  }

  const completedAt = review?.review.completedAt;
  return (
    <section className="review-summary" aria-label="AI review">
      <Avatar name="Claude" ai />
      <div className="review-summary-main">
        <div className="review-summary-header">
          <strong>Claude</strong>
          <span className="bot-badge">AI</span>
          <span className={`review-state review-state-${status ?? 'none'}`}>{headline}</span>
          {completedAt && status === 'completed' && (
            <time className="muted" dateTime={completedAt}>
              {formatDateTime(completedAt)}
            </time>
          )}
          {canRequestReview && (
            <button
              type="button"
              className="button button-secondary review-summary-action"
              disabled={pending || request.isPending}
              onClick={() => request.mutate()}
            >
              {request.isPending
                ? 'Requesting…'
                : status === 'failed' || run?.aiError
                  ? 'Retry review'
                  : 'Re-run review'}
            </button>
          )}
        </div>
        {body}
        {request.isError && (
          <p role="alert" className="field-error">
            {request.error.message}
          </p>
        )}
      </div>
    </section>
  );
}

/** What Semgrep found and what Claude made of it, with the ruled-out results one click away. */
function StaticAnalysisSummary({ review }: { review: ReviewWithFindings }) {
  const [showRuledOut, setShowRuledOut] = useState(false);
  const resolve = useResolveFinding(review.review.id);
  const analysis = review.review.run?.staticAnalysis;
  if (!analysis) return null;

  if (analysis.status !== 'ok') {
    return (
      <p className="static-summary muted">
        Static analysis {analysis.status === 'failed' ? 'failed' : 'not available for this language'}; Claude
        reviewed the code on its own.
      </p>
    );
  }

  const fromSemgrep = review.findings.filter((f) => f.source === 'semgrep');
  const confirmed = fromSemgrep.filter((f) => f.aiVerdict === 'confirmed').length;
  const ruledOut = review.findings.filter(isRuledOut);
  return (
    <div className="static-summary">
      <p className="muted">
        Semgrep {analysis.version}: {plural(analysis.resultCount ?? 0, 'result')} · {confirmed} confirmed by Claude ·{' '}
        {ruledOut.length} ruled out
        {ruledOut.length > 0 && (
          <>
            {' '}
            <button
              type="button"
              className="link-button"
              aria-expanded={showRuledOut}
              aria-controls="ruled-out-findings"
              onClick={() => setShowRuledOut((open) => !open)}
            >
              {showRuledOut ? 'Hide' : 'Show'}
            </button>
          </>
        )}
      </p>
      {showRuledOut && (
        <ul id="ruled-out-findings" className="ruled-out-list" aria-label="Ruled out by Claude">
          {ruledOut.map((finding) => (
            <li key={finding.id}>
              <div>
                <code className="rule-id">{finding.ruleId ? shortRuleName(finding.ruleId) : 'semgrep'}</code>{' '}
                <span className="muted">{lineLabel(finding)}</span>
              </div>
              <p>{finding.description}</p>
              <p className="muted">
                <strong>Claude:</strong> {finding.aiVerdictReason}
              </p>
              <button
                type="button"
                className="button button-secondary"
                disabled={resolve.isPending}
                onClick={() => resolve.mutate({ id: finding.id, resolution: 'open' })}
              >
                Reopen
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
