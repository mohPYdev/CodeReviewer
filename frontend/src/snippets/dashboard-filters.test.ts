import { describe, expect, it } from 'vitest';
import type { SnippetPage, SnippetReviewStatus } from '../api/snippets.ts';
import {
  PENDING_POLL_INTERVAL_MS,
  parseFilters,
  pendingPollInterval,
  toApiFilters,
  toSearchParams,
} from './dashboard-filters.ts';

describe('dashboard filters', () => {
  it('round-trips through the URL', () => {
    const filters = { language: 'go', status: 'reviewed' as const, state: 'closed' as const, mine: true, page: 3 };
    expect(parseFilters(toSearchParams(filters))).toEqual(filters);
  });

  it('ignores invalid URL values', () => {
    expect(parseFilters(new URLSearchParams('status=bogus&state=maybe&page=-4&mine=yes'))).toEqual({
      language: undefined,
      status: undefined,
      state: undefined,
      mine: false,
      page: 1,
    });
  });

  it('keeps default values out of the URL', () => {
    expect(toSearchParams({ mine: false, page: 1 }).toString()).toBe('');
  });

  it('converts pages to API offsets', () => {
    expect(toApiFilters({ mine: false, page: 3 })).toMatchObject({ limit: 20, offset: 40 });
  });
});

describe('pendingPollInterval', () => {
  const page = (...statuses: SnippetReviewStatus[]): SnippetPage => ({
    total: statuses.length,
    limit: 20,
    offset: 0,
    snippets: statuses.map((reviewStatus, i) => ({
      id: i,
      title: 't',
      language: 'go',
      lineCount: 1,
      reviewStatus,
      state: 'open',
      openFindingCount: 0,
      createdAt: '',
      owner: { id: 1, displayName: 'A' },
    })),
  });

  it('polls while any review is queued or in progress', () => {
    expect(pendingPollInterval(page('reviewed', 'queued'))).toBe(PENDING_POLL_INTERVAL_MS);
    expect(pendingPollInterval(page('in_progress'))).toBe(PENDING_POLL_INTERVAL_MS);
  });

  it('stops polling once everything has settled', () => {
    expect(pendingPollInterval(page('reviewed', 'failed'))).toBe(false);
    expect(pendingPollInterval(undefined)).toBe(false);
  });
});
