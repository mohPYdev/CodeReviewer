import type { DB } from '../../db/database.ts';
import { Errors } from '../../lib/errors.ts';
import type { Logger } from '../../lib/logger.ts';
import type { ReviewRepository } from '../reviews/review.repository.ts';
import type { CreateSnippetInput } from './snippet.schemas.ts';
import type { SnippetRepository } from './snippet.repository.ts';
import type { SnippetDetail, SnippetFilters, SnippetSummary } from './snippet.types.ts';

export type SnippetServiceDeps = {
  db: DB;
  snippets: SnippetRepository;
  reviews: ReviewRepository;
  logger: Logger;
  /** Called after a review is queued, e.g. to wake the review worker. */
  onReviewQueued?: (reviewId: number) => void;
};

export class SnippetService {
  readonly #db: DB;
  readonly #snippets: SnippetRepository;
  readonly #reviews: ReviewRepository;
  readonly #logger: Logger;
  readonly #onReviewQueued: (reviewId: number) => void;

  constructor(deps: SnippetServiceDeps) {
    this.#db = deps.db;
    this.#snippets = deps.snippets;
    this.#reviews = deps.reviews;
    this.#logger = deps.logger.child({ module: 'snippets' });
    this.#onReviewQueued = deps.onReviewQueued ?? (() => {});
  }

  /** Creates the snippet and queues its review atomically: no snippet exists without a review. */
  create(ownerId: number, input: CreateSnippetInput): SnippetDetail {
    const { snippetId, reviewId } = this.#db.transaction(() => {
      const snippetId = this.#snippets.create({
        ownerId,
        title: input.title,
        language: input.language,
        code: input.code,
        lineCount: input.code.split('\n').length,
      });
      const review = this.#reviews.createQueued(snippetId, ownerId);
      return { snippetId, reviewId: review.id };
    })();

    this.#logger.info({ snippetId, reviewId, language: input.language }, 'Snippet created, review queued');
    this.#onReviewQueued(reviewId);
    return this.get(snippetId);
  }

  get(id: number): SnippetDetail {
    const snippet = this.#snippets.findById(id);
    if (!snippet) throw Errors.notFound('Snippet not found');
    return { ...snippet, latestReview: this.#reviews.findLatestBySnippet(id) ?? null };
  }

  list(filters: SnippetFilters): { items: SnippetSummary[]; total: number } {
    return this.#snippets.list(filters);
  }
}
