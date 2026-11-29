import type { SnippetReviewStatus } from '../api/snippets.ts';

const LANGUAGE_LABELS: Record<string, string> = {
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  kotlin: 'Kotlin',
  php: 'PHP',
  python: 'Python',
  ruby: 'Ruby',
  rust: 'Rust',
  shell: 'Shell',
  sql: 'SQL',
  swift: 'Swift',
  typescript: 'TypeScript',
};

/** Human-readable name; unknown ids (added server-side later) fall back to the id. */
export function languageLabel(language: string): string {
  return LANGUAGE_LABELS[language] ?? language;
}

/** Wording from the requirements: not yet reviewed / review in progress / reviewed. */
export const STATUS_LABELS: Record<SnippetReviewStatus, string> = {
  queued: 'Not yet reviewed',
  in_progress: 'Review in progress',
  reviewed: 'Reviewed',
  failed: 'Review failed',
};

export const SNIPPET_STATUSES = Object.keys(STATUS_LABELS) as SnippetReviewStatus[];

/** A review is still running somewhere, so the data will change soon. */
export function isPending(status: SnippetReviewStatus): boolean {
  return status === 'queued' || status === 'in_progress';
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function formatDateTime(iso: string): string {
  return dateFormat.format(new Date(iso));
}
