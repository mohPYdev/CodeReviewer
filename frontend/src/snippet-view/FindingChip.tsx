import type { Finding } from '../api/reviews.ts';
import {
  CATEGORY_LABELS,
  RESOLUTION_LABELS,
  SEVERITY_LABELS,
  findingCardId,
  findingChipId,
  lineLabel,
  plural,
  shortLineLabel,
} from './finding-display.ts';

type Props = {
  finding: Finding;
  onOpen: () => void;
  onHighlight: (findingId: number | undefined) => void;
};

/** Collapsed finding in the margin: what it is, where, and its state, without the detail. */
export function FindingChip({ finding, onOpen, onHighlight }: Props) {
  const resolved = finding.resolution !== 'open';
  const label = [
    `${SEVERITY_LABELS[finding.severity]} ${CATEGORY_LABELS[finding.category].toLowerCase()} finding`,
    lineLabel(finding).toLowerCase(),
    finding.source === 'semgrep' && 'from Semgrep',
    finding.commentCount > 0 && plural(finding.commentCount, 'reply'),
    resolved && RESOLUTION_LABELS[finding.resolution].toLowerCase(),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <button
      type="button"
      id={findingChipId(finding.id)}
      className={`margin-chip severity-${finding.severity}${resolved ? ' is-resolved' : ''}`}
      aria-label={label}
      aria-expanded={false}
      aria-controls={findingCardId(finding.id)}
      onClick={onOpen}
      onMouseEnter={() => onHighlight(finding.id)}
      onMouseLeave={() => onHighlight(undefined)}
      onFocus={() => onHighlight(finding.id)}
      onBlur={() => onHighlight(undefined)}
    >
      <span className="chip-dot" aria-hidden="true" />
      <span className="chip-severity">{SEVERITY_LABELS[finding.severity]}</span>
      <span className="chip-category">{CATEGORY_LABELS[finding.category]}</span>
      <span className="chip-lines">{shortLineLabel(finding)}</span>
      {finding.source === 'semgrep' && (
        <span className="chip-source" aria-hidden="true" title="Found by Semgrep">
          Semgrep
        </span>
      )}
      {finding.commentCount > 0 && (
        <span className="chip-replies" aria-hidden="true">
          💬 {finding.commentCount}
        </span>
      )}
      {resolved && (
        <span className={`chip-resolution resolution-${finding.resolution}`} aria-hidden="true">
          {finding.resolution === 'accepted' ? '✓' : '✕'}
        </span>
      )}
    </button>
  );
}
