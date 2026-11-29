import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { migrate, openDatabase } from './db/database.ts';
import { createLogger } from './lib/logger.ts';
import { ClaudeReviewAnalyzer } from './modules/reviews/claude/claude-analyzer.ts';
import { FindingRepository } from './modules/findings/finding.repository.ts';
import { ReviewRepository } from './modules/reviews/review.repository.ts';
import { ReviewWorker } from './modules/reviews/review-worker.ts';
import { SemgrepAnalyzer } from './modules/reviews/static/semgrep-analyzer.ts';
import { SnippetRepository } from './modules/snippets/snippet.repository.ts';

const config = loadConfig();
const logger = createLogger({ level: config.logLevel, pretty: config.logFormat === 'pretty' });

const db = openDatabase(config.databasePath);
migrate(db, logger);

if (!config.claude.apiKey) {
  logger.warn('ANTHROPIC_API_KEY is not set: reviews will fail until it is configured');
}

const worker = new ReviewWorker({
  db,
  reviews: new ReviewRepository(db),
  findings: new FindingRepository(db),
  snippets: new SnippetRepository(db),
  analyzer: new ClaudeReviewAnalyzer({ ...config.claude, logger }),
  staticAnalyzer: new SemgrepAnalyzer({ logger, ...config.semgrep }),
  logger,
  ...config.reviewWorker,
});

const app = createApp({ config, db, logger, onReviewQueued: () => worker.notify() });
const server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.env, model: config.claude.model }, 'API listening');
  worker.start();
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down');
  server.close();
  // In-flight reviews that don't finish are requeued on next start.
  await Promise.race([worker.stop(), new Promise((resolve) => setTimeout(resolve, 10_000))]);
  db.close();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  process.exit(1);
});
