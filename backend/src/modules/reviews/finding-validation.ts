import type { FindingDraft } from './review.types.ts';

export const MAX_FINDINGS = 50;

/**
 * Enforces FR-8: findings must reference lines that exist in the snippet.
 * Findings starting outside the snippet are dropped; ranges overrunning the end are clamped.
 */
export function sanitizeFindings(
  drafts: FindingDraft[],
  lineCount: number,
): { findings: FindingDraft[]; dropped: number } {
  const findings: FindingDraft[] = [];
  for (const draft of drafts) {
    const description = draft.description.trim();
    const validStart =
      Number.isInteger(draft.lineStart) && draft.lineStart >= 1 && draft.lineStart <= lineCount;
    if (!validStart || !description || findings.length >= MAX_FINDINGS) continue;

    const end = Number.isInteger(draft.lineEnd) ? draft.lineEnd : draft.lineStart;
    findings.push({
      ...draft,
      lineEnd: Math.min(Math.max(end, draft.lineStart), lineCount),
      description,
      suggestedFix: draft.suggestedFix?.trim() || null,
    });
  }
  return { findings, dropped: drafts.length - findings.length };
}
