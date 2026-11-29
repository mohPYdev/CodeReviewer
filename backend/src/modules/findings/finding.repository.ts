import type { DB } from '../../db/database.ts';
import type { AiVerdict, Finding, FindingResolution, FindingSource, NewFinding } from '../reviews/review.types.ts';

type FindingRow = {
  id: number;
  review_id: number;
  line_start: number;
  line_end: number;
  severity: Finding['severity'];
  category: Finding['category'];
  description: string;
  suggested_fix: string | null;
  resolution: FindingResolution;
  resolved_by: number | null;
  resolved_at: string | null;
  resolved_by_name: string | null;
  created_at: string;
  comment_count: number;
  source: FindingSource;
  rule_id: string | null;
  ai_verdict: AiVerdict | null;
  ai_verdict_reason: string | null;
};

const SELECT_FINDING = `
  SELECT f.*,
         (SELECT COUNT(*) FROM comments c WHERE c.finding_id = f.id) AS comment_count,
         (SELECT u.display_name FROM users u WHERE u.id = f.resolved_by) AS resolved_by_name
  FROM findings f`;

function toFinding(row: FindingRow): Finding {
  return {
    id: row.id,
    reviewId: row.review_id,
    lineStart: row.line_start,
    lineEnd: row.line_end,
    severity: row.severity,
    category: row.category,
    description: row.description,
    suggestedFix: row.suggested_fix,
    resolution: row.resolution,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    resolvedByName: row.resolved_by_name,
    createdAt: row.created_at,
    commentCount: row.comment_count,
    source: row.source,
    ruleId: row.rule_id,
    aiVerdict: row.ai_verdict,
    aiVerdictReason: row.ai_verdict_reason,
  };
}

export class FindingRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  /**
   * Callers wrap this in a transaction with the review's status change. Findings that start
   * dismissed (static results Claude ruled out) have no resolver, so a person can reopen them.
   */
  insertMany(reviewId: number, findings: NewFinding[], now: Date): void {
    const insert = this.#db.prepare(
      `INSERT INTO findings (review_id, line_start, line_end, severity, category, description,
         suggested_fix, source, rule_id, ai_verdict, ai_verdict_reason, resolution, resolved_at)
       VALUES (@reviewId, @lineStart, @lineEnd, @severity, @category, @description,
         @suggestedFix, @source, @ruleId, @aiVerdict, @aiVerdictReason, @resolution, @resolvedAt)`,
    );
    for (const finding of findings) {
      insert.run({
        reviewId,
        lineStart: finding.lineStart,
        lineEnd: finding.lineEnd,
        severity: finding.severity,
        category: finding.category,
        description: finding.description,
        suggestedFix: finding.suggestedFix,
        source: finding.source,
        ruleId: finding.ruleId,
        aiVerdict: finding.aiVerdict,
        aiVerdictReason: finding.aiVerdictReason,
        resolution: finding.resolution,
        resolvedAt: finding.resolution === 'open' ? null : now.toISOString(),
      });
    }
  }

  /** Ordered by position in the code so the UI can render them alongside it. */
  listByReview(reviewId: number): Finding[] {
    const rows = this.#db
      .prepare(`${SELECT_FINDING} WHERE f.review_id = ? ORDER BY f.line_start, f.line_end, f.id`)
      .all(reviewId) as FindingRow[];
    return rows.map(toFinding);
  }

  findById(id: number): Finding | undefined {
    const row = this.#db.prepare(`${SELECT_FINDING} WHERE f.id = ?`).get(id) as
      | FindingRow
      | undefined;
    return row ? toFinding(row) : undefined;
  }

  /** Reopening clears who resolved it and when. */
  setResolution(id: number, resolution: FindingResolution, userId: number, now: Date): void {
    const resolved = resolution !== 'open';
    this.#db
      .prepare('UPDATE findings SET resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
      .run(resolution, resolved ? userId : null, resolved ? now.toISOString() : null, id);
  }
}
