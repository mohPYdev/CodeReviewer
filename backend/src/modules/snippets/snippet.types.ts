import type { ReviewSummary } from '../reviews/review.types.ts';

/** Languages offered for snippets (also drives syntax highlighting in the UI). */
export const SUPPORTED_LANGUAGES = [
  'c',
  'cpp',
  'csharp',
  'css',
  'go',
  'html',
  'java',
  'javascript',
  'kotlin',
  'php',
  'python',
  'ruby',
  'rust',
  'shell',
  'sql',
  'swift',
  'typescript',
] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

export const SNIPPET_REVIEW_STATUSES = ['queued', 'in_progress', 'reviewed', 'failed'] as const;
export type SnippetReviewStatus = (typeof SNIPPET_REVIEW_STATUSES)[number];

/**
 * Triage state, like a GitHub issue: 'closed' once the latest review has completed and every
 * finding is accepted or dismissed (including reviews with no findings); otherwise 'open'.
 */
export const SNIPPET_STATES = ['open', 'closed'] as const;
export type SnippetState = (typeof SNIPPET_STATES)[number];

export type SnippetSummary = {
  id: number;
  title: string;
  language: Language;
  lineCount: number;
  reviewStatus: SnippetReviewStatus;
  state: SnippetState;
  /** Findings of the latest review still awaiting accept/dismiss. */
  openFindingCount: number;
  createdAt: string;
  owner: { id: number; displayName: string };
};

export type SnippetDetail = SnippetSummary & {
  code: string;
  latestReview: ReviewSummary | null;
};

export type SnippetFilters = {
  language?: Language;
  status?: SnippetReviewStatus;
  state?: SnippetState;
  ownerId?: number;
  limit: number;
  offset: number;
};
