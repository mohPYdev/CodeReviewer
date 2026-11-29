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

/** DOM ids used to scroll between the code and the findings list. */
export function lineElementId(line: number): string {
  return `L${line}`;
}

export function findingElementId(id: number): string {
  return `finding-${id}`;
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

/** Findings grouped by the line they start on, for gutter markers. */
export function findingsByStartLine(findings: Finding[]): Map<number, Finding[]> {
  const map = new Map<number, Finding[]>();
  for (const finding of findings) {
    map.set(finding.lineStart, [...(map.get(finding.lineStart) ?? []), finding]);
  }
  return map;
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
