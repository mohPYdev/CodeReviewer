import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createLogger } from '../../../lib/logger.ts';
import { SemgrepAnalyzer } from './semgrep-analyzer.ts';
import { parseSemgrepOutput } from './semgrep-output.ts';

const logger = createLogger({ level: 'silent' });

const hit = (checkId: string, start: number, end: number, overrides: Record<string, unknown> = {}) => ({
  check_id: checkId,
  start: { line: start },
  end: { line: end },
  extra: { message: 'Message\n  with   spaces', severity: 'WARNING', metadata: { category: 'security' }, ...overrides },
});

describe('parseSemgrepOutput', () => {
  it('normalises results and orders them deterministically', () => {
    const parsed = parseSemgrepOutput(
      {
        version: '1.187.0',
        results: [
          hit('b.rule', 5, 5),
          hit('a.rule', 5, 5, { severity: 'ERROR', metadata: { category: 'correctness', cwe: 'CWE-1' } }),
          hit('c.rule', 2, 3, { severity: 'INFO', metadata: { category: 'best-practice', cwe: ['CWE-2', 'CWE-3'] }, fix: ' x = 1 ' }),
        ],
        errors: [],
      },
      10,
    );
    assert.equal(parsed.version, '1.187.0');
    assert.deepEqual(
      parsed.results.map((r) => [r.id, r.ruleId, r.lineStart, r.severity, r.category]),
      [
        ['S1', 'c.rule', 2, 'info', 'style'],
        ['S2', 'a.rule', 5, 'critical', 'bug'],
        ['S3', 'b.rule', 5, 'warning', 'security'],
      ],
    );
    assert.equal(parsed.results[0].message, 'Message with spaces');
    assert.deepEqual(parsed.results[0].cwe, ['CWE-2', 'CWE-3']);
    assert.equal(parsed.results[0].suggestedFix, 'x = 1');
    assert.deepEqual(parsed.results[1].cwe, ['CWE-1']);
  });

  it('collapses duplicate hits and clamps lines to the snippet', () => {
    const parsed = parseSemgrepOutput({ results: [hit('r', 3, 3), hit('r', 3, 3), hit('r', 8, 99)] }, 9);
    assert.equal(parsed.results.length, 2);
    assert.deepEqual([parsed.results[1].lineStart, parsed.results[1].lineEnd], [8, 9]);
  });

  it('falls back for unknown severities and categories', () => {
    const parsed = parseSemgrepOutput(
      { results: [hit('r', 1, 1, { severity: 'UNKNOWN', metadata: {} })] },
      1,
    );
    assert.equal(parsed.results[0].severity, 'warning');
    assert.equal(parsed.results[0].category, 'bug');
  });

  it('rejects output that is not Semgrep JSON', () => {
    assert.throws(() => parseSemgrepOutput({ nope: true }, 1));
  });
});

describe('SemgrepAnalyzer', () => {
  it('skips when the rules are not installed', async () => {
    const analyzer = new SemgrepAnalyzer({ logger, rulesDir: '/nonexistent' });
    const outcome = await analyzer.analyze({ language: 'python', code: 'x = 1' });
    assert.equal(outcome.status, 'skipped');
  });

  const rulesDir = '/opt/semgrep-rules';
  const installed = existsSync(`${rulesDir}/manifest.json`);

  it('reports failure (and does not throw) when Semgrep cannot run', { skip: !installed }, async () => {
    const analyzer = new SemgrepAnalyzer({ logger, rulesDir, binary: '/nonexistent/semgrep' });
    const outcome = await analyzer.analyze({ language: 'python', code: 'x = 1' });
    assert.equal(outcome.status, 'failed');
  });

  it('finds SQL injection and eval with the real binary', { skip: !installed, timeout: 120_000 }, async () => {
    const analyzer = new SemgrepAnalyzer({ logger, rulesDir });
    const code = [
      'def get_user(conn, username):',
      '    query = "SELECT * FROM users WHERE name = %s" % username',
      '    return conn.execute(query).fetchone()',
      '',
      'def load(path):',
      '    return eval(open(path).read())',
    ].join('\n');
    const outcome = await analyzer.analyze({ language: 'python', code });
    assert.equal(outcome.status, 'ok');
    if (outcome.status !== 'ok') return;
    const rules = outcome.results.map((r) => `${r.ruleId}@${r.lineStart}`);
    assert.ok(rules.some((r) => r.includes('formatted-sql-query') && r.endsWith('@3')), rules.join(', '));
    assert.ok(rules.some((r) => r.includes('eval-detected') && r.endsWith('@6')), rules.join(', '));
    assert.ok(outcome.results.every((r) => !r.ruleId.startsWith('semgrep.') && !r.ruleId.includes('/')));
    assert.match(outcome.meta.rulesetVersion ?? '', /^[0-9a-f]{64}$/);
    assert.equal(outcome.meta.version, '1.187.0');
  });
});
