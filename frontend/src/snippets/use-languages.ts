import { useQuery } from '@tanstack/react-query';
import { getLanguages, snippetKeys } from '../api/snippets.ts';

/** Supported languages; static for the app's lifetime, so fetched once. */
export function useLanguages() {
  return useQuery({
    queryKey: snippetKeys.languages,
    queryFn: ({ signal }) => getLanguages(signal),
    staleTime: Infinity,
  });
}
