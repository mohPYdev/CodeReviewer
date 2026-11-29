import type { FindingCategory, FindingSeverity } from '../review.types.ts';

/** One result from a rule-based static analyzer, normalised to the app's vocabulary. */
export type StaticResult = {
  /** Stable within one review: S1, S2, ... (ordered by line, then rule). */
  id: string;
  ruleId: string;
  lineStart: number;
  lineEnd: number;
  severity: FindingSeverity;
  category: FindingCategory;
  message: string;
  cwe: string[];
  /** The rule's own autofix, if it has one. */
  suggestedFix: string | null;
};

export type StaticMeta = {
  tool: 'semgrep';
  version: string | null;
  /** SHA-256 of the pinned ruleset, so results can be tied to the rules that produced them. */
  rulesetVersion: string | null;
  durationMs: number;
  /** Compact JSON of what the tool reported, for audits. */
  rawOutput: string | null;
};

export type StaticAnalysisOutcome =
  | { status: 'ok'; results: StaticResult[]; meta: StaticMeta }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string; meta: StaticMeta };

/** Deterministic analysis run before the AI review. Implemented by Semgrep; faked in tests. */
export interface StaticAnalyzer {
  /** Never throws: failures are reported as `status: 'failed'` so the AI review still runs. */
  analyze(input: { language: string; code: string }): Promise<StaticAnalysisOutcome>;
}
