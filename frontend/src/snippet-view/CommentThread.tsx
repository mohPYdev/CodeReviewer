import { useId, useState, type FormEvent } from 'react';
import type { Comment } from '../api/reviews.ts';
import { useAuth } from '../auth/auth-context.ts';
import { formatDateTime } from '../snippets/display.ts';
import { useCommentMutations, useComments } from './hooks.ts';

export const MAX_COMMENT_LENGTH = 5000;

function validateBody(body: string): string | undefined {
  if (!body.trim()) return 'Write a comment first';
  if (body.length > MAX_COMMENT_LENGTH) return `Comments must be at most ${MAX_COMMENT_LENGTH} characters`;
  return undefined;
}

/** Discussion for one finding. Comments render as plain text (React escapes them). */
export function CommentThread({ findingId, reviewId }: { findingId: number; reviewId: number }) {
  const comments = useComments(findingId);
  const { add } = useCommentMutations(findingId, reviewId);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();
  const inputId = useId();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validation = validateBody(draft);
    setError(validation);
    if (validation) return;
    try {
      await add.mutateAsync(draft.trim());
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the comment');
    }
  }

  return (
    <div className="comment-thread">
      {comments.isPending ? (
        <p aria-busy="true">Loading comments…</p>
      ) : comments.isError ? (
        <p role="alert" className="form-error">
          Could not load comments.
        </p>
      ) : comments.data.length === 0 ? (
        <p className="muted">No comments yet. Start the discussion.</p>
      ) : (
        <ol className="comments" aria-label="Comments">
          {comments.data.map((comment) => (
            <CommentItem key={comment.id} comment={comment} findingId={findingId} reviewId={reviewId} />
          ))}
        </ol>
      )}

      <form className="comment-form" onSubmit={handleSubmit} noValidate>
        <label htmlFor={inputId}>Add a comment</label>
        <textarea
          id={inputId}
          rows={2}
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
        <button type="submit" className="button" disabled={add.isPending}>
          {add.isPending ? 'Posting…' : 'Post comment'}
        </button>
      </form>
    </div>
  );
}

function CommentItem({ comment, findingId, reviewId }: { comment: Comment; findingId: number; reviewId: number }) {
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
      setError(err instanceof Error ? err.message : 'Could not save the comment');
    }
  }

  return (
    <li className="comment">
      <div className="comment-meta">
        <strong>{comment.author.displayName}</strong>
        <time dateTime={comment.createdAt}>{formatDateTime(comment.createdAt)}</time>
        {comment.editedAt && <span className="muted">(edited)</span>}
      </div>
      {editing ? (
        <form onSubmit={handleSave} noValidate className="comment-edit">
          <textarea
            aria-label="Edit comment"
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {error && <p className="field-error">{error}</p>}
          <div className="comment-actions">
            <button type="submit" className="button" disabled={edit.isPending}>
              Save
            </button>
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
          </div>
        </form>
      ) : (
        <>
          <p className="comment-body">{comment.body}</p>
          {isMine && (
            <div className="comment-actions">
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
            </div>
          )}
        </>
      )}
    </li>
  );
}
