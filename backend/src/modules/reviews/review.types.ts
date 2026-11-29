export const REVIEW_STATUSES = ['queued', 'in_progress', 'completed', 'failed'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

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
};
