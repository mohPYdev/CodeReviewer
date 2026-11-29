import type { ReviewWithFindings } from '../api/reviews.ts';
import type { ReviewSummary } from '../api/snippets.ts';
import { SEVERITY_LABELS, countBySeverity, plural } from './finding-display.ts';
import { isReviewPending, useRequestReview } from './hooks.ts';

type Props = {
  snippetId: number;
  latestReview: ReviewSummary | null;
  review: ReviewWithFindings | undefined;
  reviewError: Error | null;
  canRequestReview: boolean;
};

/** Explains where the AI review is, surfaces failures, and lets the owner (re-)run it. */
export function ReviewPanel({ snippetId, latestReview, review, reviewError, canRequestReview }: Props) {
  const request = useRequestReview(snippetId);
  const status = review?.review.status ?? latestReview?.status;
  const pending = isReviewPending(status);

  const rerunButton = canRequestReview && (
    <button
      type="button"
      className="button button-secondary"
      disabled={pending || request.isPending}
      onClick={() => request.mutate()}
    >
      {request.isPending ? 'Requesting…' : status === 'failed' ? 'Retry review' : 'Re-run review'}
    </button>
  );

  let body;
  if (reviewError) {
    body = (
      <p role="alert" className="form-error">
        Could not load the review: {reviewError.message}
      </p>
    );
  } else if (!latestReview) {
    body = <p>This snippet has not been reviewed yet.</p>;
  } else if (status === 'queued') {
    body = (
      <p role="status" className="review-progress">
        <span className="spinner" aria-hidden="true" /> Queued for review. It will start shortly.
      </p>
    );
  } else if (status === 'in_progress') {
    body = (
      <p role="status" className="review-progress">
        <span className="spinner" aria-hidden="true" /> Claude is reviewing this snippet…
      </p>
    );
  } else if (status === 'failed') {
    body = (
      <div role="alert" className="form-error">
        <p>
          <strong>Review failed.</strong> {review?.review.error ?? latestReview.error ?? 'Please try again.'}
        </p>
      </div>
    );
  } else if (review) {
    const counts = countBySeverity(review.findings);
    body = (
      <p role="status">
        {review.findings.length === 0
          ? 'Review complete: no issues found.'
          : `Review complete: ${plural(review.findings.length, 'finding')} (${(['critical', 'warning', 'info'] as const)
              .filter((s) => counts[s] > 0)
              .map((s) => `${counts[s]} ${SEVERITY_LABELS[s].toLowerCase()}`)
              .join(', ')}).`}
      </p>
    );
  }

  return (
    <section className="review-panel" aria-label="AI review">
      <div className="review-panel-header">
        <h2>AI review</h2>
        {rerunButton}
      </div>
      {body}
      {request.isError && (
        <p role="alert" className="field-error">
          {request.error.message}
        </p>
      )}
    </section>
  );
}
