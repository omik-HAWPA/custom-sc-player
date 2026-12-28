import { songClick } from "@/lib/songClick";
import { playCatalog } from "@/components/player/CatalogPlayer";
import { currentTrack, inRoom, player } from "@/state/player";
import { useEffect, useRef, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { catalogItem, catalogEmbed, catalogNames, type CatalogResult, type CatalogTrack, type ExternalCatalog } from "@shared/catalog";
import type { ImportItem, ImportMatch, Track } from "@shared/types";
import { useT } from "@/i18n";
import { call } from "@/lib/sky";
import { duration } from "@/lib/format";
import { useSettings } from "@/state/settings";
import { useUi, type CatalogIntent } from "@/state/ui";
import Icon from "@/components/ui/Icon";

type Intent = Exclude<CatalogIntent, "original">;
type Request = { tracks: CatalogTrack[]; index: number; intent: Intent };
const placeholder = (url:string):CatalogTrack => ({title:"",artist:"",durationMs:null,url});
let latestPlay = 0;

// Look up metadata only after an action, never on hover or on opening the menu.
function useCatalogAction() {
  const t = useT();
  const [busy, setBusy] = useState("");
  const [fallback, setFallback] = useState<{request: Request; match?: ImportMatch} | null>(null);
  const cache = useRef(new Map<string,Track>());
  const pending = useRef(new Map<string,Promise<ImportMatch>>());
  const alive = useRef(true);
  const menuAction = useRef<((intent: CatalogIntent) => void) | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const ui = useUi.getState();
      if (ui.menu?.catalog?.run === menuAction.current) ui.closeMenu();
    };
  }, []);
  const finish = (track: Track, intent: Intent) => {
    setFallback(null);
    if(intent==="add") return useUi.getState().openPicker(track);
    if(intent==="queue") return player.addToQueue(track);
    if(intent==="next") return player.playNext(track);
    if(inRoom()) return useUi.getState().showToast(t.catalogRoom);
    if(currentTrack()?.id === track.id) return player.toggle();
    player.playFrom([track],0,{kind:"static"},true);
  };
  const run = async (tracks: CatalogTrack[], index: number, intent: CatalogIntent="play")=>{
    const track=tracks[index];
    if(!track || !alive.current) return;
    if(intent==="original") {
      latestPlay++;
      setFallback(null);
      return playCatalog(tracks,index);
    }
    if(intent==="play" && inRoom())return useUi.getState().showToast(t.catalogRoom);
    const id = intent === "play" ? ++latestPlay : latestPlay;
    setFallback(null);
    const hit=cache.current.get(track.url);
    if(hit) return finish(hit,intent);
    const initial=currentTrack();
    setBusy(track.url);
    const item=catalogItem(track);
    let match:ImportMatch|undefined;
    try {
      if(item) {
        const job = pending.current.get(track.url) ?? call("import:match",item);
        pending.current.set(track.url,job);
        match = await job;
      }
    } catch { /* The action can be retried if the metadata lookup fails. */ }
    finally { pending.current.delete(track.url); }
    if(!alive.current) return;
    setBusy(url => url === track.url ? "" : url);
    if(intent==="play" && (latestPlay!==id || initial!==currentTrack()))return;
    if(match?.found?.playability==="ok"){
      cache.current.set(track.url,match.found);
      finish(match.found,intent);
    } else setFallback({request:{tracks,index,intent},match});
  };
  const rowMenu = (tracks: CatalogTrack[], index: number, title: string) => {
    const open = (x:number,y:number) => {
      menuAction.current = (intent) => void run(tracks,index,intent);
      useUi.getState().openCatalogMenu(x,y,title,menuAction.current);
    };
    return {
      onContextMenu: (e:React.MouseEvent<HTMLElement>) => {
        e.preventDefault();
        open(e.clientX,e.clientY);
      },
      onKeyDown: (e:React.KeyboardEvent<HTMLElement>) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
        e.preventDefault();
        const r=e.currentTarget.getBoundingClientRect();
        open(r.left+34,r.top+r.height/2);
      },
    };
  };
  const dialog = fallback && <ChooseTrack {...fallback} close={()=>setFallback(null)}
    retry={()=>void run(fallback.request.tracks,fallback.request.index,fallback.request.intent)}
    choose={track=>{
      cache.current.set(fallback.request.tracks[fallback.request.index]!.url,track);
      finish(track,fallback.request.intent);
    }}/>;
  return {busy,run,dialog,rowMenu};
}

