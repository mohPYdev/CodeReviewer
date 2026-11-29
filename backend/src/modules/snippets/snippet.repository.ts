import type { DB } from '../../db/database.ts';
import type {
  Language,
  SnippetFilters,
  SnippetReviewStatus,
  SnippetState,
  SnippetSummary,
} from './snippet.types.ts';

type SnippetRow = {
  id: number;
  title: string;
  language: Language;
  line_count: number;
  review_status: SnippetReviewStatus;
  state: SnippetState;
  open_finding_count: number;
  created_at: string;
  owner_id: number;
  owner_display_name: string;
};

/**
 * Snippets with their derived triage state. Computed from the latest review's findings on read
 * (single source of truth), so it can't drift out of sync with finding resolutions.
 */
const SNIPPETS_WITH_STATE = `(
  SELECT x.*,
         CASE WHEN x.review_status = 'reviewed' AND x.open_finding_count = 0
              THEN 'closed' ELSE 'open' END AS state
  FROM (
    SELECT sn.*,
           (SELECT COUNT(*) FROM findings f
            WHERE f.resolution = 'open'
              AND f.review_id = (SELECT MAX(r.id) FROM reviews r WHERE r.snippet_id = sn.id)
           ) AS open_finding_count
    FROM snippets sn
  ) x
)`;

const SUMMARY_COLUMNS = `
  s.id, s.title, s.language, s.line_count, s.review_status, s.state, s.open_finding_count,
  s.created_at, s.owner_id, u.display_name AS owner_display_name`;

function toSummary(row: SnippetRow): SnippetSummary {
  return {
    id: row.id,
    title: row.title,
    language: row.language,
    lineCount: row.line_count,
    reviewStatus: row.review_status,
    state: row.state,
    openFindingCount: row.open_finding_count,
    createdAt: row.created_at,
    owner: { id: row.owner_id, displayName: row.owner_display_name },
  };
}

export class SnippetRepository {
  readonly #db: DB;

  constructor(db: DB) {
    this.#db = db;
  }

  create(input: {
    ownerId: number;
    title: string;
    language: Language;
    code: string;
    lineCount: number;
  }): number {
    const { lastInsertRowid } = this.#db
      .prepare(
        `INSERT INTO snippets (owner_id, title, language, code, line_count)
         VALUES (@ownerId, @title, @language, @code, @lineCount)`,
      )
      .run(input);
    return Number(lastInsertRowid);
  }

  /** Keeps the denormalized dashboard status in sync with the latest review. */
  setReviewStatus(id: number, status: SnippetReviewStatus): void {
    this.#db.prepare('UPDATE snippets SET review_status = ? WHERE id = ?').run(status, id);
  }

  findById(id: number): (SnippetSummary & { code: string }) | undefined {
    const row = this.#db
      .prepare(
        `SELECT ${SUMMARY_COLUMNS}, s.code
         FROM ${SNIPPETS_WITH_STATE} s JOIN users u ON u.id = s.owner_id
         WHERE s.id = ?`,
      )
      .get(id) as (SnippetRow & { code: string }) | undefined;
    return row ? { ...toSummary(row), code: row.code } : undefined;
  }

  /** Newest first. Filters are combined with AND; values are always bound, never interpolated. */
  list(filters: SnippetFilters): { items: SnippetSummary[]; total: number } {
    const conditions: string[] = [];
    const params: Record<string, string | number> = {};
    if (filters.language) {
      conditions.push('s.language = @language');
      params.language = filters.language;
    }
    if (filters.status) {
      conditions.push('s.review_status = @status');
      params.status = filters.status;
    }
    if (filters.state) {
      conditions.push('s.state = @state');
      params.state = filters.state;
    }
    if (filters.ownerId !== undefined) {
      conditions.push('s.owner_id = @ownerId');
      params.ownerId = filters.ownerId;
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = this.#db
      .prepare(
        `SELECT ${SUMMARY_COLUMNS}
         FROM ${SNIPPETS_WITH_STATE} s JOIN users u ON u.id = s.owner_id
         ${where}
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT @limit OFFSET @offset`,
      )
      .all({ ...params, limit: filters.limit, offset: filters.offset }) as SnippetRow[];
    const total = this.#db
      .prepare(`SELECT COUNT(*) FROM ${SNIPPETS_WITH_STATE} s ${where}`)
      .pluck()
      .get(params) as number;

    return { items: rows.map(toSummary), total };
  }
}
