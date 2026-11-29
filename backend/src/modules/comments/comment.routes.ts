import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.ts';
import type { CommentService } from './comment.service.ts';

export const MAX_COMMENT_LENGTH = 5_000;

const idParamSchema = z.object({ id: z.coerce.number().int().positive() });
// Plain text: stored as written (trimmed) and rendered as text by the UI, never as HTML.
const commentBodySchema = z.object({
  body: z.string().trim().min(1).max(MAX_COMMENT_LENGTH),
});

/** Mounted at /api. */
export function createCommentRouter(deps: {
  commentService: CommentService;
  requireAuth: RequestHandler;
}): Router {
  const { commentService, requireAuth } = deps;
  const router = Router();

  router.get('/findings/:id/comments', requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json({ comments: commentService.list(id) });
  });

  router.post('/findings/:id/comments', requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { body } = commentBodySchema.parse(req.body);
    res.status(201).json({ comment: commentService.create(id, body, req.user as AuthUser) });
  });

  router.patch('/comments/:id', requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { body } = commentBodySchema.parse(req.body);
    res.json({ comment: commentService.update(id, body, req.user as AuthUser) });
  });

  router.delete('/comments/:id', requireAuth, (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    commentService.delete(id, req.user as AuthUser);
    res.status(204).end();
  });

  return router;
}
