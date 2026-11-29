import { Router, type RequestHandler } from 'express';
import type { AuthUser } from '../auth/auth.types.ts';
import {
  createSnippetSchema,
  listSnippetsQuerySchema,
  snippetIdParamSchema,
} from './snippet.schemas.ts';
import type { SnippetService } from './snippet.service.ts';
import { SUPPORTED_LANGUAGES } from './snippet.types.ts';

type SnippetRouterDeps = {
  snippetService: SnippetService;
  requireAuth: RequestHandler;
};

export function createSnippetRouter({ snippetService, requireAuth }: SnippetRouterDeps): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/languages', (_req, res) => {
    res.json({ languages: SUPPORTED_LANGUAGES });
  });

  router.get('/', (req, res) => {
    const { mine, ...query } = listSnippetsQuerySchema.parse(req.query);
    const user = req.user as AuthUser;
    const { items, total } = snippetService.list({
      ...query,
      ownerId: mine ? user.id : undefined,
    });
    res.json({ snippets: items, total, limit: query.limit, offset: query.offset });
  });

  router.post('/', (req, res) => {
    const input = createSnippetSchema.parse(req.body);
    const snippet = snippetService.create((req.user as AuthUser).id, input);
    res.status(201).location(`/api/snippets/${snippet.id}`).json({ snippet });
  });

  router.get('/:id', (req, res) => {
    const { id } = snippetIdParamSchema.parse(req.params);
    res.json({ snippet: snippetService.get(id) });
  });

  return router;
}
