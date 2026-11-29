import { describe, expect, it } from 'vitest';
import type { Finding } from '../api/reviews.ts';
import { grammarFor } from '../snippets/highlight/prism.ts';
import { countBySeverity, findingsByStartLine, lineLabel, mostSevere } from './finding-display.ts';
import { REVIEW_POLL_INTERVAL_MS, reviewPollInterval } from './hooks.ts';

const ALL_LANGUAGES = [
  'c', 'cpp', 'csharp', 'css', 'go', 'html', 'java', 'javascript', 'kotlin',
  'php', 'python', 'ruby', 'rust', 'shell', 'sql', 'swift', 'typescript',
];

const f = (overrides: Partial<Finding>): Finding =>
  ({ id: 1, lineStart: 1, lineEnd: 1, severity: 'info', commentCount: 0, ...overrides }) as Finding;

describe('syntax highlighting', () => {
  it('has a grammar for every language the backend supports', () => {
    expect(ALL_LANGUAGES.filter((language) => !grammarFor(language))).toEqual([]);
  });

  it('falls back to plain text for unknown languages', () => {
    expect(grammarFor('cobol')).toBeUndefined();
  });
});

describe('finding display helpers', () => {
  it('labels single lines and ranges', () => {
    expect(lineLabel({ lineStart: 3, lineEnd: 3 })).toBe('Line 3');
    expect(lineLabel({ lineStart: 3, lineEnd: 5 })).toBe('Lines 3–5');
  });

  it('picks the most severe finding for a line marker', () => {
    expect(mostSevere([f({ severity: 'info' }), f({ severity: 'critical' }), f({ severity: 'warning' })])).toBe(
      'critical',
    );
  });

  it('groups findings by start line and counts severities', () => {
    const findings = [f({ id: 1, lineStart: 2 }), f({ id: 2, lineStart: 2, severity: 'warning' }), f({ id: 3, lineStart: 5 })];
    expect([...findingsByStartLine(findings).keys()]).toEqual([2, 5]);
    expect(countBySeverity(findings)).toEqual({ critical: 0, warning: 1, info: 2 });
  });
});

describe('reviewPollInterval', () => {
  const data = (status: 'queued' | 'in_progress' | 'completed' | 'failed') =>
    ({ review: { status }, findings: [] }) as never;

  it('polls only while the review is pending', () => {
    expect(reviewPollInterval(data('queued'))).toBe(REVIEW_POLL_INTERVAL_MS);
    expect(reviewPollInterval(data('in_progress'))).toBe(REVIEW_POLL_INTERVAL_MS);
    expect(reviewPollInterval(data('completed'))).toBe(false);
    expect(reviewPollInterval(data('failed'))).toBe(false);
  });
});
