import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_FINDINGS, sanitizeFindings } from './finding-validation.ts';
import type { FindingDraft } from './review.types.ts';

const draft = (overrides: Partial<FindingDraft> = {}): FindingDraft => ({
  lineStart: 1,
  lineEnd: 1,
  severity: 'warning',
  category: 'bug',
  description: 'Something is wrong',
  suggestedFix: null,
  ...overrides,
});

describe('sanitizeFindings', () => {
  it('keeps valid findings unchanged', () => {
    const input = [draft({ lineStart: 2, lineEnd: 3, suggestedFix: 'Fix it' })];
    assert.deepEqual(sanitizeFindings(input, 5), { findings: input, dropped: 0 });
  });

  it('drops findings that start outside the snippet', () => {
    const { findings, dropped } = sanitizeFindings(
      [draft({ lineStart: 0 }), draft({ lineStart: 6, lineEnd: 6 }), draft({ lineStart: 1.5 })],
      5,
    );
    assert.equal(findings.length, 0);
    assert.equal(dropped, 3);
  });

  it('clamps ranges that overrun the end, and fixes reversed ranges', () => {
    const { findings } = sanitizeFindings(
      [draft({ lineStart: 4, lineEnd: 99 }), draft({ lineStart: 3, lineEnd: 1 })],
      5,
    );
    assert.deepEqual(
      findings.map((f) => [f.lineStart, f.lineEnd]),
      [
        [4, 5],
        [3, 3],
      ],
    );
  });

  it('drops empty descriptions and normalizes blank fixes to null', () => {
    const { findings, dropped } = sanitizeFindings(
      [draft({ description: '   ' }), draft({ description: ' Real issue ', suggestedFix: '  ' })],
      5,
    );
    assert.equal(dropped, 1);
    assert.equal(findings[0].description, 'Real issue');
    assert.equal(findings[0].suggestedFix, null);
  });

  it(`keeps at most ${MAX_FINDINGS} findings`, () => {
    const many = Array.from({ length: MAX_FINDINGS + 5 }, () => draft());
    const { findings, dropped } = sanitizeFindings(many, 5);
    assert.equal(findings.length, MAX_FINDINGS);
    assert.equal(dropped, 5);
  });
});
