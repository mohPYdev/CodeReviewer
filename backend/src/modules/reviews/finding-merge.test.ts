import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeFindings } from './finding-merge.ts';
import type { FindingDraft } from './review.types.ts';
import type { StaticResult } from './static/static-analysis.types.ts';

const staticResult = (id: string, overrides: Partial<StaticResult> = {}): StaticResult => ({
  id,
  ruleId: `rule.${id}`,
  lineStart: 4,
  lineEnd: 4,
  severity: 'warning',
  category: 'security',
  message: `Static message ${id}`,
  cwe: [],
  suggestedFix: null,
  ...overrides,
});

const aiFinding = (overrides: Partial<FindingDraft> = {}): FindingDraft => ({
  lineStart: 10,
  lineEnd: 10,
  severity: 'warning',
  category: 'bug',
  description: 'AI finding',
  suggestedFix: null,
  ...overrides,
});

describe('mergeFindings', () => {
  it('keeps confirmed static results open, with the reason', () => {
    const { findings } = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: [{ id: 'S1', verdict: 'confirmed', reason: ' User input reaches the query. ' }],
      aiFindings: [],
    });
    assert.deepEqual(findings[0], {
      lineStart: 4,
      lineEnd: 4,
      severity: 'warning',
      category: 'security',
      description: 'Static message S1',
      suggestedFix: null,
      source: 'semgrep',
      ruleId: 'rule.S1',
      aiVerdict: 'confirmed',
      aiVerdictReason: 'User input reaches the query.',
      resolution: 'open',
    });
  });

  it('stores ruled-out static results as dismissed, so they can be reopened', () => {
    const { findings } = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: [{ id: 'S1', verdict: 'false_positive', reason: 'The value is a constant.' }],
      aiFindings: [],
    });
    assert.equal(findings[0].resolution, 'dismissed');
    assert.equal(findings[0].aiVerdict, 'false_positive');
  });

  it('keeps static results without a verdict and reports them', () => {
    const { findings, missingVerdicts } = mergeFindings({
      staticResults: [staticResult('S1'), staticResult('S2', { lineStart: 6, lineEnd: 6 })],
      verdicts: [{ id: 'S1', verdict: 'confirmed', reason: 'Real.' }],
      aiFindings: [],
    });
    assert.deepEqual(missingVerdicts, ['S2']);
    assert.equal(findings[1].resolution, 'open');
    assert.equal(findings[1].aiVerdict, null);
  });

  it('keeps all static results unjudged when Claude is unavailable', () => {
    const { findings, missingVerdicts } = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: undefined,
      aiFindings: [],
    });
    assert.deepEqual(missingVerdicts, []);
    assert.equal(findings[0].resolution, 'open');
    assert.equal(findings[0].aiVerdict, null);
  });

  it('ignores verdicts for unknown ids', () => {
    const { findings } = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: [
        { id: 'S1', verdict: 'confirmed', reason: 'Real.' },
        { id: 'S9', verdict: 'false_positive', reason: 'Invented.' },
      ],
      aiFindings: [],
    });
    assert.equal(findings.length, 1);
  });

  it("drops Claude's duplicates of kept static findings, but not of ruled-out ones", () => {
    const duplicate = aiFinding({ lineStart: 4, lineEnd: 5, category: 'security', description: 'Same issue' });
    const confirmed = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: [{ id: 'S1', verdict: 'confirmed', reason: 'Real.' }],
      aiFindings: [duplicate, aiFinding()],
    });
    assert.equal(confirmed.duplicatesDropped, 1);
    assert.deepEqual(
      confirmed.findings.map((f) => f.source),
      ['semgrep', 'claude'],
    );

    const ruledOut = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: [{ id: 'S1', verdict: 'false_positive', reason: 'Constant.' }],
      aiFindings: [duplicate],
    });
    assert.equal(ruledOut.duplicatesDropped, 0);
  });

  it('collapses several static rules flagging the same issue, keeping the most severe', () => {
    const { findings, duplicatesDropped } = mergeFindings({
      staticResults: [
        staticResult('S1', { ruleId: 'python.formatted-sql-query', severity: 'warning' }),
        staticResult('S2', { ruleId: 'python.sqlalchemy-raw-query', severity: 'critical' }),
        staticResult('S3', { ruleId: 'python.other', category: 'bug' }), // same line, other category
      ],
      verdicts: [
        { id: 'S1', verdict: 'confirmed', reason: 'Real.' },
        { id: 'S2', verdict: 'confirmed', reason: 'Real.' },
        { id: 'S3', verdict: 'confirmed', reason: 'Real.' },
      ],
      aiFindings: [],
    });
    assert.equal(duplicatesDropped, 1);
    assert.deepEqual(
      findings.map((f) => f.ruleId),
      ['python.sqlalchemy-raw-query', 'python.other'],
    );
  });

  it('keeps Claude findings on the same lines but a different category', () => {
    const { findings, duplicatesDropped } = mergeFindings({
      staticResults: [staticResult('S1')],
      verdicts: [{ id: 'S1', verdict: 'confirmed', reason: 'Real.' }],
      aiFindings: [aiFinding({ lineStart: 4, lineEnd: 4, category: 'performance' })],
    });
    assert.equal(duplicatesDropped, 0);
    assert.equal(findings.length, 2);
  });
});
