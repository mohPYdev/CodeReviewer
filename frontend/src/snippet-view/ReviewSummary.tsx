import type { Finding, ReviewWithFindings } from '../api/reviews.ts';
import type { ReviewSummary as ReviewInfo } from '../api/snippets.ts';
import { formatDateTime } from '../snippets/display.ts';
import { Avatar } from './Avatar.tsx';
import { SEVERITY_LABELS, countBySeverity, plural } from './finding-display.ts';
import { isReviewPending, useRequestReview } from './hooks.ts';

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
        <span className="spinner" aria-hidden="true" /> Claude is reviewing this snippet…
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
    const open = review.findings.filter((f) => f.resolution === 'open').length;
    headline = review.findings.length === 0 ? 'Approved' : 'Reviewed';
    body = (
      <p role="status">
        {review.findings.length === 0
          ? 'Review complete: no issues found.'
          : `Review complete: ${plural(review.findings.length, 'finding')} (${severitySummary(review.findings)}). ${open} open.`}
      </p>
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
              {request.isPending ? 'Requesting…' : status === 'failed' ? 'Retry review' : 'Re-run review'}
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
