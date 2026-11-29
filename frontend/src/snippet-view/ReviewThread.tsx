import { useState } from 'react';
import type { Finding, Resolution } from '../api/reviews.ts';
import { Avatar } from './Avatar.tsx';
import { ThreadReplies } from './ThreadReplies.tsx';
import {
  CATEGORY_LABELS,
  RESOLUTION_LABELS,
  SEVERITY_LABELS,
  findingElementId,
  lineLabel,
  plural,
} from './finding-display.ts';
import { useResolveFinding } from './hooks.ts';

type Props = {
  finding: Finding;
  canResolve: boolean;
  /** Emphasise this finding's lines while the thread is hovered or focused. */
  onHighlight: (findingId: number | undefined) => void;
};

/**
 * One finding as an inline review thread (like a GitHub PR comment): Claude's comment with
 * severity/category labels and a suggested change, then human replies. Accepted or dismissed
 * findings collapse like GitHub's resolved conversations.
 */
export function ReviewThread({ finding, canResolve, onHighlight }: Props) {
  const resolve = useResolveFinding(finding.reviewId);
  const resolved = finding.resolution !== 'open';
  const [expanded, setExpanded] = useState(false);
  const showBody = !resolved || expanded;
  const bodyId = `${findingElementId(finding.id)}-body`;

  const setResolution = (resolution: Resolution) =>
    resolve.mutate({ id: finding.id, resolution }, { onSuccess: () => setExpanded(false) });

  return (
    <section
      id={findingElementId(finding.id)}
      className={`review-thread severity-${finding.severity}${resolved ? ' is-resolved' : ''}`}
      aria-label={`${SEVERITY_LABELS[finding.severity]} ${CATEGORY_LABELS[finding.category]} finding on ${lineLabel(finding).toLowerCase()}`}
      onMouseEnter={() => onHighlight(finding.id)}
      onMouseLeave={() => onHighlight(undefined)}
      onFocus={() => onHighlight(finding.id)}
      onBlur={() => onHighlight(undefined)}
    >
      {resolved && (
        <div className="thread-resolved-bar">
          <span className={`resolution-chip resolution-${finding.resolution}`}>
            {finding.resolution === 'accepted' ? '✓' : '✕'} {RESOLUTION_LABELS[finding.resolution]}
          </span>
          <span className="thread-resolved-summary">
            {lineLabel(finding)}: {finding.description}
          </span>
          <button
            type="button"
            className="link-button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? 'Hide' : 'Show'}
          </button>
        </div>
      )}

      {showBody && (
        <div id={bodyId}>
          <div className="thread-comment thread-comment-ai">
            <Avatar name="Claude" ai />
            <div className="thread-comment-main">
              <div className="thread-comment-header">
                <strong>Claude</strong>
                <span className="bot-badge">AI</span>
                <span className="muted">commented on {lineLabel(finding).toLowerCase()}</span>
                <span className={`label label-severity-${finding.severity}`}>
                  {SEVERITY_LABELS[finding.severity]}
                </span>
                <span className="label">{CATEGORY_LABELS[finding.category]}</span>
              </div>
              <p className="thread-comment-body">{finding.description}</p>
              {finding.suggestedFix && (
                <div className="suggestion">
                  <div className="suggestion-header">Suggested change</div>
                  <pre>
                    <code>{finding.suggestedFix}</code>
                  </pre>
                </div>
              )}
            </div>
          </div>

          <ThreadReplies findingId={finding.id} reviewId={finding.reviewId} commentCount={finding.commentCount} />

          {canResolve && (
            <div className="thread-footer">
              {resolved ? (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={resolve.isPending}
                  onClick={() => setResolution('open')}
                >
                  Reopen
                </button>
              ) : (
                <>
                  <span className="muted thread-footer-hint">
                    {finding.commentCount > 0 ? plural(finding.commentCount, 'reply') : 'No replies yet'}
                  </span>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={resolve.isPending}
                    onClick={() => setResolution('dismissed')}
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    className="button button-success"
                    disabled={resolve.isPending}
                    onClick={() => setResolution('accepted')}
                  >
                    Accept
                  </button>
                </>
              )}
            </div>
          )}
          {resolve.isError && (
            <p role="alert" className="field-error thread-note">
              Could not update the finding: {resolve.error.message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
