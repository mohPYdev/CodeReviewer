import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { createSnippet, snippetKeys } from '../api/snippets.ts';
import { toFormErrors } from '../auth/form-errors.ts';
import { hasErrors } from '../auth/validation.ts';
import { Field } from '../components/Field.tsx';
import { languageLabel } from '../snippets/display.ts';
import {
  CODE_MAX_LINES,
  countLines,
  validateSnippet,
  type SnippetFormErrors,
  type SnippetFormValues,
} from '../snippets/snippet-validation.ts';
import { useLanguages } from '../snippets/use-languages.ts';
import { logger } from '../lib/logger.ts';

export function NewSnippetPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const languages = useLanguages();
  const [values, setValues] = useState<SnippetFormValues>({ title: '', language: '', code: '' });
  const [errors, setErrors] = useState<SnippetFormErrors>({});
  const [formError, setFormError] = useState<string>();

  const mutation = useMutation({
    mutationFn: createSnippet,
    onSuccess: (snippet) => {
      logger.info('Snippet created', { snippetId: snippet.id });
      // The new snippet must appear on the dashboard, whatever filters are cached.
      void queryClient.invalidateQueries({ queryKey: snippetKeys.all });
      queryClient.setQueryData(snippetKeys.detail(snippet.id), snippet);
      navigate(`/snippets/${snippet.id}`);
    },
  });

  const update = (field: keyof SnippetFormValues) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const clientErrors = validateSnippet(values);
    setErrors(clientErrors);
    if (hasErrors(clientErrors)) return;

    try {
      await mutation.mutateAsync({ ...values, title: values.title.trim() });
    } catch (err) {
      const result = toFormErrors(err, ['title', 'language', 'code'] as const);
      setErrors(result.fieldErrors);
      setFormError(result.formError);
    }
  }

  const lines = values.code ? countLines(values.code) : 0;

  return (
    <section className="new-snippet">
      <div className="page-header">
        <h1>New snippet</h1>
      </div>
      <form className="snippet-form" onSubmit={handleSubmit} noValidate aria-label="New snippet">
        {formError && (
          <p role="alert" className="form-error">
            {formError}
          </p>
        )}
        <Field label="Title" error={errors.title}>
          {(control) => (
            <input {...control} value={values.title} onChange={(e) => update('title')(e.target.value)} />
          )}
        </Field>
        <Field label="Language" error={errors.language}>
          {(control) => (
            <select
              {...control}
              value={values.language}
              onChange={(e) => update('language')(e.target.value)}
              disabled={!languages.data}
            >
              <option value="">{languages.isError ? 'Could not load languages' : 'Choose a language'}</option>
              {languages.data?.map((language) => (
                <option key={language} value={language}>
                  {languageLabel(language)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="Code"
          error={errors.code}
          hint={`${lines.toLocaleString()} / ${CODE_MAX_LINES.toLocaleString()} lines. A review starts automatically when you submit.`}
        >
          {(control) => (
            <textarea
              {...control}
              className="code-input"
              rows={18}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              value={values.code}
              onChange={(e) => update('code')(e.target.value)}
            />
          )}
        </Field>
        <div className="form-actions">
          <Link to="/" className="button button-secondary">
            Cancel
          </Link>
          <button type="submit" className="button" disabled={mutation.isPending}>
            {mutation.isPending ? 'Submitting…' : 'Submit for review'}
          </button>
        </div>
      </form>
    </section>
  );
}
