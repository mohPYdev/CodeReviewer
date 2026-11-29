import type { FindingDraft, NewFinding, StaticVerdict } from './review.types.ts';
import type { StaticResult } from './static/static-analysis.types.ts';

export type MergeOutcome = {
  findings: NewFinding[];
  /** Static results Claude returned no verdict for (kept, since the static signal is deterministic). */
  missingVerdicts: string[];
  /** Findings dropped as duplicates: same-issue static hits, or Claude repeating a kept static one. */
  duplicatesDropped: number;
};

function overlaps(a: { lineStart: number; lineEnd: number }, b: { lineStart: number; lineEnd: number }) {
  return a.lineStart <= b.lineEnd && b.lineStart <= a.lineEnd;
}

/**
 * Combines static analysis results, Claude's verdicts on them, and Claude's own findings:
 * - confirmed static result -> open finding, with Claude's reason;
 * - static result Claude rules out -> stored dismissed (hidden as "ruled out", reopenable);
 * - static result without a verdict -> kept open (deterministic signal wins by default);
 * - Claude finding on the same lines + category as a kept static finding -> dropped as duplicate.
 * When `verdicts` is undefined (Claude unavailable), static results are kept as-is.
 */
export function mergeFindings(input: {
  staticResults: StaticResult[];
  verdicts?: StaticVerdict[];
  aiFindings: FindingDraft[];
}): MergeOutcome {
  const verdictById = new Map((input.verdicts ?? []).map((v) => [v.id, v]));
  const missingVerdicts: string[] = [];

  const staticFindings: NewFinding[] = input.staticResults.map((result) => {
    const verdict = verdictById.get(result.id);
    if (!verdict && input.verdicts !== undefined) missingVerdicts.push(result.id);
    return {
      lineStart: result.lineStart,
      lineEnd: result.lineEnd,
      severity: result.severity,
      category: result.category,
      description: result.message,
      suggestedFix: result.suggestedFix,
      source: 'semgrep',
      ruleId: result.ruleId,
      aiVerdict: verdict?.verdict ?? null,
      aiVerdictReason: verdict?.reason.trim() || null,
      resolution: verdict?.verdict === 'false_positive' ? 'dismissed' : 'open',
    };
  });

  // Several rules often flag one issue (e.g. two SQL-injection rules on the same call). Among
  // kept static findings, keep one per (lines, category): the most severe, then the first.
  const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;
  let duplicatesDropped = 0;
  const keptStatic: NewFinding[] = [];
  for (const finding of staticFindings) {
    if (finding.resolution !== 'open') continue;
    const twin = keptStatic.findIndex(
      (k) => k.category === finding.category && k.lineStart === finding.lineStart && k.lineEnd === finding.lineEnd,
    );
    if (twin === -1) keptStatic.push(finding);
    else {
      duplicatesDropped += 1;
      if (SEVERITY_RANK[finding.severity] < SEVERITY_RANK[keptStatic[twin].severity]) keptStatic[twin] = finding;
    }
  }
  const ruledOut = staticFindings.filter((f) => f.resolution !== 'open');
  const kept = keptStatic;
  const aiFindings: NewFinding[] = [];
  for (const finding of input.aiFindings) {
    if (kept.some((s) => s.category === finding.category && overlaps(s, finding))) {
      duplicatesDropped += 1;
      continue;
    }
    aiFindings.push({
      ...finding,
      source: 'claude',
      ruleId: null,
      aiVerdict: null,
      aiVerdictReason: null,
      resolution: 'open',
    });
  }

  const byPosition = (a: NewFinding, b: NewFinding) => a.lineStart - b.lineStart || a.lineEnd - b.lineEnd;
  return {
    findings: [...[...kept, ...ruledOut].sort(byPosition), ...aiFindings],
    missingVerdicts,
    duplicatesDropped,
  };
}
