/** Mirrors the backend limits (snippet.schemas.ts). The server stays authoritative. */
export const TITLE_MAX_LENGTH = 200;
export const CODE_MAX_LENGTH = 50_000;
export const CODE_MAX_LINES = 1_000;

export type SnippetFormValues = { title: string; language: string; code: string };
export type SnippetFormErrors = Partial<Record<keyof SnippetFormValues, string>>;

export function countLines(code: string): number {
  return code.split(/\r\n|\r|\n/).length;
}

export function validateSnippet(values: SnippetFormValues): SnippetFormErrors {
  const errors: SnippetFormErrors = {};
  const title = values.title.trim();
  if (!title) errors.title = 'Title is required';
  else if (title.length > TITLE_MAX_LENGTH) {
    errors.title = `Title must be at most ${TITLE_MAX_LENGTH} characters`;
  }

  if (!values.language) errors.language = 'Choose a language';

  if (!values.code.trim()) errors.code = 'Code is required';
  else if (values.code.length > CODE_MAX_LENGTH) {
    errors.code = `Code must be at most ${CODE_MAX_LENGTH.toLocaleString()} characters`;
  } else if (countLines(values.code) > CODE_MAX_LINES) {
    errors.code = `Code must be at most ${CODE_MAX_LINES.toLocaleString()} lines`;
  }
  return errors;
}
