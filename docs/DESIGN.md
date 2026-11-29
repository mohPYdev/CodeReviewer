# Design

## Data Model

```mermaid
erDiagram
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
    SNIPPET {
        int id PK
        int owner_id FK
        string title
        string language
        text code
        string review_status "not_reviewed | in_progress | reviewed | failed"
        datetime created_at
    }
    REVIEW {
        int id PK
        int snippet_id FK
        int requested_by FK
        string status "pending | in_progress | completed | failed"
        string model
        string error
        datetime started_at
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
        string resolution "open | accepted | dismissed"
        int resolved_by FK
        datetime resolved_at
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

## Main Flow

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React
    participant API as Node API
    participant DB as SQLite
    participant W as Review Worker
    participant C as Claude API

    U->>FE: Log in
    FE->>API: POST /auth/login
    API->>DB: Verify credentials
    API-->>FE: Session cookie

    U->>FE: Create snippet
    FE->>API: POST /snippets
    API->>DB: Insert snippet (not_reviewed)

    U->>FE: Request review
    FE->>API: POST /snippets/:id/reviews
    API->>DB: Insert review, status in_progress
    API-->>FE: 202 Accepted
    API-)W: Enqueue review

    W->>C: Messages API (structured output)
    C-->>W: Findings JSON
    W->>DB: Validate, save findings, status reviewed / failed

    loop Until reviewed or failed
        FE->>API: GET /reviews/:id
        API-->>FE: Status (+ findings)
    end

    U->>FE: Accept / dismiss finding
    FE->>API: PATCH /findings/:id
    API->>DB: Update resolution

    U->>FE: Comment on finding
    FE->>API: POST /findings/:id/comments
    API->>DB: Insert comment
```
