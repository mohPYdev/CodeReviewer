import { apiRequest } from './client.ts';
import type { ReviewSummary } from './snippets.ts';

export type Severity = 'critical' | 'warning' | 'info';
export type Category = 'bug' | 'security' | 'performance' | 'style';
export type Resolution = 'open' | 'accepted' | 'dismissed';
export type FindingSource = 'claude' | 'semgrep';
export type AiVerdict = 'confirmed' | 'false_positive';

export type Finding = {
  id: number;
  reviewId: number;
  lineStart: number;
  lineEnd: number;
  severity: Severity;
  category: Category;
  description: string;
  suggestedFix: string | null;
  resolution: Resolution;
  resolvedBy: number | null;
  resolvedAt: string | null;
  resolvedByName: string | null;
  createdAt: string;
  commentCount: number;
  /** Raised by Claude's own review, or by Semgrep (and then judged by Claude). */
  source: FindingSource;
  ruleId: string | null;
  aiVerdict: AiVerdict | null;
  aiVerdictReason: string | null;
};

export type ReviewWithFindings = { review: ReviewSummary; findings: Finding[] };

export type Comment = {
  id: number;
  findingId: number;
  body: string;
  author: { id: number; displayName: string };
  createdAt: string;
  editedAt: string | null;
};

export const reviewKeys = {
  detail: (id: number) => ['reviews', id] as const,
};

export const commentKeys = {
  list: (findingId: number) => ['comments', findingId] as const,
};

export function getReview(id: number, signal?: AbortSignal): Promise<ReviewWithFindings> {
  return apiRequest<ReviewWithFindings>(`/reviews/${id}`, { signal });
}

export async function requestReview(snippetId: number): Promise<ReviewSummary> {
  const { review } = await apiRequest<{ review: ReviewSummary }>(`/snippets/${snippetId}/reviews`, {
    method: 'POST',
  });
  return review;
}

export async function resolveFinding(id: number, resolution: Resolution): Promise<Finding> {
  const { finding } = await apiRequest<{ finding: Finding }>(`/findings/${id}`, {
    method: 'PATCH',
    body: { resolution },
  });
  return finding;
}

export async function listComments(findingId: number, signal?: AbortSignal): Promise<Comment[]> {
  const { comments } = await apiRequest<{ comments: Comment[] }>(`/findings/${findingId}/comments`, {
    signal,
  });
  return comments;
}

export async function addComment(findingId: number, body: string): Promise<Comment> {
  const { comment } = await apiRequest<{ comment: Comment }>(`/findings/${findingId}/comments`, {
    method: 'POST',
    body: { body },
  });
  return comment;
}

export async function editComment(id: number, body: string): Promise<Comment> {
  const { comment } = await apiRequest<{ comment: Comment }>(`/comments/${id}`, {
    method: 'PATCH',
    body: { body },
  });
  return comment;
}

export function deleteComment(id: number): Promise<void> {
  return apiRequest<void>(`/comments/${id}`, { method: 'DELETE' });
}
