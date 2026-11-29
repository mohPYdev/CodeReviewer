import { useState } from 'react';
import type { Finding, Resolution } from '../api/reviews.ts';
import { CommentThread } from './CommentThread.tsx';
import {
  CATEGORY_LABELS,
  findingElementId,
  RESOLUTION_LABELS,
  SEVERITY_LABELS,
  lineLabel,
  plural,
} from './finding-display.ts';
import { useResolveFinding } from './hooks.ts';

type Props = {
  finding: Finding;
  reviewId: number;
  canResolve: boolean;
  selected: boolean;
  onSelect: () => void;
  onShowLines: () => void;
};

export function FindingCard({ finding, reviewId, canResolve, selected, onSelect, onShowLines }: Props) {
  const resolve = useResolveFinding(reviewId);
  const [showDiscussion, setShowDiscussion] = useState(false);
  const discussionId = `${findingElementId(finding.id)}-discussion`;

  const setResolution = (resolution: Resolution) => resolve.mutate({ id: finding.id, resolution });

  return (
    <article
      id={findingElementId(finding.id)}
      className={`finding-card resolution-${finding.resolution}`}
      aria-current={selected || undefined}
      aria-label={`${SEVERITY_LABELS[finding.severity]} ${CATEGORY_LABELS[finding.category]} finding, ${lineLabel(finding)}`}
    >
      <header className="finding-header">
        <span className={`severity-badge severity-${finding.severity}`}>{SEVERITY_LABELS[finding.severity]}</span>
        <span className="category">{CATEGORY_LABELS[finding.category]}</span>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            onSelect();
            onShowLines();
          }}
        >
          {lineLabel(finding)}
        </button>
        {finding.resolution !== 'open' && (
          <span className="resolution-label">{RESOLUTION_LABELS[finding.resolution]}</span>
        )}
      </header>

      <p className="finding-description">{finding.description}</p>
      {finding.suggestedFix && (
        <div className="suggested-fix">
          <span className="muted">Suggested fix</span>
          <pre>
            <code>{finding.suggestedFix}</code>
          </pre>
        </div>
      )}

      <div className="finding-actions">
        {canResolve &&
          (finding.resolution === 'open' ? (
            <>
              <button
                type="button"
                className="button"
                disabled={resolve.isPending}
                onClick={() => setResolution('accepted')}
              >
                Accept
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={resolve.isPending}
                onClick={() => setResolution('dismissed')}
              >
                Dismiss
              </button>
            </>
          ) : (
            <button
              type="button"
              className="button button-secondary"
              disabled={resolve.isPending}
              onClick={() => setResolution('open')}
            >
              Reopen
            </button>
          ))}
        <button
          type="button"
          className="link-button"
          aria-expanded={showDiscussion}
          aria-controls={discussionId}
          onClick={() => setShowDiscussion((open) => !open)}
        >
          Discussion ({plural(finding.commentCount, 'comment')})
        </button>
      </div>
      {resolve.isError && (
        <p role="alert" className="field-error">
          Could not update the finding: {resolve.error.message}
        </p>
      )}
      {showDiscussion && (
        <div id={discussionId}>
          <CommentThread findingId={finding.id} reviewId={reviewId} />
        </div>
      )}
    </article>
  );
}
