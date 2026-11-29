import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.ts';
import type { ReviewService } from './review.service.ts';

const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

type ReviewRouterDeps = { reviewService: ReviewService; requireAuth: RequestHandler };

/** Mounted at /api. */
export function createReviewRouter({ reviewService, requireAuth }: ReviewRouterDeps): Router {
  const router = Router();

  // Polled by the UI until status is completed or failed.
  router.get('/reviews/:id', requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(reviewService.get(id));
  });

  router.post('/snippets/:id/reviews', requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const review = reviewService.requestReview(id, req.user as AuthUser);
    res.status(202).location(`/api/reviews/${review.id}`).json({ review });
  });

  return router;
}
