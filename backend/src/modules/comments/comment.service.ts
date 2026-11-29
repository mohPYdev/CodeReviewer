import { Errors } from '../../lib/errors.ts';
import type { Logger } from '../../lib/logger.ts';
import type { AuthUser } from '../auth/auth.types.ts';
import type { FindingRepository } from '../findings/finding.repository.ts';
import type { Comment, CommentRepository } from './comment.repository.ts';

export class CommentService {
  readonly #comments: CommentRepository;
  readonly #findings: FindingRepository;
  readonly #logger: Logger;
  readonly #now: () => Date;

  constructor(deps: {
    comments: CommentRepository;
    findings: FindingRepository;
    logger: Logger;
    now?: () => Date;
  }) {
    this.#comments = deps.comments;
    this.#findings = deps.findings;
    this.#logger = deps.logger.child({ module: 'comments' });
    this.#now = deps.now ?? (() => new Date());
  }

  list(findingId: number): Comment[] {
    this.#requireFinding(findingId);
    return this.#comments.listByFinding(findingId);
  }

  /** Any authenticated user can join a finding's discussion. */
  create(findingId: number, body: string, user: AuthUser): Comment {
    this.#requireFinding(findingId);
    const id = this.#comments.create(findingId, user.id, body);
    this.#logger.info({ commentId: id, findingId }, 'Comment created');
    return this.#comments.findById(id) as Comment;
  }

  update(commentId: number, body: string, user: AuthUser): Comment {
    const comment = this.#requireOwnComment(commentId, user);
    this.#comments.updateBody(commentId, body, this.#now());
    this.#logger.info({ commentId, findingId: comment.findingId }, 'Comment edited');
    return this.#comments.findById(commentId) as Comment;
  }

  delete(commentId: number, user: AuthUser): void {
    const comment = this.#requireOwnComment(commentId, user);
    this.#comments.delete(commentId);
    this.#logger.info({ commentId, findingId: comment.findingId }, 'Comment deleted');
  }

  #requireFinding(findingId: number): void {
    if (!this.#findings.findById(findingId)) throw Errors.notFound('Finding not found');
  }

  #requireOwnComment(commentId: number, user: AuthUser): Comment {
    const comment = this.#comments.findById(commentId);
    if (!comment) throw Errors.notFound('Comment not found');
    if (comment.author.id !== user.id) {
      throw Errors.forbidden('Only the author can change this comment');
    }
    return comment;
  }
}
