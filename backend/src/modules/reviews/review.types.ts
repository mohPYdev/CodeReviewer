import type { StaticResult } from './static/static-analysis.types.ts';

export const REVIEW_STATUSES = ['queued', 'in_progress', 'completed', 'failed'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const FINDING_SEVERITIES = ['critical', 'warning', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_CATEGORIES = ['bug', 'security', 'performance', 'style'] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export const FINDING_RESOLUTIONS = ['open', 'accepted', 'dismissed'] as const;
export type FindingResolution = (typeof FINDING_RESOLUTIONS)[number];

/** Who raised a finding: Claude's own review, or the static analyzer (judged by Claude). */
export type FindingSource = 'claude' | 'semgrep';
export type AiVerdict = 'confirmed' | 'false_positive';
export type StaticVerdict = { id: string; verdict: AiVerdict; reason: string };

/** Audit details of a finished run, as exposed by the API (raw output excluded). */
export type ReviewRunDetails = {
  /** Set when Claude failed and the review completed with static analysis only. */
  aiError: string | null;
  staticAnalysis: {
    status: string;
    tool: string | null;
    version: string | null;
    rulesetVersion: string | null;
    durationMs: number | null;
    resultCount: number | null;
  } | null;
  promptVersion: string | null;
  promptHash: string | null;
  requestedModel: string | null;
  effort: string | null;
  stopReason: string | null;
  fallbackUsed: boolean | null;
  messageId: string | null;
  requestId: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number;
  droppedFindings: number | null;
  errorKind: string | null;
};

export type ReviewSummary = {
  id: number;
  snippetId: number;
  requestedBy: number;
  status: ReviewStatus;
  model: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  /** Null until the review has run. */
  run: ReviewRunDetails | null;
};

export type Finding = {
  id: number;
  reviewId: number;
  lineStart: number;
  lineEnd: number;
  severity: FindingSeverity;
  category: FindingCategory;
  description: string;
  suggestedFix: string | null;
  resolution: FindingResolution;
  resolvedBy: number | null;
  resolvedAt: string | null;
  /** Display name of whoever accepted/dismissed it. */
  resolvedByName: string | null;
  createdAt: string;
  /** Size of the finding's discussion thread. */
  commentCount: number;
  source: FindingSource;
  /** Static analysis rule that raised it (semgrep findings only). */
  ruleId: string | null;
  /** Claude's judgement of a static finding, and why. */
  aiVerdict: AiVerdict | null;
  aiVerdictReason: string | null;
};

/** A finding as produced by an analyzer, before validation and persistence. */
export type FindingDraft = {
  lineStart: number;
  lineEnd: number;
  severity: FindingSeverity;
  category: FindingCategory;
  description: string;
  suggestedFix: string | null;
};

export type AnalysisInput = {
  title: string;
  language: string;
  code: string;
  /** Static analysis results for Claude to judge; `available: false` when it didn't run. */
  staticAnalysis?: { available: boolean; results: StaticResult[] };
};

/** A finding ready to store, with its origin and (for static findings) Claude's verdict. */
export type NewFinding = FindingDraft & {
  source: FindingSource;
  ruleId: string | null;
  aiVerdict: AiVerdict | null;
  aiVerdictReason: string | null;
  /** Static findings Claude ruled out are stored dismissed, so a person can reopen them. */
  resolution: 'open' | 'dismissed';
};

/** What was sent and what came back for one model call. Persisted on the review. */
export type AnalysisMeta = {
  promptVersion: string;
  /** SHA-256 of the system prompt + output schema: detects unversioned prompt edits. */
  promptHash: string;
  requestedModel: string;
  /** The model that actually answered (differs when a refusal fallback ran). */
  servedModel: string | null;
  effort: string;
  stopReason: string | null;
  fallbackUsed: boolean;
  messageId: string | null;
  requestId: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Parsed model output as JSON, before validation. */
  rawOutput: string | null;
};

export type AnalysisResult = {
  model: string;
  findings: FindingDraft[];
  /** Claude's verdict on each static result it was given. */
  staticVerdicts?: StaticVerdict[];
  meta?: AnalysisMeta;
};

/** Outcome of one review run, as stored on the review. */
export type ReviewRun = Partial<AnalysisMeta> & {
  durationMs: number;
  droppedFindings?: number;
  errorKind?: string | null;
  aiError?: string | null;
  staticStatus?: 'ok' | 'skipped' | 'failed';
  staticTool?: string | null;
  staticVersion?: string | null;
  staticRulesetVersion?: string | null;
  staticDurationMs?: number | null;
  staticResultCount?: number | null;
  staticRawOutput?: string | null;
};

/** Produces findings for a snippet. Implemented by the Claude client; faked in tests. */
export interface ReviewAnalyzer {
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
}

export type AnalysisErrorKind =
  | 'not_configured'
  | 'auth'
  | 'rate_limited'
  | 'timeout'
  | 'unavailable'
  | 'rejected'
  | 'refused'
  | 'truncated'
  | 'invalid_output';

/** An analysis failure with a message that is safe to show to users. */
export class AnalysisError extends Error {
  readonly kind: AnalysisErrorKind;
  readonly userMessage: string;
  /** Whatever is known about the call (e.g. stop reason and usage for a refusal). */
  readonly meta?: Partial<AnalysisMeta>;

  constructor(
    kind: AnalysisErrorKind,
    userMessage: string,
    options?: { cause?: unknown; meta?: Partial<AnalysisMeta> },
  ) {
    super(`${kind}: ${userMessage}`, options);
    this.name = 'AnalysisError';
    this.kind = kind;
    this.userMessage = userMessage;
    this.meta = options?.meta;
  }
}
