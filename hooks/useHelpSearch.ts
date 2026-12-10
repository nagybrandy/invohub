// hooks/useHelpSearch.ts
// Debounced help-centre search: the URL `q` seeds the field, typing updates the
// URL (replace, not push) after 150 ms, and `searchHelp` runs synchronously on
// the debounced value. On a video page (`navigateOnSearch`) a changed query
// moves to the search page instead, because results replace the player there.
import * as React from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { MIN_HELP_QUERY_LENGTH, searchHelp, type HelpSearchResult } from "@/lib/help/search";
import { resolveHelpLocale } from "@/lib/help/text";
import { routes } from "@/lib/navigation";

export const HELP_SEARCH_DEBOUNCE_MS = 150;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export function useHelpSearch(options: { navigateOnSearch?: boolean } = {}) {
  const { navigateOnSearch = false } = options;
  const { i18n } = useTranslation();
  const locale = resolveHelpLocale(i18n?.language);
  const urlQ = first(useLocalSearchParams<{ q?: string }>().q).trim();

  const [input, setInput] = React.useState(urlQ);
  const [query, setQuery] = React.useState(urlQ);
  const lastSynced = React.useRef(urlQ);

  // Back/forward or a shared link changed the URL: follow it.
  React.useEffect(() => {
    if (urlQ !== lastSynced.current) {
      lastSynced.current = urlQ;
      setInput(urlQ);
      setQuery(urlQ);
    }
  }, [urlQ]);

  React.useEffect(() => {
    const next = input.trim();
    if (next === query) return undefined;
    const timer = setTimeout(() => {
      setQuery(next);
      if (next === lastSynced.current) return;
      lastSynced.current = next;
      if (navigateOnSearch && next.length >= MIN_HELP_QUERY_LENGTH) {
        router.replace(routes.helpSearch(next));
      } else if (!navigateOnSearch) {
        router.setParams({ q: next || undefined });
      }
    }, HELP_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input, query, navigateOnSearch]);

  const clear = React.useCallback(() => {
    setInput("");
    setQuery("");
    lastSynced.current = "";
    router.setParams({ q: undefined });
  }, []);

  const searched = React.useMemo(
    () => (query.length >= MIN_HELP_QUERY_LENGTH ? searchHelp(query, locale) : { results: [] as HelpSearchResult[], exact: true }),
    [query, locale],
  );

  return {
    input,
    setInput,
    clear,
    /** The debounced, trimmed query. */
    query,
    locale,
    results: searched.results,
    exact: searched.exact,
    /** The query is long enough to search. */
    active: query.length >= MIN_HELP_QUERY_LENGTH,
    /** The user typed something, but fewer than 2 characters. */
    tooShort: input.trim().length > 0 && input.trim().length < MIN_HELP_QUERY_LENGTH && query.length < MIN_HELP_QUERY_LENGTH,
  };
}
