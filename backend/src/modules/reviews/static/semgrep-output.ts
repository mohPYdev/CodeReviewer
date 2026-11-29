import { z } from 'zod';
import type { FindingCategory, FindingSeverity } from '../review.types.ts';
import type { StaticResult } from './static-analysis.types.ts';

/** The subset of `semgrep scan --json` output we rely on. Validated, not trusted. */
const semgrepOutputSchema = z.object({
  version: z.string().optional(),
  results: z.array(
    z.object({
      check_id: z.string(),
      start: z.object({ line: z.number().int() }),
      end: z.object({ line: z.number().int() }),
      extra: z.object({
        message: z.string(),
        severity: z.string(),
        fix: z.string().optional(),
        metadata: z
          .object({
            category: z.string().optional(),
            cwe: z.union([z.string(), z.array(z.string())]).optional(),
          })
          .passthrough()
          .optional(),
      }),
    }),
  ),
  errors: z.array(z.unknown()).default([]),
});

const SEVERITY: Record<string, FindingSeverity> = {
  ERROR: 'critical',
  WARNING: 'warning',
  INFO: 'info',
};

const CATEGORY: Record<string, FindingCategory> = {
  security: 'security',
  correctness: 'bug',
  performance: 'performance',
  'best-practice': 'style',
  maintainability: 'style',
  portability: 'style',
  compatibility: 'style',
};

export type ParsedSemgrepOutput = {
  version: string | null;
  results: StaticResult[];
  errorCount: number;
  /** Compact form of the results, stored for audits. */
  compact: Array<{ ruleId: string; lines: [number, number]; severity: string }>;
};

/**
 * Normalises Semgrep JSON: maps severity/category, collapses duplicate hits of the same rule on
 * the same lines, and orders results by line then rule so S-ids are deterministic.
 */
export function parseSemgrepOutput(json: unknown, lineCount: number): ParsedSemgrepOutput {
  const output = semgrepOutputSchema.parse(json);
  const seen = new Set<string>();
  const results: Omit<StaticResult, 'id'>[] = [];

  for (const r of output.results) {
    const lineStart = Math.min(Math.max(r.start.line, 1), lineCount);
    const lineEnd = Math.min(Math.max(r.end.line, lineStart), lineCount);
    const key = `${r.check_id}:${lineStart}:${lineEnd}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const cwe = r.extra.metadata?.cwe;
    results.push({
      ruleId: r.check_id,
      lineStart,
      lineEnd,
      severity: SEVERITY[r.extra.severity.toUpperCase()] ?? 'warning',
      category: CATEGORY[(r.extra.metadata?.category ?? '').toLowerCase()] ?? 'bug',
      message: r.extra.message.replace(/\s+/g, ' ').trim(),
      cwe: cwe === undefined ? [] : Array.isArray(cwe) ? cwe : [cwe],
      suggestedFix: r.extra.fix?.trim() || null,
    });
  }

  results.sort((a, b) => a.lineStart - b.lineStart || a.lineEnd - b.lineEnd || a.ruleId.localeCompare(b.ruleId));
  const withIds = results.map((r, i) => ({ id: `S${i + 1}`, ...r }));
  return {
    version: output.version ?? null,
    results: withIds,
    errorCount: output.errors.length,
    compact: withIds.map((r) => ({ ruleId: r.ruleId, lines: [r.lineStart, r.lineEnd], severity: r.severity })),
  };
}
