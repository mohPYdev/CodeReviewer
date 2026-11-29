import { describe, expect, it } from 'vitest';
import { CODE_MAX_LENGTH, CODE_MAX_LINES, countLines, validateSnippet } from './snippet-validation.ts';

const valid = { title: 'T', language: 'go', code: 'x := 1' };

describe('validateSnippet', () => {
  it('accepts valid input', () => {
    expect(validateSnippet(valid)).toEqual({});
  });

  it('mirrors the server limits', () => {
    expect(validateSnippet({ ...valid, title: '  ' }).title).toBe('Title is required');
    expect(validateSnippet({ ...valid, title: 'x'.repeat(201) }).title).toMatch(/at most 200/);
    expect(validateSnippet({ ...valid, language: '' }).language).toBe('Choose a language');
    expect(validateSnippet({ ...valid, code: ' \n\t' }).code).toBe('Code is required');
    expect(validateSnippet({ ...valid, code: 'x'.repeat(CODE_MAX_LENGTH + 1) }).code).toMatch(/characters/);
    expect(validateSnippet({ ...valid, code: 'x\n'.repeat(CODE_MAX_LINES) }).code).toMatch(/lines/);
  });
});

describe('countLines', () => {
  it('counts lines with any line ending, like the server', () => {
    expect(countLines('a')).toBe(1);
    expect(countLines('a\r\nb\rc\n')).toBe(4);
  });
});
