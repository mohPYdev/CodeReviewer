import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client.ts';
import { getSnippet, snippetKeys } from '../api/snippets.ts';
import { StatusBadge } from '../snippets/StatusBadge.tsx';
import { languageLabel } from '../snippets/display.ts';

/** Placeholder: code view with findings is built next. */
export function SnippetPage() {
  const id = Number(useParams().id);
  const snippet = useQuery({
    queryKey: snippetKeys.detail(id),
    queryFn: ({ signal }) => getSnippet(id, signal),
    enabled: Number.isInteger(id) && id > 0,
  });

  if (!Number.isInteger(id) || id <= 0 || (snippet.error instanceof ApiError && snippet.error.status === 404)) {
    return (
      <section>
        <h1>Snippet not found</h1>
        <Link to="/">Back to snippets</Link>
      </section>
    );
  }
  if (snippet.isPending) return <p aria-busy="true">Loading snippet…</p>;
  if (snippet.isError) {
    return (
      <p role="alert" className="form-error">
        Could not load the snippet. {snippet.error.message}
      </p>
    );
  }

  const data = snippet.data;
  return (
    <section>
      <p>
        <Link to="/">← Back to snippets</Link>
      </p>
      <h1>{data.title}</h1>
      <p>
        {languageLabel(data.language)} · <StatusBadge status={data.reviewStatus} />
      </p>
    </section>
  );
}
