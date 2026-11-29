import type { DB } from '../../db/database.ts';
import type { ReviewRun, ReviewRunDetails, ReviewStatus, ReviewSummary } from './review.types.ts';

type ReviewRow = {
  id: number;
  snippet_id: number;
  requested_by: number;
  status: ReviewStatus;
  model: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  prompt_version: string | null;
  prompt_hash: string | null;
  requested_model: string | null;
  effort: string | null;
  stop_reason: string | null;
  fallback_used: number | null;
  message_id: string | null;
  request_id: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  duration_ms: number | null;
  dropped_findings: number | null;
  error_kind: string | null;
  ai_error: string | null;
  static_status: string | null;
  static_tool: string | null;
  static_version: string | null;
  static_ruleset_version: string | null;
  static_duration_ms: number | null;
  static_result_count: number | null;
};

// raw_output is deliberately excluded: it is for audits and evals, not API responses.
const COLUMNS = `id, snippet_id, requested_by, status, model, error, created_at, started_at, completed_at,
  prompt_version, prompt_hash, requested_model, effort, stop_reason, fallback_used, message_id,
  request_id, input_tokens, output_tokens, duration_ms, dropped_findings, error_kind, ai_error,
  static_status, static_tool, static_version, static_ruleset_version, static_duration_ms,
  static_result_count`;

function toRunDetails(row: ReviewRow): ReviewRunDetails | null {
  if (row.duration_ms === null) return null; // not run yet
  return {
    promptVersion: row.prompt_version,
    promptHash: row.prompt_hash,
    requestedModel: row.requested_model,
    effort: row.effort,
    stopReason: row.stop_reason,
    fallbackUsed: row.fallback_used === null ? null : row.fallback_used === 1,
    messageId: row.message_id,
    requestId: row.request_id,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    durationMs: row.duration_ms,
    droppedFindings: row.dropped_findings,
    errorKind: row.error_kind,
    aiError: row.ai_error,
    staticAnalysis: row.static_status
      ? {
          status: row.static_status,
          tool: row.static_tool,
          version: row.static_version,
          rulesetVersion: row.static_ruleset_version,
          durationMs: row.static_duration_ms,
          resultCount: row.static_result_count,
        }
      : null,
  };
}

/** Column values for a finished run (undefined fields are stored as NULL). */
function runParams(run: ReviewRun) {
  return {
    promptVersion: run.promptVersion ?? null,
    promptHash: run.promptHash ?? null,
    requestedModel: run.requestedModel ?? null,
    effort: run.effort ?? null,
    stopReason: run.stopReason ?? null,
    fallbackUsed: run.fallbackUsed === undefined ? null : run.fallbackUsed ? 1 : 0,
    messageId: run.messageId ?? null,
    requestId: run.requestId ?? null,
    inputTokens: run.inputTokens ?? null,
    outputTokens: run.outputTokens ?? null,
    durationMs: run.durationMs,
    droppedFindings: run.droppedFindings ?? null,
    errorKind: run.errorKind ?? null,
    rawOutput: run.rawOutput ?? null,
    aiError: run.aiError ?? null,
    staticStatus: run.staticStatus ?? null,
    staticTool: run.staticTool ?? null,
    staticVersion: run.staticVersion ?? null,
    staticRulesetVersion: run.staticRulesetVersion ?? null,
    staticDurationMs: run.staticDurationMs ?? null,
    staticResultCount: run.staticResultCount ?? null,
    staticRawOutput: run.staticRawOutput ?? null,
  };
}

const RUN_ASSIGNMENTS = `
  prompt_version = @promptVersion, prompt_hash = @promptHash, requested_model = @requestedModel,
  effort = @effort, stop_reason = @stopReason, fallback_used = @fallbackUsed,
  message_id = @messageId, request_id = @requestId, input_tokens = @inputTokens,
  output_tokens = @outputTokens, duration_ms = @durationMs, dropped_findings = @droppedFindings,
  error_kind = @errorKind, raw_output = @rawOutput, ai_error = @aiError,
  static_status = @staticStatus, static_tool = @staticTool, static_version = @staticVersion,
  static_ruleset_version = @staticRulesetVersion, static_duration_ms = @staticDurationMs,
  static_result_count = @staticResultCount, static_raw_output = @staticRawOutput`;