/** Ambiguous matches require a choice. The original service is available on request. */
function ChooseTrack({request, match, close, choose, retry}: {request:Request;match?:ImportMatch; close:()=>void; choose:(track:Track)=>void; retry:()=>void}) {
  const t=useT(), dialog=useRef<HTMLDialogElement>(null);
  const {tracks,index,intent}=request;
  const item=tracks[index]!;
  useEffect(()=>{const modal=dialog.current!; modal.showModal();return ()=>modal.close()},[]);
  const label = { play:t.play, add:t.addToPlaylist, next:t.playNext, queue:t.addToQueue }[intent];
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
        {!match ? (
          <div role="alert">
            {t.catalogMatchError}{" "}
            <button
              type="button"
              className="s-btn"
              onClick={retry}
            >
              {t.retry}
            </button>
          </div>
        ) : !unique.length ? (
          <p>{t.catalogNoMatch}</p>
        ) : (
          unique.map((track) => (
            <button
              type="button"
              className="catalog-track"
              key={track.id}
              title={label}
              onClick={intent==="play"?songClick(()=>choose(track)):()=>choose(track)}
            >
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{track.title}</strong>
                <span className="block truncate text-muted">
                  {track.artist}
                  {track.playability !== "ok" && " · " + t[track.playability]}
                </span>
              </span>
              <span>{duration(track.durationMs)}</span>
              <Icon name={intent==="play"?"play":intent==="add"?"playlistAdd":intent==="next"?"playNext":"queue"} size={17} />
            </button>
          ))
        )}
        <button type="button" className="s-btn mt-2" onClick={()=>{ close(); playCatalog(tracks,index); }}>{t.catalogOriginal}</button>
      </div>
    </dialog>
  );
}

export function LinkResult({url}: { item?: ImportItem; url: string }) {
  const t=useT(), action=useCatalogAction();
  const name=catalogNames[catalogEmbed(url)?.id??"youtube"];
  const tracks=[placeholder(url)];
  return <section className="catalog-card">
    <div {...action.rowMenu(tracks,0,name)}>
    <h2 className="m-2 text-base font-semibold">{name}</h2>
    <p>{t.catalogLinkHint}</p>
    <div className="catalog-link-actions">
      <button className="s-btn" disabled={!!action.busy} onClick={()=>void action.run(tracks,0)}>{action.busy?t.loadingMore:t.play}</button>
      <button className="s-btn" disabled={!!action.busy} onClick={()=>void action.run(tracks,0,"add")}>{t.addToPlaylist}</button>
      <button className="catalog-action" onClick={()=>void action.run(tracks,0,"original")}>{t.catalogOriginal}</button>
    </div>
    </div>
    {action.dialog}
  </section>;
}

interface Props {
  id: ExternalCatalog;
  compact: boolean;
  query: UseQueryResult<CatalogResult>;
}

export default function CatalogResults({ id, compact, query }: Props) {
  const t = useT();
  const name = catalogNames[id];
  const tracks = query.data?.items ?? [];
  const action=useCatalogAction();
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
      {query.isPending ? (
        <p role="status">{t.loadingMore}</p>
      ) : !tracks.length ? (
        <p>{t.noResults}</p>
      ) : (
        <>
        {!compact && <p className="catalog-hint">{t.catalogLinkHint}</p>}
        <ol>
          {tracks.slice(0, compact ? 2 : 10).map((track,index) => (
            <li key={track.url} className="catalog-entry flex items-center gap-1" {...action.rowMenu(tracks,index,track.title)}>
              <button
                type="button"
                className="catalog-track min-w-0 flex-1"
                title={t.catalogOpen(name)}
                aria-busy={action.busy===track.url}
                onClick={songClick(()=>void action.run(tracks,index))}
              >
                {!compact && <span className="catalog-number" aria-hidden="true">{String(index+1).padStart(2,"0")}</span>}
                <span className="min-w-0 flex-1">
                  <strong className="block truncate">{track.title}</strong>
                  <span className="block truncate text-muted">{action.busy===track.url?t.loadingMore:track.artist||name}</span>
                </span>
                {!compact && !!track.durationMs && <span className="text-muted tabular-nums">{duration(track.durationMs)}</span>}
                <Icon name="play" size={15} className="shrink-0 text-muted" />
              </button>
              <button
                type="button"
                className="s-ib shrink-0"
                title={t.addToPlaylist}
                aria-label={t.addToPlaylist + " · " + track.title}
                onClick={() => void action.run(tracks, index,"add")}
              >
                <Icon name="playlistAdd" size={17} />
              </button>
            </li>
          ))}
        </ol>
        </>
      )}
      {action.dialog}
    </section>
  );
}
