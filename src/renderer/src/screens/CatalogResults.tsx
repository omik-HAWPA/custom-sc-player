import { playCatalog } from "@/components/player/CatalogPlayer";
import { useEffect, useRef, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { catalogNames, linkItem, searchUrl, type CatalogResult, type ExternalCatalog } from "@shared/catalog";
import type { ImportItem, ImportMatch } from "@shared/types";
import { useT } from "@/i18n";
import { call } from "@/lib/sky";
import { duration } from "@/lib/format";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { askText } from "@/state/dialog";
import Icon from "@/components/ui/Icon";

/** Only a version explicitly chosen by the user reaches the normal local playlist picker. */
function ChooseTrack({ item, close }: { item: ImportItem; close: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [match, setMatch] = useState<ImportMatch | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void call("import:match", item)
        .then((result) => {
          if (active) setMatch(result);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [item, retry]);
  const options = match ? [...(match.found ? [match.found] : []), ...match.options] : [];
  const unique = options.filter((track, i) => options.findIndex((other) => other.id === track.id) === i);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      className="catalog-choose float-card"
      aria-label={t.catalogChoose}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <div>
        <div className="catalog-heading">
          <h2>{t.catalogChoose}</h2>
          <button type="button" className="s-ib" onClick={close} aria-label={t.cancel}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <p>{[(match?.item ?? item).artist, (match?.item ?? item).title].filter(Boolean).join(" · ")}</p>
        {failed ? (
          <div role="alert">
            {t.catalogMatchError}{" "}
            <button
              type="button"
              className="s-btn"
              onClick={() => {
                setFailed(false);
                setRetry(retry + 1);
              }}
            >
              {t.retry}
            </button>
          </div>
        ) : !match ? (
          <p role="status">{t.loadingMore}</p>
        ) : !unique.length ? (
          <p>{t.catalogNoMatch}</p>
        ) : (
          unique.map((track) => (
            <button
              type="button"
              className="catalog-track"
              key={track.id}
              title={t.addToPlaylist}
              onClick={() => {
                close();
                useUi.getState().openPicker(track);
              }}
            >
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{track.title}</strong>
                <span className="block truncate text-muted">
                  {track.artist}
                  {track.playability !== "ok" && " · " + t[track.playability]}
                </span>
              </span>
              <span>{duration(track.durationMs)}</span>
              <Icon name="playlistAdd" size={17} />
            </button>
          ))
        )}
      </div>
    </dialog>
  );
}

export function LinkResult({ item, url }: { item?: ImportItem; url: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const name = !item ? "Apple Music" : item.ref?.startsWith("spotify:") ? "Spotify" : "YouTube Music";
  return (
    <section className="catalog-card">
      <h2 className="m-2 text-base font-semibold">{name}</h2>
      <button type="button" className="s-btn self-start" onClick={() => playCatalog([{ title: "", artist: "", durationMs: null, url }], 0)}>
        {t.catalogOpen(name)}
      </button>
      {item && (
        <>
          <p>{t.catalogLinkHint}</p>
          <button type="button" className="s-btn self-start" onClick={() => setOpen(true)}>
            <Icon name="playlistAdd" size={16} />
            {t.addToPlaylist}
          </button>
        </>
      )}
      {open && item && <ChooseTrack item={item} close={() => setOpen(false)} />}
    </section>
  );
}

interface Props {
  id: ExternalCatalog;
  text: string;
  compact: boolean;
  query: UseQueryResult<CatalogResult>;
}

export default function CatalogResults({ id, text, compact, query }: Props) {
  const t = useT();
  const name = catalogNames[id];
  const state = query.data?.state ?? "unavailable";
  const tracks = query.data?.items ?? [];
  const failed = state === "limited" || state === "unavailable";
  const [item, setItem] = useState<ImportItem | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");
  const pick = (url: string) => {
    setPicked(url);
    playCatalog([{ title: "", artist: "", durationMs: null, url }], 0);
  };
  const pickSpotify = async () => {
    setWaiting(true);
    setError("");
    try {
      const trackId = await call("catalog:spotify", text);
      if (trackId) pick("spotify:track:" + trackId);
    } catch {
      setError(t.catalogUnavailable);
    } finally {
      setWaiting(false);
    }
  };
  const paste = async () => {
    const link = await askText(t.catalogPaste, t.play, "https://open.spotify.com/track/…", 1024);
    if (!link) return;
    const parsed = linkItem(link);
    if (!parsed) return setError(t.catalogBadLink);
    setError("");
    pick(link);
  };
  return (
    <section className="catalog-card" data-catalog={id} aria-label={name}>
      <div className="catalog-heading">
        <h2>
          <i />
          {name}
        </h2>
        {compact && (
          <button
            className="catalog-action"
            type="button"
            title={t.catalogSwitch(name)}
            aria-label={t.catalogSwitch(name)}
            onClick={() => useSettings.getState().setPref("searchCatalog", id)}
          >
            {t.showAll}
          </button>
        )}
      </div>
      {id === "spotify" && (state === "website" || failed) && !query.isPending ? (
        <>
          <p>{t.catalogSpotifyHint}</p>
          <div className="catalog-spotify">
            <button type="button" className="s-btn" disabled={waiting} onClick={() => void pickSpotify()}>
              {waiting ? t.loadingMore : t.catalogPickSpotify}
            </button>
            <button type="button" className="catalog-action" onClick={() => void paste()}>
              {t.catalogByLink}
            </button>
          </div>
          {picked && (
            <button className="s-btn" onClick={() => setItem(linkItem(picked))}>
              {t.addToPlaylist}
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      ) : query.isPending ? (
        <p role="status">{t.loadingMore}</p>
      ) : failed ? (
        <div>
          <p>{state === "limited" ? t.catalogLimit : t.catalogUnavailable}</p>
          <button type="button" className="catalog-action" onClick={() => void query.refetch()} disabled={query.isFetching}>
            {t.retry}
          </button>
        </div>
      ) : !tracks.length ? (
        <p>{t.noResults}</p>
      ) : (
        <ol>
          {tracks.slice(0, compact ? 2 : 10).map((track) => (
            <li key={track.url} className="flex items-center gap-1">
              <button
                type="button"
                className="catalog-track min-w-0 flex-1"
                title={t.catalogOpen(name)}
                onClick={() => playCatalog(tracks, tracks.indexOf(track))}
              >
                <span className="min-w-0 flex-1">
                  <strong className="block truncate">{track.title}</strong>
                  <span className="block truncate text-muted">{track.artist}</span>
                </span>
                {!compact && !!track.durationMs && <span className="text-muted tabular-nums">{duration(track.durationMs)}</span>}
                <Icon name="play" size={15} className="shrink-0 text-muted" />
              </button>
              <button
                type="button"
                className="s-ib shrink-0"
                title={t.addToPlaylist}
                aria-label={t.addToPlaylist + " · " + track.title}
                onClick={() => setItem({ title: track.title, artist: track.artist, durationMs: track.durationMs })}
              >
                <Icon name="playlistAdd" size={17} />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="catalog-foot">
        <button type="button" className="catalog-action" onClick={() => void call("shell:open", searchUrl(id, text))}>
          {id === "spotify" ? t.catalogBrowser : t.catalogSearch(name)} <Icon name="external" size={13} />
        </button>
      </div>
      {item && <ChooseTrack item={item} close={() => setItem(null)} />}
    </section>
  );
}
