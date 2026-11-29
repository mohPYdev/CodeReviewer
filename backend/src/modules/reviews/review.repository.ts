import type { DB } from '../../db/database.ts';
import type { ReviewStatus, ReviewSummary } from './review.types.ts';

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
};

const COLUMNS =
  'id, snippet_id, requested_by, status, model, error, created_at, started_at, completed_at';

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
  };
}

export class ReviewRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  /** Enqueues a review. Callers wrap this in a transaction with related writes. */
  createQueued(snippetId: number, requestedBy: number): ReviewSummary {
    const row = this.#db
      .prepare(
        `INSERT INTO reviews (snippet_id, requested_by) VALUES (?, ?) RETURNING ${COLUMNS}`,
      )
      .get(snippetId, requestedBy) as ReviewRow;
    return toReview(row);
  }

  findLatestBySnippet(snippetId: number): ReviewSummary | undefined {
    const row = this.#db
      .prepare(`SELECT ${COLUMNS} FROM reviews WHERE snippet_id = ? ORDER BY id DESC LIMIT 1`)
      .get(snippetId) as ReviewRow | undefined;
    return row ? toReview(row) : undefined;
  }
}
