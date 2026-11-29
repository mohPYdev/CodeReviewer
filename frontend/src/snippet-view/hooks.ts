import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  addComment,
  commentKeys,
  deleteComment,
  editComment,
  getReview,
  listComments,
  requestReview,
  resolveFinding,
  reviewKeys,
  type ReviewWithFindings,
  type Resolution,
} from '../api/reviews.ts';
import { getSnippet, snippetKeys, type ReviewStatus } from '../api/snippets.ts';
import { logger } from '../lib/logger.ts';

export const REVIEW_POLL_INTERVAL_MS = 2000;

export function isReviewPending(status: ReviewStatus | undefined): boolean {
  return status === 'queued' || status === 'in_progress';
}

/** Poll while the review is queued or running; stop once it completes or fails. */
export function reviewPollInterval(data: ReviewWithFindings | undefined): number | false {
  return isReviewPending(data?.review.status) ? REVIEW_POLL_INTERVAL_MS : false;
}

export function useSnippet(id: number) {
  return useQuery({
    queryKey: snippetKeys.detail(id),
    queryFn: ({ signal }) => getSnippet(id, signal),
    enabled: Number.isInteger(id) && id > 0,
  });
}

export function useReview(reviewId: number | undefined, snippetId: number) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: reviewKeys.detail(reviewId ?? 0),
    queryFn: ({ signal }) => getReview(reviewId as number, signal),
    enabled: reviewId !== undefined,
    refetchInterval: (q) => reviewPollInterval(q.state.data),
  });

  // When a review finishes, the snippet's status (and the dashboard) are stale.
  const status = query.data?.review.status;
  useEffect(() => {
    if (status === 'completed' || status === 'failed') {
      void queryClient.invalidateQueries({ queryKey: snippetKeys.detail(snippetId) });
      void queryClient.invalidateQueries({ queryKey: ['snippets', 'list'] });
    }
  }, [status, snippetId, queryClient]);

  return query;
}

export function useRequestReview(snippetId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => requestReview(snippetId),
    onSuccess: (review) => {
      logger.info('Review requested', { snippetId, reviewId: review.id });
      void queryClient.invalidateQueries({ queryKey: snippetKeys.all });
    },
  });
}

export function useResolveFinding(reviewId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, resolution }: { id: number; resolution: Resolution }) =>
      resolveFinding(id, resolution),
    onSuccess: (finding) => {
      // The snippet's open/closed state and open-finding count may have changed.
      void queryClient.invalidateQueries({ queryKey: snippetKeys.all });
      queryClient.setQueryData<ReviewWithFindings>(reviewKeys.detail(reviewId), (current) =>
        current && {
          ...current,
          findings: current.findings.map((f) => (f.id === finding.id ? finding : f)),
        },
      );
    },
  });
}

/** Only fetched for threads that have replies, avoiding one request per empty thread. */
export function useComments(findingId: number, enabled: boolean) {
  return useQuery({
    queryKey: commentKeys.list(findingId),
    queryFn: ({ signal }) => listComments(findingId, signal),
    enabled,
  });
}

/** Comment mutations refresh the thread and the finding's comment count. */
export function useCommentMutations(findingId: number, reviewId: number) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: commentKeys.list(findingId) });
    void queryClient.invalidateQueries({ queryKey: reviewKeys.detail(reviewId) });
  };
  return {
    add: useMutation({ mutationFn: (body: string) => addComment(findingId, body), onSuccess: refresh }),
    edit: useMutation({
      mutationFn: ({ id, body }: { id: number; body: string }) => editComment(id, body),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: number) => deleteComment(id), onSuccess: refresh }),
  };
}
