import type { SnippetReviewStatus } from '../api/snippets.ts';
import { STATUS_LABELS } from './display.ts';

/** Status pill. Text carries the meaning; color is only a secondary cue. */
export function StatusBadge({ status }: { status: SnippetReviewStatus }) {
  return <span className={`status-badge status-${status}`}>{STATUS_LABELS[status]}</span>;
}
