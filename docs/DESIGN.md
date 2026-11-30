# Design

## Data Model

```mermaid
erDiagram
    USER ||--o{ SESSION : has
    USER ||--o{ SNIPPET : owns
    USER ||--o{ COMMENT : writes
    SNIPPET ||--o{ REVIEW : has
    REVIEW ||--o{ FINDING : produces
    FINDING ||--o{ COMMENT : "thread"

    USER {
        int id PK
        string email UK
        string display_name
        string password_hash
        datetime created_at
    }
    SESSION {
        string token_hash PK "SHA-256 of the cookie token"
        int user_id FK
        datetime expires_at
    }
    SNIPPET {
        int id PK
        int owner_id FK
        string title
        string language
        text code
        int line_count
        string review_status "queued | in_progress | reviewed | failed"
        datetime created_at
    }
    REVIEW {
        int id PK
        int snippet_id FK
        int requested_by FK
        string status "queued | in_progress | completed | failed"
        string model "model that answered"
        string error
        string ai_error "set when only static results are shown"
        string prompt_version
        int input_tokens
        int output_tokens
        int duration_ms
        string static_status "ok | skipped | failed"
        string static_ruleset_version "SHA-256 of the pinned rules"
        text raw_output "model output before validation"
        datetime created_at
        datetime completed_at
    }
    FINDING {
        int id PK
        int review_id FK
        int line_start
        int line_end
        string severity "critical | warning | info"
        string category "bug | style | performance | security"
        text description
        text suggested_fix
        string source "claude | semgrep"
        string rule_id "Semgrep rule"
        string ai_verdict "confirmed | false_positive"
        text ai_verdict_reason
        string resolution "open | accepted | dismissed"
        int resolved_by FK
        datetime resolved_at
        datetime created_at
    }
    COMMENT {
        int id PK
        int finding_id FK
        int author_id FK
        text body
        datetime created_at
        datetime edited_at
    }
```

Reviews store more run details than shown (effort, stop reason, fallback used, message/request ids, dropped findings, Semgrep version and duration); see migrations 5 and 6 in `backend/src/db/migrations.ts`. A snippet's open/closed state is derived from its latest review's findings, not stored.

## Main Flow

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React
    participant API as Node API
    participant DB as SQLite + review queue
    participant W as Review Worker
    participant S as Semgrep
    participant C as Claude API

    U->>FE: Sign up / log in
    FE->>API: POST /auth/register or /auth/login
    API->>DB: Create user / verify password, store hashed session
    API-->>FE: Session cookie

    U->>FE: Create snippet
    FE->>API: POST /snippets
    API->>DB: Insert snippet + queued review (one transaction)
    API-->>FE: 201 Created (snippet, review id)
    API-)W: Wake up (optional nudge)

    par Worker processes queue
        loop Poll every few seconds
            W->>DB: Claim oldest queued review (set in_progress)
        end
        W->>S: Scan with pinned rules for the language
        S-->>W: Static results S1..Sn (or skipped / failed)
        W->>C: Code + static results (structured output)
        alt Claude answers
            C-->>W: Verdict per static result + own findings
            W->>DB: Merge, save findings + run details, review completed
        else Claude fails, static results available
            W->>DB: Save static findings, review completed with AI error
        else Claude fails, no static results
            W->>DB: Review + snippet failed, store error
        end
    and Frontend tracks progress
        loop Until completed or failed
            FE->>API: GET /reviews/:id
            API-->>FE: Status (+ findings, run details)
        end
    end

    U->>FE: Accept / dismiss / reopen finding
    FE->>API: PATCH /findings/:id
    API->>DB: Update resolution (who, when)

    U->>FE: Reply on finding
    FE->>API: POST /findings/:id/comments
    API->>DB: Insert comment
```
