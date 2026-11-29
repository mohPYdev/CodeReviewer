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

  markCompleted(id: number, model: string, now: Date): void {
    this.#db
      .prepare(
        `UPDATE reviews SET status = 'completed', model = ?, error = NULL, completed_at = ?
         WHERE id = ? AND status = 'in_progress'`,
      )
      .run(model, now.toISOString(), id);
  }

  markFailed(id: number, error: string, now: Date): void {
    this.#db
      .prepare(
        `UPDATE reviews SET status = 'failed', error = ?, completed_at = ?
         WHERE id = ? AND status = 'in_progress'`,
      )
      .run(error, now.toISOString(), id);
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
