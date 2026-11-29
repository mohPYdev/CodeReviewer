import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Logger } from '../../../lib/logger.ts';
import { parseSemgrepOutput } from './semgrep-output.ts';
import type { StaticAnalysisOutcome, StaticAnalyzer, StaticMeta } from './static-analysis.types.ts';

const run = promisify(execFile);

type Manifest = {
  sha256: string;
  languages: Record<string, { extension: string; rules: number }>;
};

export type SemgrepAnalyzerOptions = {
  logger: Logger;
  /** Per-language rule files + manifest.json, produced at image build by split_rules.py. */
  rulesDir: string;
  binary?: string;
  timeoutMs?: number;
};

/**
 * Runs Semgrep on a snippet with the pinned, language-filtered ruleset. Semgrep only reads the
 * code (never executes it). Runs without a shell, offline, with metrics and update checks off.
 */
export class SemgrepAnalyzer implements StaticAnalyzer {
  readonly #logger: Logger;
  readonly #rulesDir: string;
  readonly #binary: string;
  readonly #timeoutMs: number;
  #manifest?: Promise<Manifest | null>;

  constructor(options: SemgrepAnalyzerOptions) {
    this.#logger = options.logger.child({ module: 'semgrep' });
    this.#rulesDir = options.rulesDir;
    this.#binary = options.binary ?? 'semgrep';
    this.#timeoutMs = options.timeoutMs ?? 60_000;
  }

  async analyze({ language, code }: { language: string; code: string }): Promise<StaticAnalysisOutcome> {
    const manifest = await this.#loadManifest();
    const entry = manifest?.languages[language];
    if (!manifest || !entry || entry.rules === 0) {
      return { status: 'skipped', reason: manifest ? `No rules for ${language}` : 'Semgrep rules not installed' };
    }

    const started = performance.now();
    const meta = (partial: Partial<StaticMeta> = {}): StaticMeta => ({
      tool: 'semgrep',
      version: null,
      rulesetVersion: manifest.sha256,
      durationMs: Math.round(performance.now() - started),
      rawOutput: null,
      ...partial,
    });

    const dir = await mkdtemp(join(tmpdir(), 'review-'));
    const target = join(dir, `snippet.${entry.extension}`);
    try {
      await writeFile(target, code, 'utf8');
      // cwd = rules dir and a relative config keep rule ids free of path prefixes.
      const stdout = await run(
        this.#binary,
        [
          'scan',
          '--config', `${language}.yml`,
          '--json',
          '--metrics=off',
          '--disable-version-check',
          '--quiet',
          '--jobs', '1',
          '--timeout', String(Math.floor(this.#timeoutMs / 1000)),
          target,
        ],
        { cwd: this.#rulesDir, timeout: this.#timeoutMs, maxBuffer: 20 * 1024 * 1024 },
      ).then(
        (result) => result.stdout,
        // Semgrep can exit non-zero on recoverable errors yet still print complete JSON.
        (err: { stdout?: string; killed?: boolean }) => {
          if (!err.killed && err.stdout?.trim().startsWith('{')) return err.stdout;
          throw err;
        },
      );
      const parsed = parseSemgrepOutput(JSON.parse(stdout), code.split('\n').length);
      if (parsed.errorCount > 0) {
        // Usually the snippet doesn't parse as a full file; results from what did parse still count.
        this.#logger.warn({ language, errors: parsed.errorCount }, 'Semgrep reported errors');
      }
      const result = meta({ version: parsed.version, rawOutput: JSON.stringify(parsed.compact) });
      this.#logger.info(
        { language, results: parsed.results.length, durationMs: result.durationMs },
        'Static analysis completed',
      );
      return { status: 'ok', results: parsed.results, meta: result };
    } catch (err) {
      const failed = meta();
      this.#logger.error({ err, language, durationMs: failed.durationMs }, 'Static analysis failed');
      return { status: 'failed', error: 'Static analysis failed', meta: failed };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  #loadManifest(): Promise<Manifest | null> {
    this.#manifest ??= readFile(join(this.#rulesDir, 'manifest.json'), 'utf8')
      .then((text) => JSON.parse(text) as Manifest)
      .catch((err) => {
        this.#logger.warn({ err, rulesDir: this.#rulesDir }, 'Semgrep rules manifest not found; static analysis disabled');
        return null;
      });
    return this.#manifest;
  }
}
