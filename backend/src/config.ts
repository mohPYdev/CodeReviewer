import { z } from 'zod';
import { DEFAULT_SCRYPT_PARAMS, type ScryptParams } from './modules/auth/password.ts';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_PATH: z.string().min(1).default('./data/app.db'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(24 * 7),
  COOKIE_SECURE: booleanString.optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().positive().default(15),
});

export type Config = {
  env: 'development' | 'test' | 'production';
  port: number;
  databasePath: string;
  logLevel: string;
  session: { ttlMs: number; cookieSecure: boolean };
  authRateLimit: { max: number; windowMs: number };
  passwordHashing: ScryptParams;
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
    session: {
      ttlMs: e.SESSION_TTL_HOURS * 60 * 60 * 1000,
      cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    },
    authRateLimit: {
      max: e.AUTH_RATE_LIMIT_MAX,
      windowMs: e.AUTH_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    },
    passwordHashing: DEFAULT_SCRYPT_PARAMS,
  };
}
