import { useId, useState, type FormEvent } from 'react';
import type { Comment } from '../api/reviews.ts';
import { useAuth } from '../auth/auth-context.ts';
import { formatDateTime } from '../snippets/display.ts';
import { Avatar } from './Avatar.tsx';
import { useCommentMutations, useComments } from './hooks.ts';

export const MAX_COMMENT_LENGTH = 5000;

function validateBody(body: string): string | undefined {
  if (!body.trim()) return 'Write a comment first';
  if (body.length > MAX_COMMENT_LENGTH) return `Comments must be at most ${MAX_COMMENT_LENGTH} characters`;
  return undefined;
}

type Props = { findingId: number; reviewId: number; commentCount: number };

/** Replies under a finding, then a GitHub-style "Reply…" box. Comments render as plain text. */
export function ThreadReplies({ findingId, reviewId, commentCount }: Props) {
  const comments = useComments(findingId, commentCount > 0);

  return (
    <>
      {commentCount > 0 &&
        (comments.isPending ? (
          <p className="thread-note" aria-busy="true">
            Loading replies…
          </p>
        ) : comments.isError ? (
          <p role="alert" className="thread-note form-error">
            Could not load replies.
          </p>
        ) : (
          <ol className="thread-replies" aria-label="Replies">
            {comments.data.map((comment) => (
              <Reply key={comment.id} comment={comment} findingId={findingId} reviewId={reviewId} />
            ))}
          </ol>
        ))}
      <ReplyBox findingId={findingId} reviewId={reviewId} />
    </>
  );
}

function ReplyBox({ findingId, reviewId }: { findingId: number; reviewId: number }) {
  const { user } = useAuth();
  const { add } = useCommentMutations(findingId, reviewId);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();
  const inputId = useId();

  function close() {
    setOpen(false);
    setDraft('');
    setError(undefined);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validation = validateBody(draft);
    setError(validation);
    if (validation) return;
    try {
      await add.mutateAsync(draft.trim());
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the reply');
    }
  }

  if (!open) {
    return (
      <div className="reply-box">
        <Avatar name={user?.displayName ?? ''} />
        <button type="button" className="reply-placeholder" onClick={() => setOpen(true)}>
          Reply…
        </button>
      </div>
    );
  }

  return (
    <form className="reply-box reply-box-open" onSubmit={handleSubmit} noValidate>
      <Avatar name={user?.displayName ?? ''} />
      <div className="reply-editor">
        <label htmlFor={inputId} className="visually-hidden">
          Reply
        </label>
        <textarea
          id={inputId}
          rows={3}
          autoFocus
          placeholder="Leave a reply"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
        />
        {error && (
          <p id={`${inputId}-error`} className="field-error">
            {error}
          </p>
        )}
        <div className="reply-actions">
          <button type="button" className="button button-secondary" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="button button-success" disabled={add.isPending}>
            {add.isPending ? 'Posting…' : 'Reply'}
          </button>
        </div>
      </div>
    </form>
  );
}

function Reply({ comment, findingId, reviewId }: { comment: Comment; findingId: number; reviewId: number }) {
  const { user } = useAuth();
  const { edit, remove } = useCommentMutations(findingId, reviewId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [error, setError] = useState<string>();
  const isMine = user?.id === comment.author.id;

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    const validation = validateBody(draft);
    setError(validation);
    if (validation) return;
    try {
      await edit.mutateAsync({ id: comment.id, body: draft.trim() });
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the reply');
    }
  }

  return (
    <li className="thread-comment">
      <Avatar name={comment.author.displayName} />
      <div className="thread-comment-main">
        <div className="thread-comment-header">
          <strong>{comment.author.displayName}</strong>
          <time dateTime={comment.createdAt}>{formatDateTime(comment.createdAt)}</time>
          {comment.editedAt && <span className="muted">· edited</span>}
          {isMine && !editing && (
            <span className="thread-comment-tools">
              <button type="button" className="link-button" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button
                type="button"
                className="link-button"
                disabled={remove.isPending}
                onClick={() => remove.mutate(comment.id)}
              >
                Delete
              </button>
            </span>
          )}
        </div>
        {editing ? (
          <form onSubmit={handleSave} noValidate className="reply-editor">
            <textarea aria-label="Edit reply" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} />
            {error && <p className="field-error">{error}</p>}
            <div className="reply-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setEditing(false);
                  setDraft(comment.body);
                  setError(undefined);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="button button-success" disabled={edit.isPending}>
                Update
              </button>
            </div>
          </form>
        ) : (
          <p className="thread-comment-body">{comment.body}</p>
        )}
      </div>
    </li>
  );
}
