import { z } from 'zod';
import { SNIPPET_REVIEW_STATUSES, SNIPPET_STATES, SUPPORTED_LANGUAGES } from './snippet.types.ts';

export const MAX_CODE_LENGTH = 50_000;
export const MAX_CODE_LINES = 1_000;

/** Normalizes line endings so finding line numbers match what users see. */
export function normalizeLineEndings(code: string): string {
  return code.replace(/\r\n?/g, '\n');
}

export const createSnippetSchema = z.object({
  title: z.string().trim().min(1).max(200),
  language: z.enum(SUPPORTED_LANGUAGES),
  // Code is stored verbatim apart from line endings: whitespace can be meaningful.
  code: z
    .string()
    .max(MAX_CODE_LENGTH)
    .transform(normalizeLineEndings)
    .refine((code) => code.trim().length > 0, 'Code must not be empty')
    .refine((code) => code.split('\n').length <= MAX_CODE_LINES, {
      message: `Code must not exceed ${MAX_CODE_LINES} lines`,
    }),
});

export const listSnippetsQuerySchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES).optional(),
  status: z.enum(SNIPPET_REVIEW_STATUSES).optional(),
  state: z.enum(SNIPPET_STATES).optional(),
  mine: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const snippetIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export type CreateSnippetInput = z.infer<typeof createSnippetSchema>;
