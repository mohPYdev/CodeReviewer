import { useEffect, useRef, type KeyboardEvent, type Ref } from 'react';
import type { Finding, Resolution } from '../api/reviews.ts';
import { Avatar } from './Avatar.tsx';
import { ThreadReplies } from './ThreadReplies.tsx';
import {
  CATEGORY_LABELS,
  RESOLUTION_LABELS,
  SEVERITY_LABELS,
  findingCardId,
  lineLabel,
  shortRuleName,
} from './finding-display.ts';
import { useResolveFinding } from './hooks.ts';

type Props = {
  finding: Finding;
  onClose: () => void;
  cardRef?: Ref<HTMLElement>;
};

/**
 * An opened finding, floating in the margin next to its lines: Claude's note and suggested
 * change, accept/dismiss (or reopen), and the reply thread. Esc or × closes it.
 */
export function FindingCard({ finding, onClose, cardRef }: Props) {
  const resolve = useResolveFinding(finding.reviewId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resolved = finding.resolution !== 'open';
  const titleId = `${findingCardId(finding.id)}-title`;

  // Move focus into the card when it opens so keyboard users land on its content.
  useEffect(() => headingRef.current?.focus(), []);

  const setResolution = (resolution: Resolution) => resolve.mutate({ id: finding.id, resolution });

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  }

  return (
    <section
      ref={cardRef}
      id={findingCardId(finding.id)}
      className={`margin-card severity-${finding.severity}${resolved ? ' is-resolved' : ''}`}
      aria-labelledby={titleId}
      onKeyDown={handleKeyDown}
    >
      <header className="margin-card-header">
        <h3 id={titleId} ref={headingRef} tabIndex={-1}>
          <span className={`label label-severity-${finding.severity}`}>{SEVERITY_LABELS[finding.severity]}</span>{' '}
          <span className="label">{CATEGORY_LABELS[finding.category]}</span>{' '}
          <span className="muted">{lineLabel(finding)}</span>
        </h3>
        <button type="button" className="icon-button" aria-label="Close finding" onClick={onClose}>
          ×
        </button>
      </header>

      {finding.source === 'semgrep' ? (
        <>
          <div className="thread-comment thread-comment-static">
            <Avatar name="Semgrep" tool />
            <div className="thread-comment-main">
              <div className="thread-comment-header">
                <strong>Semgrep</strong>
                <span className="bot-badge">Static analysis</span>
              </div>
              {finding.ruleId && (
                <code className="rule-id" title={finding.ruleId}>
                  {shortRuleName(finding.ruleId)}
                </code>
              )}
              <p className="thread-comment-body">{finding.description}</p>
              <Suggestion fix={finding.suggestedFix} />
            </div>
          </div>
          <div className="thread-comment thread-comment-ai">
            <Avatar name="Claude" ai />
            <div className="thread-comment-main">
              <div className="thread-comment-header">
                <strong>Claude</strong>
                <span className="bot-badge">AI</span>
                {finding.aiVerdict && (
                  <span className={`verdict verdict-${finding.aiVerdict}`}>
                    {finding.aiVerdict === 'confirmed' ? 'Confirmed' : 'Judged a false positive'}
                  </span>
                )}
              </div>
              <p className="thread-comment-body">
                {finding.aiVerdictReason ?? 'Not reviewed by Claude (the AI review was unavailable).'}
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="thread-comment thread-comment-ai">
          <Avatar name="Claude" ai />
          <div className="thread-comment-main">
            <div className="thread-comment-header">
              <strong>Claude</strong>
              <span className="bot-badge">AI</span>
            </div>
            <p className="thread-comment-body">{finding.description}</p>
            <Suggestion fix={finding.suggestedFix} />
          </div>
        </div>
      )}

      <div className="margin-card-actions">
        {resolved ? (
          <>
            <span className={`resolution-chip resolution-${finding.resolution}`}>
              {finding.resolution === 'accepted' ? '✓' : '✕'} {RESOLUTION_LABELS[finding.resolution]}
              {finding.resolvedByName && ` by ${finding.resolvedByName}`}
            </span>
            <button
              type="button"
              className="button button-secondary"
              disabled={resolve.isPending}
              onClick={() => setResolution('open')}
            >
              Reopen
            </button>
          </>
        ) : (
          <>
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
      {resolve.isError && (
        <p role="alert" className="field-error thread-note">
          Could not update the finding: {resolve.error.message}
        </p>
      )}

      <ThreadReplies findingId={finding.id} reviewId={finding.reviewId} commentCount={finding.commentCount} />
    </section>
  );
}

function Suggestion({ fix }: { fix: string | null }) {
  if (!fix) return null;
  return (
    <div className="suggestion">
      <div className="suggestion-header">Suggested change</div>
      <pre>
        <code>{fix}</code>
      </pre>
    </div>
  );
}
