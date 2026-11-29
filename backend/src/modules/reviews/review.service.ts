import type { DB } from '../../db/database.ts';
import { Errors } from '../../lib/errors.ts';
import type { Logger } from '../../lib/logger.ts';
import type { AuthUser } from '../auth/auth.types.ts';
import type { SnippetRepository } from '../snippets/snippet.repository.ts';
import type { FindingRepository } from '../findings/finding.repository.ts';
import type { ReviewRepository } from './review.repository.ts';
import type { Finding, ReviewSummary } from './review.types.ts';

export type ReviewServiceDeps = {
  db: DB;
  reviews: ReviewRepository;
  findings: FindingRepository;
  snippets: SnippetRepository;
  logger: Logger;
  onReviewQueued?: (reviewId: number) => void;
};

export class ReviewService {
  readonly #deps: ReviewServiceDeps;
  readonly #logger: Logger;

  constructor(deps: ReviewServiceDeps) {
    this.#deps = deps;
    this.#logger = deps.logger.child({ module: 'reviews' });
  }

  get(id: number): { review: ReviewSummary; findings: Finding[] } {
    const review = this.#deps.reviews.findById(id);
    if (!review) throw Errors.notFound('Review not found');
    return { review, findings: this.#deps.findings.listByReview(id) };
  }

  /** Re-runs a review. Owner only; rejected while another review is queued or running. */
  requestReview(snippetId: number, user: AuthUser): ReviewSummary {
    const { db, reviews, snippets } = this.#deps;
    const snippet = snippets.findById(snippetId);
    if (!snippet) throw Errors.notFound('Snippet not found');
    if (snippet.owner.id !== user.id) {
      throw Errors.forbidden('Only the snippet owner can request a review');
    }

    // Check and insert in one transaction; a partial unique index also enforces the invariant.
    const review = db.transaction(() => {
      if (reviews.hasActiveReview(snippetId)) {
        throw Errors.conflict('A review is already queued or in progress for this snippet');
      }
      const created = reviews.createQueued(snippetId, user.id);
      snippets.setReviewStatus(snippetId, 'queued');
      return created;
    })();

    this.#logger.info({ snippetId, reviewId: review.id }, 'Review re-requested');
    this.#deps.onReviewQueued?.(review.id);
    return review;
  }
}
