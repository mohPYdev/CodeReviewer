import type { Category, Finding, Resolution, Severity } from '../api/reviews.ts';

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  warning: 'Warning',
  info: 'Info',
};

export const CATEGORY_LABELS: Record<Category, string> = {
  bug: 'Bug',
  security: 'Security',
  performance: 'Performance',
  style: 'Style',
};

export const RESOLUTION_LABELS: Record<Resolution, string> = {
  open: 'Open',
  accepted: 'Accepted',
  dismissed: 'Dismissed',
};

/**
 * A Semgrep result Claude judged a false positive that no person has reopened or triaged.
 * Shown in the review summary rather than beside the code.
 */
export function isRuledOut(finding: Finding): boolean {
  return finding.aiVerdict === 'false_positive' && finding.resolution === 'dismissed' && finding.resolvedBy === null;
}

/** Short rule name for display: the last segment of a Semgrep rule id. */
export function shortRuleName(ruleId: string): string {
  return ruleId.split('.').at(-1) ?? ruleId;
}

/** DOM ids used to scroll between the code and the findings list. */
export function lineElementId(line: number): string {
  return `L${line}`;
}

export function findingChipId(id: number): string {
  return `finding-${id}-chip`;
}

export function findingCardId(id: number): string {
  return `finding-${id}`;
}

/** Compact form for margin chips: L2, L4–5. */
export function shortLineLabel(finding: Pick<Finding, 'lineStart' | 'lineEnd'>): string {
  return finding.lineStart === finding.lineEnd
    ? `L${finding.lineStart}`
    : `L${finding.lineStart}–${finding.lineEnd}`;
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };

export function lineLabel(finding: Pick<Finding, 'lineStart' | 'lineEnd'>): string {
  return finding.lineStart === finding.lineEnd
    ? `Line ${finding.lineStart}`
    : `Lines ${finding.lineStart}–${finding.lineEnd}`;
}

export function mostSevere(findings: Finding[]): Severity {
  return findings.reduce<Severity>(
    (worst, f) => (SEVERITY_RANK[f.severity] < SEVERITY_RANK[worst] ? f.severity : worst),
    'info',
  );
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
