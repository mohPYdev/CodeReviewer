import type { DB } from '../../db/database.ts';
import type { Finding, FindingDraft } from './review.types.ts';

type FindingRow = {
  id: number;
  review_id: number;
  line_start: number;
  line_end: number;
  severity: Finding['severity'];
  category: Finding['category'];
  description: string;
  suggested_fix: string | null;
  resolution: Finding['resolution'];
  resolved_by: number | null;
  resolved_at: string | null;
  created_at: string;
};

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
      .prepare('SELECT * FROM findings WHERE review_id = ? ORDER BY line_start, line_end, id')
      .all(reviewId) as FindingRow[];
    return rows.map(toFinding);
  }
}
