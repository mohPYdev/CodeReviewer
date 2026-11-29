import { z } from 'zod';
import { DEFAULT_SCRYPT_PARAMS, type ScryptParams } from './modules/auth/password.ts';
import type { ClaudeEffort } from './modules/reviews/claude/claude-analyzer.ts';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_PATH: z.string().min(1).default('./data/app.db'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  // pretty: human-readable (development). json: one JSON object per line, for log collectors.
  LOG_FORMAT: z.enum(['pretty', 'json']).optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24 * 7),
  COOKIE_SECURE: booleanString.optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().positive().default(15),
  // Empty means "not set": reviews then fail with a clear "not configured" message.
  ANTHROPIC_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  CLAUDE_MODEL: z.string().min(1).default('claude-opus-5-5'),
  CLAUDE_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  CLAUDE_TIMEOUT_SECONDS: z.coerce.number().positive().default(120),
  CLAUDE_MAX_RETRIES: z.coerce.number().int().min(0).default(2),
  REVIEW_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  REVIEW_CONCURRENCY: z.coerce.number().int().positive().default(2),
  // Per-language Semgrep rules generated at image build (see semgrep/split_rules.py).
  SEMGREP_RULES_DIR: z.string().min(1).default('/opt/semgrep-rules'),
  SEMGREP_TIMEOUT_SECONDS: z.coerce.number().positive().default(60),
  // Number of reverse proxies in front of the API (the Vite dev proxy = 1). Only that many
  // X-Forwarded-For hops are trusted, so clients can't spoof their IP past rate limits.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
});

export type Config = {
  env: 'development' | 'test' | 'production';
  port: number;
  databasePath: string;
  logLevel: string;
  logFormat: 'pretty' | 'json';
  session: { ttlMs: number; cookieSecure: boolean };
  authRateLimit: { max: number; windowMs: number };
  passwordHashing: ScryptParams;
  claude: {
    apiKey?: string;
    model: string;
    effort: ClaudeEffort;
    timeoutMs: number;
    maxRetries: number;
  };
  reviewWorker: { pollIntervalMs: number; concurrency: number };
  semgrep: { rulesDir: string; timeoutMs: number };
  trustProxyHops: number;
};

/** Parses and validates environment variables. Fails fast on invalid configuration. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    databasePath: e.DATABASE_PATH,
    logLevel: e.LOG_LEVEL,
    logFormat: e.LOG_FORMAT ?? (e.NODE_ENV === 'development' ? 'pretty' : 'json'),
    session: {
      ttlMs: e.SESSION_TTL_HOURS * 60 * 60 * 1000,
      cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    },
    authRateLimit: {
      max: e.AUTH_RATE_LIMIT_MAX,
      windowMs: e.AUTH_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    },
    passwordHashing: DEFAULT_SCRYPT_PARAMS,
    claude: {
      apiKey: e.ANTHROPIC_API_KEY,
      model: e.CLAUDE_MODEL,
      effort: e.CLAUDE_EFFORT,
      timeoutMs: e.CLAUDE_TIMEOUT_SECONDS * 1000,
      maxRetries: e.CLAUDE_MAX_RETRIES,
    },
    reviewWorker: {
      pollIntervalMs: e.REVIEW_POLL_INTERVAL_MS,
      concurrency: e.REVIEW_CONCURRENCY,
    },
    trustProxyHops: e.TRUST_PROXY_HOPS,
    semgrep: { rulesDir: e.SEMGREP_RULES_DIR, timeoutMs: e.SEMGREP_TIMEOUT_SECONDS * 1000 },
  };
}
