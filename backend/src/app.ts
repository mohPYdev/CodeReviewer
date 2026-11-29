import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import type { Config } from './config.ts';
import type { DB } from './db/database.ts';
import type { Logger } from './lib/logger.ts';
import { requestContextMiddleware } from './lib/request-context.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { createRequireAuth } from './middleware/require-auth.ts';
import { AuthRepository } from './modules/auth/auth.repository.ts';
import { createAuthRouter } from './modules/auth/auth.routes.ts';
import { AuthService } from './modules/auth/auth.service.ts';
import { CommentRepository } from './modules/comments/comment.repository.ts';
import { createCommentRouter } from './modules/comments/comment.routes.ts';
import { CommentService } from './modules/comments/comment.service.ts';
import { FindingRepository } from './modules/findings/finding.repository.ts';
import { createFindingRouter } from './modules/findings/finding.routes.ts';
import { FindingService } from './modules/findings/finding.service.ts';
import { ReviewRepository } from './modules/reviews/review.repository.ts';
import { createReviewRouter } from './modules/reviews/review.routes.ts';
import { ReviewService } from './modules/reviews/review.service.ts';
import { SnippetRepository } from './modules/snippets/snippet.repository.ts';
import { createSnippetRouter } from './modules/snippets/snippet.routes.ts';
import { SnippetService } from './modules/snippets/snippet.service.ts';

export type AppDeps = {
  config: Config;
  db: DB;
  logger: Logger;
  /** Notified when a review is queued (wired to the review worker). */
  onReviewQueued?: (reviewId: number) => void;
};

const REQUEST_ID_PATTERN = /^[\w-]{1,64}$/;

/** Builds the Express app from injected dependencies so tests can supply their own. */
export function createApp({ config, db, logger, onReviewQueued }: AppDeps): express.Express {
  const authService = new AuthService({
    repository: new AuthRepository(db),
    logger,
    sessionTtlMs: config.session.ttlMs,
    scryptParams: config.passwordHashing,
  });
  const requireAuth = createRequireAuth(authService);
  const snippets = new SnippetRepository(db);
  const reviews = new ReviewRepository(db);
  const findings = new FindingRepository(db);
  const snippetService = new SnippetService({ db, snippets, reviews, logger, onReviewQueued });
  const reviewService = new ReviewService({
    db,
    snippets,
    reviews,
    findings,
    logger,
    onReviewQueued,
  });
  const findingService = new FindingService({ findings, logger });
  const commentService = new CommentService({
    comments: new CommentRepository(db),
    findings,
    logger,
  });

  const app = express();

  // Trust exactly the configured number of proxy hops for the client IP (req.ip).
  app.set('trust proxy', config.trustProxyHops);
  app.use(helmet());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      // Keep request logs compact; headers (and their secrets) are not logged.
      serializers: {
        // Express's req.ip honours 'trust proxy' (X-Forwarded-For); remoteAddress is the proxy.
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: req.url,
          ip: (req.raw as { ip?: string }).ip ?? req.remoteAddress,
        }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customProps: (_req, res) =>
        res.locals?.errorCode ? { errorCode: res.locals.errorCode } : {},
    }),
  );
  app.use(requestContextMiddleware);
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', createAuthRouter({ authService, requireAuth, config }));
  app.use('/api/snippets', createSnippetRouter({ snippetService, requireAuth }));
  app.use('/api', createReviewRouter({ reviewService, requireAuth }));
  app.use('/api/findings', createFindingRouter({ findingService, requireAuth }));
  app.use('/api', createCommentRouter({ commentService, requireAuth }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
