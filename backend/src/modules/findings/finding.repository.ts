import type { DB } from '../../db/database.ts';
import type { Finding, FindingDraft, FindingResolution } from '../reviews/review.types.ts';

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
  created_at: string;
  comment_count: number;
};

const SELECT_FINDING = `
  SELECT f.*, (SELECT COUNT(*) FROM comments c WHERE c.finding_id = f.id) AS comment_count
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
    createdAt: row.created_at,
    commentCount: row.comment_count,
  };
}

export class FindingRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  /** Callers wrap this in a transaction with the review's status change. */
  insertMany(reviewId: number, drafts: FindingDraft[]): void {
    const insert = this.#db.prepare(
      `INSERT INTO findings (review_id, line_start, line_end, severity, category, description, suggested_fix)
       VALUES (@reviewId, @lineStart, @lineEnd, @severity, @category, @description, @suggestedFix)`,
    );
    for (const draft of drafts) insert.run({ reviewId, ...draft });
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

  /** The owner of the snippet a finding belongs to (who may resolve it). */
  findSnippetOwnerId(findingId: number): number | undefined {
    return this.#db
      .prepare(
        `SELECT s.owner_id FROM findings f
         JOIN reviews r ON r.id = f.review_id
         JOIN snippets s ON s.id = r.snippet_id
         WHERE f.id = ?`,
      )
      .pluck()
      .get(findingId) as number | undefined;
  }

  /** Reopening clears who resolved it and when. */
  setResolution(id: number, resolution: FindingResolution, userId: number, now: Date): void {
    const resolved = resolution !== 'open';
    this.#db
      .prepare('UPDATE findings SET resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
      .run(resolution, resolved ? userId : null, resolved ? now.toISOString() : null, id);
  }
}
