export type Migration = { id: number; name: string; sql: string };

/** Append-only. Never edit a migration that has been applied; add a new one. */
export const migrations: Migration[] = [
  {
    id: 1,
    name: 'create_users_and_sessions',
    sql: `
      CREATE TABLE users (
        id            INTEGER PRIMARY KEY,
        email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        display_name  TEXT    NOT NULL,
        password_hash TEXT    NOT NULL,
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE sessions (
        token_hash  TEXT    PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        expires_at  TEXT    NOT NULL
      );

      CREATE INDEX idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);
    `,
  },
  {
    id: 2,
    name: 'create_snippets_and_reviews',
    sql: `
      CREATE TABLE snippets (
        id            INTEGER PRIMARY KEY,
        owner_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title         TEXT    NOT NULL,
        language      TEXT    NOT NULL,
        code          TEXT    NOT NULL,
        line_count    INTEGER NOT NULL,
        -- Denormalized from the latest review so the dashboard can filter cheaply.
        review_status TEXT    NOT NULL DEFAULT 'queued'
                      CHECK (review_status IN ('queued', 'in_progress', 'reviewed', 'failed')),
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE INDEX idx_snippets_created_at ON snippets(created_at DESC, id DESC);
      CREATE INDEX idx_snippets_owner_id ON snippets(owner_id);
      CREATE INDEX idx_snippets_language ON snippets(language);
      CREATE INDEX idx_snippets_review_status ON snippets(review_status);

      -- Doubles as the work queue: the worker claims the oldest 'queued' row.
      CREATE TABLE reviews (
        id            INTEGER PRIMARY KEY,
        snippet_id    INTEGER NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
        requested_by  INTEGER NOT NULL REFERENCES users(id),
        status        TEXT    NOT NULL DEFAULT 'queued'
                      CHECK (status IN ('queued', 'in_progress', 'completed', 'failed')),
        model         TEXT,
        error         TEXT,
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        started_at    TEXT,
        completed_at  TEXT
      );

      CREATE INDEX idx_reviews_snippet_id ON reviews(snippet_id, id DESC);
      CREATE INDEX idx_reviews_queue ON reviews(status, id);
    `,
  },
];