function toReview(row: ReviewRow): ReviewSummary {
  return {
    id: row.id,
    snippetId: row.snippet_id,
    requestedBy: row.requested_by,
    status: row.status,
    model: row.model,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    run: toRunDetails(row),
  };
}

/** Reviews table access. The table doubles as the work queue (status = 'queued'). */
export class ReviewRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  /** Enqueues a review. Callers wrap this in a transaction with related writes. */
  createQueued(snippetId: number, requestedBy: number): ReviewSummary {
    const row = this.#db
      .prepare(`INSERT INTO reviews (snippet_id, requested_by) VALUES (?, ?) RETURNING ${COLUMNS}`)
      .get(snippetId, requestedBy) as ReviewRow;
    return toReview(row);
  }

  findById(id: number): ReviewSummary | undefined {
    const row = this.#db.prepare(`SELECT ${COLUMNS} FROM reviews WHERE id = ?`).get(id) as
      | ReviewRow
      | undefined;
    return row ? toReview(row) : undefined;
  }

  findLatestBySnippet(snippetId: number): ReviewSummary | undefined {
    const row = this.#db
      .prepare(`SELECT ${COLUMNS} FROM reviews WHERE snippet_id = ? ORDER BY id DESC LIMIT 1`)
      .get(snippetId) as ReviewRow | undefined;
    return row ? toReview(row) : undefined;
  }

  hasActiveReview(snippetId: number): boolean {
    return (
      this.#db
        .prepare(
          `SELECT 1 FROM reviews WHERE snippet_id = ? AND status IN ('queued', 'in_progress') LIMIT 1`,
        )
        .get(snippetId) !== undefined
    );
  }

  /** Atomically moves the oldest queued review to in_progress (FIFO). */
  claimNext(now: Date): ReviewSummary | undefined {
    const row = this.#db
      .prepare(
        `UPDATE reviews SET status = 'in_progress', started_at = ?
         WHERE id = (SELECT id FROM reviews WHERE status = 'queued' ORDER BY id LIMIT 1)
         RETURNING ${COLUMNS}`,
      )
      .get(now.toISOString()) as ReviewRow | undefined;
    return row ? toReview(row) : undefined;
  }

  markCompleted(id: number, model: string, now: Date, run: ReviewRun): void {
    this.#db
      .prepare(
        `UPDATE reviews SET status = 'completed', model = @model, error = NULL,
           completed_at = @completedAt, ${RUN_ASSIGNMENTS}
         WHERE id = @id AND status = 'in_progress'`,
      )
      .run({ id, model, completedAt: now.toISOString(), ...runParams(run) });
  }

  markFailed(id: number, error: string, now: Date, run: ReviewRun): void {
    this.#db
      .prepare(
        `UPDATE reviews SET status = 'failed', error = @error, model = @model,
           completed_at = @completedAt, ${RUN_ASSIGNMENTS}
         WHERE id = @id AND status = 'in_progress'`,
      )
      .run({ id, error, model: run.servedModel ?? null, completedAt: now.toISOString(), ...runParams(run) });
  }

  /** The model output exactly as parsed, for audits and evals; never part of API responses. */
  findRawOutput(id: number): string | null {
    const value = this.#db.prepare('SELECT raw_output FROM reviews WHERE id = ?').pluck().get(id);
    return (value as string | null | undefined) ?? null;
  }

  /** Returns reviews orphaned by a crash/restart to the queue. Returns their snippet ids. */
  requeueInProgress(): number[] {
    return this.#db
      .prepare(
        `UPDATE reviews SET status = 'queued', started_at = NULL
         WHERE status = 'in_progress' RETURNING snippet_id`,
      )
      .pluck()
      .all() as number[];
  }
}
