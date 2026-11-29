type Level = 'debug' | 'info' | 'warn' | 'error';
type Context = Record<string, unknown>;

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Verbose in development, errors only in production builds, silent in tests.
const threshold = import.meta.env.MODE === 'test' ? Infinity : import.meta.env.DEV ? 10 : 40;

function log(level: Level, message: string, context?: Context): void {
  if (LEVELS[level] < threshold) return;
  const method = level === 'debug' ? 'log' : level;
  console[method](`[${level}] ${message}`, context ?? '');
}

/**
 * Minimal client logger. API failures include the backend's request id so a UI error can be
 * matched to the server log line. A real deployment would forward errors to a collector.
 */
export const logger = {
  debug: (message: string, context?: Context) => log('debug', message, context),
  info: (message: string, context?: Context) => log('info', message, context),
  warn: (message: string, context?: Context) => log('warn', message, context),
  error: (message: string, context?: Context) => log('error', message, context),
};
