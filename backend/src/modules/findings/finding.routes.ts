import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.ts';
import { FINDING_RESOLUTIONS } from '../reviews/review.types.ts';
import type { FindingService } from './finding.service.ts';

const idParamSchema = z.object({ id: z.coerce.number().int().positive() });
const resolveSchema = z.object({ resolution: z.enum(FINDING_RESOLUTIONS) });

/** Mounted at /api/findings. */
export function createFindingRouter(deps: {
  findingService: FindingService;
  requireAuth: RequestHandler;
}): Router {
  const router = Router();

  router.patch('/:id', deps.requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { resolution } = resolveSchema.parse(req.body);
    res.json({ finding: deps.findingService.resolve(id, resolution, req.user as AuthUser) });
  });

  return router;
}
