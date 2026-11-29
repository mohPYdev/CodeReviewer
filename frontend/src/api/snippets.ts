import { apiRequest } from './client.ts';

export type SnippetReviewStatus = 'queued' | 'in_progress' | 'reviewed' | 'failed';
export type ReviewStatus = 'queued' | 'in_progress' | 'completed' | 'failed';
/** Closed once every finding of the latest completed review is accepted or dismissed. */
export type SnippetState = 'open' | 'closed';

export type SnippetSummary = {
  id: number;
  title: string;
  language: string;
  lineCount: number;
  reviewStatus: SnippetReviewStatus;
  state: SnippetState;
  openFindingCount: number;
  createdAt: string;
  owner: { id: number; displayName: string };
};

export type ReviewSummary = {
  id: number;
  snippetId: number;
  requestedBy: number;
  status: ReviewStatus;
  model: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  /** Null until the review has run. */
  run?: ReviewRunDetails | null;
};

export type ReviewRunDetails = {
  promptVersion: string | null;
  durationMs: number;
  /** Set when Claude failed and the review completed with static analysis only. */
  aiError: string | null;
  staticAnalysis: {
    status: 'ok' | 'skipped' | 'failed';
    tool: string | null;
    version: string | null;
    durationMs: number | null;
    resultCount: number | null;
  } | null;
};

export type SnippetDetail = SnippetSummary & {
  code: string;
  latestReview: ReviewSummary | null;
};

export type SnippetFilters = {
  language?: string;
  status?: SnippetReviewStatus;
  state?: SnippetState;
  mine?: boolean;
  limit: number;
  offset: number;
};

export type SnippetPage = {
  snippets: SnippetSummary[];
  total: number;
  limit: number;
  offset: number;
};

export type CreateSnippetInput = { title: string; language: string; code: string };

/** Query keys in one place so mutations can invalidate precisely. */
export const snippetKeys = {
  all: ['snippets'] as const,
  list: (filters: SnippetFilters) => ['snippets', 'list', filters] as const,
  detail: (id: number) => ['snippets', 'detail', id] as const,
  languages: ['snippets', 'languages'] as const,
};

export function listSnippets(filters: SnippetFilters, signal?: AbortSignal): Promise<SnippetPage> {
  const params = new URLSearchParams({ limit: String(filters.limit), offset: String(filters.offset) });
  if (filters.language) params.set('language', filters.language);
  if (filters.status) params.set('status', filters.status);
  if (filters.state) params.set('state', filters.state);
  if (filters.mine) params.set('mine', 'true');
  return apiRequest<SnippetPage>(`/snippets?${params}`, { signal });
}

export async function getSnippet(id: number, signal?: AbortSignal): Promise<SnippetDetail> {
  const { snippet } = await apiRequest<{ snippet: SnippetDetail }>(`/snippets/${id}`, { signal });
  return snippet;
}

export async function getLanguages(signal?: AbortSignal): Promise<string[]> {
  const { languages } = await apiRequest<{ languages: string[] }>('/snippets/languages', { signal });
  return languages;
}

export async function createSnippet(input: CreateSnippetInput): Promise<SnippetDetail> {
  const { snippet } = await apiRequest<{ snippet: SnippetDetail }>('/snippets', {
    method: 'POST',
    body: input,
  });
  return snippet;
}
