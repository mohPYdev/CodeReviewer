import type { SnippetState } from '../api/snippets.ts';

/** GitHub-style open/closed tag. The text carries the meaning; color is secondary. */
export function StateBadge({ state }: { state: SnippetState }) {
  return (
    <span className={`state-badge state-${state}`}>
      <span aria-hidden="true">{state === 'closed' ? '✓' : '○'}</span> {state === 'closed' ? 'Closed' : 'Open'}
    </span>
  );
}
