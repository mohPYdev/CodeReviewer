import type { SnippetFilters, SnippetPage, SnippetReviewStatus, SnippetState } from '../api/snippets.ts';
import { SNIPPET_STATUSES, isPending } from './display.ts';

export const PAGE_SIZE = 20;
export const PENDING_POLL_INTERVAL_MS = 3000;

export type DashboardFilters = {
  language?: string;
  status?: SnippetReviewStatus;
  state?: SnippetState;
  mine: boolean;
  page: number;
};

/** Filters live in the URL so views survive reloads and can be shared. Invalid values are ignored. */
export function parseFilters(params: URLSearchParams): DashboardFilters {
  const status = params.get('status');
  const state = params.get('state');
  const page = Number(params.get('page'));
  return {
    language: params.get('language') || undefined,
    status: SNIPPET_STATUSES.includes(status as SnippetReviewStatus)
      ? (status as SnippetReviewStatus)
      : undefined,
    state: state === 'open' || state === 'closed' ? state : undefined,
    mine: params.get('mine') === '1',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

export function toSearchParams(filters: DashboardFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.language) params.set('language', filters.language);
  if (filters.status) params.set('status', filters.status);
  if (filters.state) params.set('state', filters.state);
  if (filters.mine) params.set('mine', '1');
  if (filters.page > 1) params.set('page', String(filters.page));
  return params;
}

export function toApiFilters(filters: DashboardFilters): SnippetFilters {
  return {
    language: filters.language,
    status: filters.status,
    state: filters.state,
    mine: filters.mine || undefined,
    limit: PAGE_SIZE,
    offset: (filters.page - 1) * PAGE_SIZE,
  };
}

/** Poll while any listed review is still running; stop once everything has settled. */
export function pendingPollInterval(page: SnippetPage | undefined): number | false {
  return page?.snippets.some((s) => isPending(s.reviewStatus)) ? PENDING_POLL_INTERVAL_MS : false;
}
