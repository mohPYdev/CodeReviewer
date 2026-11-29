import { pino, stdTimeFunctions, type DestinationStream, type Logger } from 'pino';
import { getRequestContext } from './request-context.ts';

export type { Logger };

/** Paths that are never written to logs. */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  // Top-level and one level deep (pino paths don't recurse).
  'password',
  'passwordHash',
  'token',
  'apiKey',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.apiKey',
];

export function createLogger(
  options: { level: string; pretty?: boolean },
  destination?: DestinationStream,
): Logger {
  const base = {
    level: options.level,
    // Collector-friendly JSON: "level":"info" (not 30) and ISO-8601 timestamps.
    formatters: { level: (label: string) => ({ level: label }) },
    timestamp: stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    // Tag every line logged during a request (including from services) with reqId/userId.
    mixin: () => ({ ...getRequestContext() }),
  };
  if (destination) return pino(base, destination);
  if (options.pretty) {
    return pino({ ...base, transport: { target: 'pino-pretty', options: { singleLine: true } } });
  }
  return pino(base);
}
