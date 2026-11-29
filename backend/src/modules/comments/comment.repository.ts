import type { DB } from '../../db/database.ts';

export type Comment = {
  id: number;
  findingId: number;
  body: string;
  author: { id: number; displayName: string };
  createdAt: string;
  editedAt: string | null;
};

type CommentRow = {
  id: number;
  finding_id: number;
  body: string;
  author_id: number;
  author_display_name: string;
  created_at: string;
  edited_at: string | null;
};

const SELECT_COMMENT = `
  SELECT c.id, c.finding_id, c.body, c.author_id, u.display_name AS author_display_name,
         c.created_at, c.edited_at
  FROM comments c JOIN users u ON u.id = c.author_id`;

function toComment(row: CommentRow): Comment {
  return {
    id: row.id,
    findingId: row.finding_id,
    body: row.body,
    author: { id: row.author_id, displayName: row.author_display_name },
    createdAt: row.created_at,
    editedAt: row.edited_at,
  };
}

export class CommentRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  /** Chronological, oldest first. */
  listByFinding(findingId: number): Comment[] {
    const rows = this.#db
      .prepare(`${SELECT_COMMENT} WHERE c.finding_id = ? ORDER BY c.created_at, c.id`)
      .all(findingId) as CommentRow[];
    return rows.map(toComment);
  }

  findById(id: number): Comment | undefined {
    const row = this.#db.prepare(`${SELECT_COMMENT} WHERE c.id = ?`).get(id) as
      | CommentRow
      | undefined;
    return row ? toComment(row) : undefined;
  }

  create(findingId: number, authorId: number, body: string): number {
    const { lastInsertRowid } = this.#db
      .prepare('INSERT INTO comments (finding_id, author_id, body) VALUES (?, ?, ?)')
      .run(findingId, authorId, body);
    return Number(lastInsertRowid);
  }

  updateBody(id: number, body: string, now: Date): void {
    this.#db
      .prepare('UPDATE comments SET body = ?, edited_at = ? WHERE id = ?')
      .run(body, now.toISOString(), id);
  }

  delete(id: number): void {
    this.#db.prepare('DELETE FROM comments WHERE id = ?').run(id);
  }
}
