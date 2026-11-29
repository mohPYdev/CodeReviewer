import type { DB } from '../../db/database.ts';
import type { Logger } from '../../lib/logger.ts';
import { withoutRequestContext } from '../../lib/request-context.ts';
import type { SnippetRepository } from '../snippets/snippet.repository.ts';
import type { FindingRepository } from '../findings/finding.repository.ts';
import { sanitizeFindings } from './finding-validation.ts';
import type { ReviewRepository } from './review.repository.ts';
import { AnalysisError, type ReviewAnalyzer, type ReviewSummary } from './review.types.ts';

export type ReviewWorkerDeps = {
  db: DB;
  reviews: ReviewRepository;
  findings: FindingRepository;
  snippets: SnippetRepository;
  analyzer: ReviewAnalyzer;
  logger: Logger;
  pollIntervalMs: number;
  concurrency: number;
  now?: () => Date;
};

const UNEXPECTED_ERROR = 'Unexpected error while reviewing. Please retry.';

/**
 * Processes queued reviews in the background (FIFO, bounded concurrency).
 * Polls the reviews table, and can be woken immediately via notify().
 */
export class ReviewWorker {
  readonly #deps: ReviewWorkerDeps;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #inFlight = new Set<Promise<void>>();
  #timer?: NodeJS.Timeout;
  #running = false;

  constructor(deps: ReviewWorkerDeps) {
    this.#deps = deps;
    this.#logger = deps.logger.child({ module: 'review-worker' });
    this.#now = deps.now ?? (() => new Date());
  }

  start(): void {
    if (this.#running) return;
    this.recoverOrphaned();
    this.#running = true;
    this.#logger.info(
      { concurrency: this.#deps.concurrency, pollIntervalMs: this.#deps.pollIntervalMs },
      'Review worker started',
    );
    this.#schedule(0);
  }

  /** Wakes the worker now instead of waiting for the next poll. */
  notify(): void {
    if (this.#running) this.#schedule(0);
  }

  /** Stops polling and waits for in-flight reviews to finish. */
  async stop(): Promise<void> {
    this.#running = false;
    clearTimeout(this.#timer);
    await Promise.allSettled(this.#inFlight);
    this.#logger.info('Review worker stopped');
  }

  /** Requeues reviews left in_progress by a crash or restart (single worker process). */
  recoverOrphaned(): number {
    const { db, reviews, snippets } = this.#deps;
    const snippetIds = db.transaction(() => {
      const ids = reviews.requeueInProgress();
      for (const id of ids) snippets.setReviewStatus(id, 'queued');
      return ids;
    })();
    if (snippetIds.length) {
      this.#logger.warn({ count: snippetIds.length }, 'Requeued orphaned in-progress reviews');
    }
    return snippetIds.length;
  }

  /** Processes the queue until it is empty. Used by tests for deterministic runs. */
  async drain(): Promise<void> {
    do {
      this.#fill();
      await Promise.allSettled(this.#inFlight);
    } while (this.#inFlight.size > 0 || this.#hasQueued());
  }

  #schedule(delayMs: number): void {
    clearTimeout(this.#timer);
    // notify() is called while handling an HTTP request; detach so review logs aren't
    // attributed to whichever request happened to wake the worker.
    this.#timer = withoutRequestContext(() => setTimeout(() => this.#tick(), delayMs));
  }

  #tick(): void {
    if (!this.#running) return;
    try {
      this.#fill();
    } catch (err) {
      this.#logger.error({ err }, 'Failed to claim reviews');
    }
    this.#schedule(this.#deps.pollIntervalMs);
  }

  /** Claims reviews until concurrency is saturated or the queue is empty. */
  #fill(): void {
    while (this.#inFlight.size < this.#deps.concurrency) {
      const review = this.#claim();
      if (!review) return;
      const task: Promise<void> = this.#process(review).finally(() => {
        this.#inFlight.delete(task);
        if (this.#running) this.#schedule(0);
      });
      this.#inFlight.add(task);
    }
  }

  #claim(): ReviewSummary | undefined {
    const { db, reviews, snippets } = this.#deps;
    return db.transaction(() => {
      const review = reviews.claimNext(this.#now());
      if (review) snippets.setReviewStatus(review.snippetId, 'in_progress');
      return review;
    })();
  }

  #hasQueued(): boolean {
    return (
      this.#deps.db.prepare("SELECT 1 FROM reviews WHERE status = 'queued' LIMIT 1").get() !==
      undefined
    );
  }

  async #process(review: ReviewSummary): Promise<void> {
    const { db, reviews, findings, snippets, analyzer } = this.#deps;
    const log = this.#logger.child({ reviewId: review.id, snippetId: review.snippetId });
    const startedAt = performance.now();
    log.info('Review started');

    try {
      const snippet = snippets.findById(review.snippetId);
      if (!snippet) throw new Error(`Snippet ${review.snippetId} not found`);

      const result = await analyzer.analyze({
        title: snippet.title,
        language: snippet.language,
        code: snippet.code,
      });
      const { findings: valid, dropped } = sanitizeFindings(result.findings, snippet.lineCount);
      if (dropped > 0) log.warn({ dropped }, 'Dropped findings with invalid line references');

      const durationMs = Math.round(performance.now() - startedAt);
      db.transaction(() => {
        findings.insertMany(review.id, valid);
        reviews.markCompleted(review.id, result.model, this.#now(), {
          ...result.meta,
          durationMs,
          droppedFindings: dropped,
        });
        snippets.setReviewStatus(review.snippetId, 'reviewed');
      })();

      log.info(
        {
          findings: valid.length,
          dropped,
          model: result.model,
          promptVersion: result.meta?.promptVersion,
          inputTokens: result.meta?.inputTokens,
          outputTokens: result.meta?.outputTokens,
          fallbackUsed: result.meta?.fallbackUsed,
          durationMs,
        },
        'Review completed',
      );
    } catch (err) {
      const userMessage = err instanceof AnalysisError ? err.userMessage : UNEXPECTED_ERROR;
      const kind = err instanceof AnalysisError ? err.kind : 'unexpected';
      const durationMs = Math.round(performance.now() - startedAt);
      const meta = err instanceof AnalysisError ? err.meta : undefined;
      try {
        db.transaction(() => {
          reviews.markFailed(review.id, userMessage, this.#now(), { ...meta, durationMs, errorKind: kind });
          snippets.setReviewStatus(review.snippetId, 'failed');
        })();
      } catch (dbErr) {
        log.error({ err: dbErr }, 'Could not record review failure');
      }
      log.error({ err, kind, stopReason: meta?.stopReason, durationMs }, 'Review failed');
    }
  }
}
