import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { catalogEmbed, catalogNames, catalogOrder, catalogFallback, catalogQuery, linkItem, selectedCatalogs } from "@shared/catalog";
import CatalogResults, { LinkResult } from "./CatalogResults";
import type { QueueSource } from "@shared/types";
import { useSearchTracks } from "@/api/queries";
import TrackList from "@/components/tracks/TrackList";
import Icon from "@/components/ui/Icon";
import { Screen, ScreenTitle } from "@/components/ui/Screen";
import { EmptyState, ErrorState, Loading } from "@/components/ui/States";
import { errorText, langOf, useT } from "@/i18n";
import { looksLikeLink, openLink } from "@/lib/links";
import { call, errorCode } from "@/lib/sky";
import { useSettings } from "@/state/settings";
import { useViewState } from "@/state/viewState";

const HISTORY = 12;

/** Only SoundCloud tracks go into the native player and queue. */
export default function Search() {
  const t = useT();
  const [text, setText] = useViewState("text", "");
  const [query, setQuery] = useViewState("query", "");
  const [linkError, setLinkError] = useState<string | null>(null);
  // studio: the box is in the title bar
  const studio = useSettings((s) => s.prefs.look.design === "studio");
  const input = useRef<HTMLInputElement>(null);
  const catalog = useSettings((s) => s.prefs.searchCatalog);
  const language = useSettings((s) => langOf(s.prefs.language));
  const sources = selectedCatalogs(catalog);
  const external = sources.filter((id) => id !== "soundcloud");
  const ready = query === text.trim() && !looksLikeLink(text);
  const term = ready ? catalogQuery(query) : "";
  const pasted = useMemo(() => linkItem(text), [text]);
  const results = useQueries({
    queries: external.map((id) => ({
      queryKey: ["catalog", id, term, language],
      queryFn: () => call("catalog:search", id, term, language),
      enabled: !!term,
      staleTime: 120_000,
      gcTime: 300_000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const first = results[0];
  const fallback = catalogFallback(catalog, term, first?.data, first?.isError);
  // Search for playable tracks in parallel, even when the external service is slow.
  const q = useSearchTracks(term ? query : "");
  const dedicated = catalog !== "soundcloud" && catalog !== "all";
  const [detailKey, setDetailKey] = useState("");
  const key = catalog + "|" + term;
  const hits = dedicated ? first?.data?.items : undefined;
  const available = external.flatMap((id, i) => {
    const result = results[i]!;
    if (result.isPending || result.data?.state === "ok" || result.data?.items.length) return [{ id, result }];
    return [];
  });
  const tracks = useMemo(() => q.data?.pages.flatMap((p, index) =>
    index === 0 ? catalogOrder(p.items, hits) : p.items) ?? [], [q.data, hits]);
  const noNative = !q.isPending && !tracks.length;
  const showOriginals = dedicated && !!hits?.length && (detailKey === key || noNative);
  const soundcloud = !showOriginals;
  const cursor = q.data?.pages[q.data.pages.length - 1]?.next ?? null;
  const source = useMemo<QueueSource>(() => ({ kind: "search", query, cursor }), [query, cursor]);

  const history = useSettings((s) => s.searchHistory);
  const saveSettings = useSettings((s) => s.save);

  // a search that found something goes to the recent searches
  const found = ready && ((soundcloud && tracks.length > 0) || results.some((r) => !!r.data?.items?.length));
  useEffect(() => {
    if (!found || query.length < 2) return;
    const { searchHistory } = useSettings.getState();
    if (searchHistory[0]?.toLowerCase() === query.toLowerCase()) return;
    saveSettings({ searchHistory: [query, ...searchHistory.filter((h) => h.toLowerCase() !== query.toLowerCase())].slice(0, HISTORY) });
  }, [found, query, saveSettings]);

  const pick = (h: string) => {
    setText(h);
    setQuery(h);
  };

  useEffect(() => {
    if (!studio) input.current?.focus();
  }, [studio]);
  useEffect(() => {
    if (looksLikeLink(text)) return;
    const timer = window.setTimeout(() => setQuery(text.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [text, setQuery]);

  const onSubmit = async () => {
    if (!looksLikeLink(text)) return setQuery(text.trim());
    setLinkError(null);
    try {
      await openLink(text);
    } catch (err) {
      setLinkError(errorText(t, errorCode(err)));
    }
  };

  return (
    <Screen label={t.search} part={catalog + "|" + query}>
      <ScreenTitle meta={catalog === "all" ? t.all : catalogNames[catalog]}>{t.search}</ScreenTitle>
      <form
        className={`mb-6 max-w-xl items-center gap-3 ${studio ? "hidden" : "flex"}`}
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <label className="field sketch sketch-thin paper-fill flex flex-1 items-center gap-2 rounded-md px-3">
          <Icon name="search" size={18} className="text-muted" />
          <input
            ref={input}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-text outline-none placeholder:text-muted/70"
          />
        </label>
      </form>
      {linkError && (
        <p role="alert" className="mb-4 font-type text-sm text-text">
          <span className="mr-1 text-blood">✖</span>
          {linkError}
        </p>
      )}
      {pasted || catalogEmbed(text) ? <LinkResult key={text} item={pasted??undefined} url={text} /> : looksLikeLink(text) ? <p className="text-muted">{t.catalogLink}</p> : !text.trim() && history.length > 0 ? (
        <section aria-label={t.recentSearches} className="max-w-xl">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-type text-xs uppercase tracking-[0.2em] text-muted">{t.recentSearches}</h2>
            <button type="button" onClick={() => saveSettings({ searchHistory: [] })} className="font-type text-xs text-muted underline-offset-2 hover:text-text hover:underline">
              {t.clearHistory}
            </button>
          </div>
          <ul className="flex flex-col">
            {history.map((h) => (
              <li key={h} className="group flex items-center gap-2 rounded-md hover:bg-[var(--row-hover)]">
                <button type="button" onClick={() => pick(h)} className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left text-text">
                  <Icon name="history" size={16} className="shrink-0 text-muted" />
                  <span className="truncate">{h}</span>
                </button>
                <button
                  type="button"
                  aria-label={`${t.removeFromHistory}: ${h}`}
                  title={t.removeFromHistory}
                  onClick={() => saveSettings({ searchHistory: history.filter((x) => x !== h) })}
                  className="mr-1 grid h-7 w-7 place-items-center rounded-full text-muted opacity-0 hover:text-text focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Icon name="close" size={13} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : text.trim().length < 2 ? (
        <EmptyState caption={t.emptySearch} />
      ) : !ready ? <Loading /> : (
        <>
          {!term && <p className="text-muted">{t.catalogTextOnly}</p>}
          {!!term && dedicated && !fallback && (
            <div className="catalog-fallback" data-catalog={showOriginals ? catalog : "soundcloud"}>
              <div className="catalog-heading">
                <h2><i />{showOriginals ? catalogNames[catalog] : t.catalogVersions}</h2>
              </div>
              {!!hits?.length && !noNative && (
                <button className="catalog-action" type="button" onClick={() => setDetailKey(showOriginals ? "" : key)}>
                  {showOriginals ? t.catalogVersions : t.catalogOriginals(catalogNames[catalog])}
                </button>
              )}
            </div>
          )}
          {!!term && (catalog === "all" || showOriginals) && available.length > 0 && (
            <>
              {catalog === "all" && <p className="catalog-hint">{t.catalogEnter}</p>}
              <div className={catalog === "all" ? "catalog-grid" : "catalog-single"}>
                {available.map(({ id, result }) => <CatalogResults key={id + term} id={id} query={result} compact={catalog === "all"} />)}
              </div>
            </>
          )}
          {soundcloud && !!term && (
            <>
              {fallback && first && catalog !== "all" && (
                <div className="catalog-fallback" data-catalog="soundcloud">
                  <div className="catalog-heading"><h2><i />SoundCloud</h2></div>
                  <span role="status">{t.catalogFallback(catalogNames[catalog])}</span>
                  <button type="button" className="catalog-action" onClick={() => void first.refetch()} disabled={first.isFetching}>
                    {first.isFetching ? t.loadingMore : t.retry}
                  </button>
                </div>
              )}
              {catalog === "all" && <div className="catalog-heading" data-catalog="soundcloud">
                <h2><i />SoundCloud</h2>
                <button className="catalog-action" type="button" onClick={() => useSettings.getState().setPref("searchCatalog", "soundcloud")}>{t.showAll}</button>
              </div>}
              {q.isPending || (dedicated && noNative && first?.isPending) ? <Loading /> : q.isError && !tracks.length ? (
                <ErrorState error={q.error} onRetry={() => void q.refetch()} />
              ) : !tracks.length ? <EmptyState caption={t.noResults} /> : (
                <TrackList tracks={tracks} source={source} hasMore={q.hasNextPage} loadingMore={q.isFetchingNextPage} onLoadMore={() => void q.fetchNextPage()} label={t.search} />
              )}
            </>
          )}
        </>
      )}
    </Screen>
  );
}
