import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { listSnippets, snippetKeys, type SnippetState } from '../api/snippets.ts';
import { StateBadge } from '../snippets/StateBadge.tsx';
import { StatusBadge } from '../snippets/StatusBadge.tsx';
import {
  PAGE_SIZE,
  parseFilters,
  pendingPollInterval,
  toApiFilters,
  toSearchParams,
  type DashboardFilters,
} from '../snippets/dashboard-filters.ts';
import { SNIPPET_STATUSES, STATUS_LABELS, formatDateTime, languageLabel } from '../snippets/display.ts';
import { useLanguages } from '../snippets/use-languages.ts';

const STATE_TABS: Array<{ label: string; value?: SnippetState }> = [
  { label: 'All' },
  { label: 'Open', value: 'open' },
  { label: 'Closed', value: 'closed' },
];

export function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseFilters(searchParams);
  const apiFilters = toApiFilters(filters);

  const languages = useLanguages();
  const snippets = useQuery({
    queryKey: snippetKeys.list(apiFilters),
    queryFn: ({ signal }) => listSnippets(apiFilters, signal),
    placeholderData: keepPreviousData, // keep the table visible while paging/filtering
    refetchInterval: (query) => pendingPollInterval(query.state.data),
  });

  function updateFilters(changes: Partial<DashboardFilters>) {
    // Any filter change returns to the first page.
    setSearchParams(toSearchParams({ ...filters, page: 1, ...changes }));
  }

  const hasFilters = Boolean(filters.language || filters.status || filters.state || filters.mine);
  const data = snippets.data;
  const firstItem = data ? data.offset + 1 : 0;
  const lastItem = data ? data.offset + data.snippets.length : 0;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <section className="dashboard">
      <div className="page-header">
        <h1>Snippets</h1>
        <Link to="/snippets/new" className="button">
          New snippet
        </Link>
      </div>

      <form className="filters" role="search" aria-label="Filter snippets" onSubmit={(e) => e.preventDefault()}>
        <div className="state-tabs" role="group" aria-label="Open or closed">
          {STATE_TABS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              className="state-tab"
              aria-pressed={filters.state === tab.value}
              onClick={() => updateFilters({ state: tab.value })}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <label>
          Language
          <select
            value={filters.language ?? ''}
            onChange={(e) => updateFilters({ language: e.target.value || undefined })}
          >
            <option value="">All languages</option>
            {languages.data?.map((language) => (
              <option key={language} value={language}>
                {languageLabel(language)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={filters.status ?? ''}
            onChange={(e) =>
              updateFilters({ status: (e.target.value || undefined) as DashboardFilters['status'] })
            }
          >
            <option value="">All statuses</option>
            {SNIPPET_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={filters.mine}
            onChange={(e) => updateFilters({ mine: e.target.checked })}
          />
          Only my snippets
        </label>
        {hasFilters && (
          <button type="button" className="button button-secondary" onClick={() => setSearchParams({})}>
            Clear filters
          </button>
        )}
      </form>

      {snippets.isPending ? (
        <p aria-busy="true">Loading snippets…</p>
      ) : snippets.isError ? (
        <div role="alert" className="form-error">
          <p>Could not load snippets. {snippets.error.message}</p>
          <button type="button" className="button button-secondary" onClick={() => snippets.refetch()}>
            Retry
          </button>
        </div>
      ) : data && data.snippets.length === 0 ? (
        <div className="empty-state">
          {hasFilters ? (
            <p>No snippets match these filters.</p>
          ) : (
            <>
              <p>No snippets yet.</p>
              <Link to="/snippets/new">Submit your first snippet for review</Link>
            </>
          )}
        </div>
      ) : (
        data && (
          <>
            <table className="snippet-table" aria-busy={snippets.isFetching || undefined}>
              <thead>
                <tr>
                  <th scope="col">Title</th>
                  <th scope="col">State</th>
                  <th scope="col">Language</th>
                  <th scope="col">Review status</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {data.snippets.map((snippet) => (
                  <tr key={snippet.id}>
                    <td>
                      <Link to={`/snippets/${snippet.id}`}>{snippet.title}</Link>
                    </td>
                    <td>
                      <StateBadge state={snippet.state} />
                      {snippet.openFindingCount > 0 && (
                        <span className="muted open-findings">
                          {snippet.openFindingCount} open {snippet.openFindingCount === 1 ? 'finding' : 'findings'}
                        </span>
                      )}
                    </td>
                    <td>{languageLabel(snippet.language)}</td>
                    <td>
                      <StatusBadge status={snippet.reviewStatus} />
                    </td>
                    <td>{snippet.owner.displayName}</td>
                    <td>
                      <time dateTime={snippet.createdAt}>{formatDateTime(snippet.createdAt)}</time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <nav className="pagination" aria-label="Pagination">
              <span>
                Showing {firstItem}–{lastItem} of {data.total}
              </span>
              <button
                type="button"
                className="button button-secondary"
                disabled={filters.page <= 1}
                onClick={() => setSearchParams(toSearchParams({ ...filters, page: filters.page - 1 }))}
              >
                Previous
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={filters.page >= totalPages}
                onClick={() => setSearchParams(toSearchParams({ ...filters, page: filters.page + 1 }))}
              >
                Next
              </button>
            </nav>
          </>
        )
      )}
    </section>
  );
}
