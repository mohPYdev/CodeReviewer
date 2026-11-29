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
  {
    id: 3,
    name: 'create_findings',
    sql: `
      CREATE TABLE findings (
        id            INTEGER PRIMARY KEY,
        review_id     INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
        line_start    INTEGER NOT NULL CHECK (line_start >= 1),
        line_end      INTEGER NOT NULL CHECK (line_end >= line_start),
        severity      TEXT    NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
        category      TEXT    NOT NULL
                      CHECK (category IN ('bug', 'security', 'performance', 'style')),
        description   TEXT    NOT NULL,
        suggested_fix TEXT,
        resolution    TEXT    NOT NULL DEFAULT 'open'
                      CHECK (resolution IN ('open', 'accepted', 'dismissed')),
        resolved_by   INTEGER REFERENCES users(id),
        resolved_at   TEXT,
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE INDEX idx_findings_review_id ON findings(review_id, line_start);

      -- Invariant: at most one queued/in-progress review per snippet.
      CREATE UNIQUE INDEX idx_reviews_one_active_per_snippet
        ON reviews(snippet_id) WHERE status IN ('queued', 'in_progress');
    `,
  },
  {
    id: 4,
    name: 'create_comments',
    sql: `
      CREATE TABLE comments (
        id          INTEGER PRIMARY KEY,
        finding_id  INTEGER NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
        author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body        TEXT    NOT NULL,
        created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        edited_at   TEXT
      );

      CREATE INDEX idx_comments_finding_id ON comments(finding_id, id);
    `,
  },
  {
    id: 5,
    name: 'add_review_run_details',
    // Durable audit trail of each model call, so reviews can be traced, compared, and replayed
    // without relying on (ephemeral) logs.
    sql: `
      ALTER TABLE reviews ADD COLUMN prompt_version TEXT;
      ALTER TABLE reviews ADD COLUMN prompt_hash TEXT;
      ALTER TABLE reviews ADD COLUMN requested_model TEXT;
      ALTER TABLE reviews ADD COLUMN effort TEXT;
      ALTER TABLE reviews ADD COLUMN stop_reason TEXT;
      ALTER TABLE reviews ADD COLUMN fallback_used INTEGER;
      ALTER TABLE reviews ADD COLUMN message_id TEXT;
      ALTER TABLE reviews ADD COLUMN request_id TEXT;
      ALTER TABLE reviews ADD COLUMN input_tokens INTEGER;
      ALTER TABLE reviews ADD COLUMN output_tokens INTEGER;
      ALTER TABLE reviews ADD COLUMN duration_ms INTEGER;
      ALTER TABLE reviews ADD COLUMN dropped_findings INTEGER;
      ALTER TABLE reviews ADD COLUMN error_kind TEXT;
      -- Model output exactly as parsed, before validation/clamping (for audits and evals).
      ALTER TABLE reviews ADD COLUMN raw_output TEXT;
    `,
  },
  {
    id: 6,
    name: 'add_static_analysis',
    sql: `
      ALTER TABLE findings ADD COLUMN source TEXT NOT NULL DEFAULT 'claude'
        CHECK (source IN ('claude', 'semgrep'));
      ALTER TABLE findings ADD COLUMN rule_id TEXT;
      ALTER TABLE findings ADD COLUMN ai_verdict TEXT
        CHECK (ai_verdict IN ('confirmed', 'false_positive'));
      ALTER TABLE findings ADD COLUMN ai_verdict_reason TEXT;

      -- Set when Claude failed and the review completed with static analysis only.
      ALTER TABLE reviews ADD COLUMN ai_error TEXT;
      ALTER TABLE reviews ADD COLUMN static_status TEXT
        CHECK (static_status IN ('ok', 'skipped', 'failed'));
      ALTER TABLE reviews ADD COLUMN static_tool TEXT;
      ALTER TABLE reviews ADD COLUMN static_version TEXT;
      ALTER TABLE reviews ADD COLUMN static_ruleset_version TEXT;
      ALTER TABLE reviews ADD COLUMN static_duration_ms INTEGER;
      ALTER TABLE reviews ADD COLUMN static_result_count INTEGER;
      ALTER TABLE reviews ADD COLUMN static_raw_output TEXT;
    `,
  },
];
