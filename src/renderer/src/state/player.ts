import {tr as translate} from "@/i18n";
import { create } from "zustand";
import { blocked, saveTaste, skipped, useTaste } from "./taste";
import { arrange, observe } from "./smart";
import type { PlayerSnapshot, RepeatMode } from "@shared/ipc";
import type { ErrorCode, Page, QueueSource, Track } from "@shared/types";
import * as engine from "@/audio/engine";
import { getActivity, subscribeActivity } from "@/lib/activity";
import { isHidden } from "@/lib/hidden";
import { call } from "@/lib/sky";
import { useSettings } from "./settings";
import { interruptListen, resetListen, sampleListen } from "./listening";
import { useUi } from "./ui";

export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "error";

interface PlayerStore {
  queue: Track[];
  index: number;
  source: QueueSource;
  shuffle: boolean;
  /** the loaded list in its own order, kept while shuffled (to go back to it) */
  original: Track[] | null;
  /**
   * Track ids still to come, in play order: the rest of a shuffled list, or the list in order after what's loaded.
   * Filled into the queue a few at a time as it plays.
   */
  pending: number[];
  /** where the autopilot's similar tracks begin in the queue, -1 when there are none */
  autoFrom: number;
  status: PlayerStatus;
  error: ErrorCode | null;
  duration: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
}

const HISTORY_LIMIT = 300;
const FILL = 20; // tracks fetched from `pending` at a time
const AHEAD = 3; // keep at least this many tracks queued after the current one
/** Can this track be played (directly, or through another upload that may be found)? */
export const canPlay = (t: Track | undefined) => playable(t);
const playable = (t: Track | undefined): boolean =>
  !!t && !isHidden(t) && (t.playability === "ok" || t.playability === "preview" || (needsSub(t) && useSubs.getState().byTrack[t.id]?.state !== "none"));

// ---- substitutes: another playable upload of a track SoundCloud only streams with DRM (or as a preview) -----------

interface Sub {
  state: "searching" | "found" | "none";
  candidates: Track[];
  pick: number;
  /** "none" because the search failed (timeout, network), not because nothing exists: searched again next time */
  failed?: boolean;
  /** the deep search ("try another upload" ran out of candidates) was done */
  deep?: boolean;
}

/** What was found for each protected track this session (main also remembers it on disk). */
export const useSubs = create<{ byTrack: Record<number, Sub> }>(() => ({ byTrack: {} }));
const setSub = (id: number, sub: Sub) => useSubs.setState((s) => ({ byTrack: { ...s.byTrack, [id]: sub } }));

/** Should this track be played from another upload? (Settings → substitute, and not switched off for this track.) */
export function needsSub(t: Track) {
  const p = useSettings.getState().prefs;
  return p.substitute && t.playability !== "ok" && !p.noSubstitute.includes(t.id);
}

/** The upload that plays instead of `t`, once found. */
export function substituteFor(t: Track): Track | null {
  const s = useSubs.getState().byTrack[t.id];
  return s?.state === "found" ? (s.candidates[s.pick] ?? null) : null;
}

/** For the player bar and the waveform: the track whose sound actually plays. */
export function useStreamTrack(track: Track | null): Track | null {
  const sub = useSubs((s) => (track ? s.byTrack[track.id] : undefined));
  const on = useSettings((s) => !!track && s.prefs.substitute && !s.prefs.noSubstitute.includes(track.id));
  if (!track || track.playability === "ok" || !on || sub?.state !== "found") return track;
  return sub.candidates[sub.pick] ?? track;
}

const pendingSubs = new Map<number, Promise<Track | null>>();

/** Finds (once) the other upload for a protected track; null when there is none. */
function resolveSub(t: Track): Promise<Track | null> {
  const known = useSubs.getState().byTrack[t.id];
  if (known?.state === "found") {
    const pick=known.candidates[known.pick];
    if(pick && !blocked(pick))return Promise.resolve(pick);
    const candidates=known.candidates.filter(c=>!blocked(c));
    setSub(t.id,{...known,candidates,pick:0,state:candidates.length?"found":"none"});
    return Promise.resolve(candidates[0]??null);
  }
  if (known?.state === "none" && !known.failed) return Promise.resolve(null);
  const pending = pendingSubs.get(t.id);
  if (pending) return pending;
  setSub(t.id, { state: "searching", candidates: [], pick: 0 });
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 25_000));
  const run = Promise.race([call("data:alternatives", t.id), timeout])
    .then((list) => {
      const ok = list.filter((c) => !isHidden(c) && !blocked(c));
      setSub(t.id, ok.length ? { state: "found", candidates: ok, pick: 0 } : { state: "none", candidates: [], pick: 0 });
      return ok[0] ?? null;
    })
    .catch(() => {
      setSub(t.id, { state: "none", candidates: [], pick: 0, failed: true });
      return null;
    })
    .finally(() => pendingSubs.delete(t.id));
  pendingSubs.set(t.id, run);
  return run;
}

/** Look for the next track's substitute while this one plays, so the change (and the crossfade) is seamless. */
function prefetchNextSub() {
  const { index, repeat, queue } = get();
  const next = queue[nextIndex(index, repeat === "all")];
  if (next && needsSub(next)) void resolveSub(next);
}

export const usePlayer = create<PlayerStore>(() => ({
  queue: [],
  index: -1,
  source: { kind: "static" },
  shuffle: useTaste.getState().mode !== "off",
  original: null,
  pending: [],
  autoFrom: -1,
  status: "idle",
  error: null,
  duration: 0,
  volume: 0.8,
  muted: false,
  repeat: "off",
}));

/** Position in seconds, ~4 updates a second (from the audio element); kept apart so lists don't re-render. */
export const usePosition = create<{ position: number }>(() => ({ position: 0 }));

export const currentTrack = () => {
  const { queue, index } = usePlayer.getState();
  return queue[index] ?? null;
};
export const useCurrentTrack = () => usePlayer((s) => s.queue[s.index] ?? null);

const set = usePlayer.setState;
const get = usePlayer.getState;

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Tracks added by hand ("play next", "add to queue"): they stay put when the queue is rebuilt. */
const manual = new WeakSet<Track>();
const allowed = (t: Track | undefined) => !!t && playable(t) && !blocked(t);
const emptyNotice = () => useUi.getState().showToast(translate.musicTools.empty);

function plan(){
 const state=get();
 if(remote||!state.shuffle||useTaste.getState().mode!=="smart")return;
 const {index,queue}=state;
 const boundary=state.autoFrom>index+1?state.autoFrom:queue.length;
 const next=queue.slice(index+1,boundary);
 const pinned=next.filter(t=>manual.has(t)&&!blocked(t));
 const pool=next.filter(t=>!manual.has(t)&&!blocked(t));
 if(pool.length<2)return;
 const recent=[...queue.slice(Math.max(0,index-7),index+1),...pinned];
 arrange(pool,recent,ordered=>{
   if(get().queue!==queue||get().index!==index||remote||useTaste.getState().mode!=="smart")return;
   set({queue:[...queue.slice(0,index+1),...pinned,...ordered,...queue.slice(boundary)]});
 });
}
function prune(){
 if(remote){
   if(blockedCurrent()&&useTaste.getState().flags.skip){starts++;engine.pause()}
   return;
 }
 const s=get(),track=currentTrack();
 const before=s.queue.slice(0,s.index+1),future=s.queue.slice(s.index+1);
 const good=future.filter(t=>!blocked(t));
 const autoFrom=s.autoFrom<0?-1:s.queue.slice(0,s.autoFrom).filter((t,i)=>i<=s.index||!blocked(t)).length;
 // Pending IDs are filtered by full identity in append. Keep in-flight batches aligned.
 const pending=s.pending;
 set({queue:[...before,...good],pending,autoFrom});
 if(track&&blocked(track)&&useTaste.getState().flags.skip){
   window.clearTimeout(skipTimer);
   starts++;engine.pause();
   if(good.some(allowed)||pending.length||(s.source.kind!=="static"&&s.source.cursor)){
     void advance(true);
   }else if(s.repeat==="all"&&before.some(allowed))void advance(true);
   else endBlocked();
 }
 plan();
}
function endBlocked(){
 starts++;window.clearTimeout(skipTimer);engine.stop();resetListen();
 set({queue:[],pending:[],index:-1,autoFrom:-1,status:"idle",duration:0,error:null,source:{kind:"static"},original:null});
 usePosition.setState({position:0});emptyNotice();
}


function remember(track: Track) {
  const { history, save } = useSettings.getState();
  save({ history: [track, ...history.filter((t) => t.id !== track.id)].slice(0, HISTORY_LIMIT) });
}

/**
 * A listening room (state/room.ts) takes the controls while this app is in one: the buttons, keys and track menus
 * send their wish to the room, and the room plays it back here through `roomPlayer`. Meanwhile the queue doesn't grow
 * by itself (no autopilot, no crossfade) and a track's end waits for the room's next one.
 */
export interface Remote {
  /** a list started at `index` (or, shuffled, in a random order) */
  playFrom(tracks: Track[], index: number, source: QueueSource, shuffle?: boolean): void;
  toggle(): void;
  play(): void;
  pause(): void;
  next(): void;
  prev(): void;
  seek(seconds: number): void;
  playNext(track: Track): void;
  addToQueue(track: Track): void;
  /** the sleep timer ran out: this app leaves the room (the others play on) */
  sleep(): void;
}
let remote: Remote | null = null;
export const inRoom = () => !!remote;

/** The sleep timer's end: pause — or, in a room, leave it rather than pause everyone. */
export function fallAsleep() {
  if (remote) remote.sleep();
  else engine.pause();
}

/** the sleep timer's "stop at the end of this track": no crossfade, no next track */
let stopAtEnd = false;
let onStopAtEnd: (() => void) | null = null;
export function stopAfterTrack(on: boolean, done?: () => void) {
  stopAtEnd = on;
  onStopAtEnd = on ? (done ?? null) : null;
}

/**
 * The own-lyrics editor is open (typing the words, tapping their times): the track doesn't give way to the next one
 * at its end — no crossfade, no next track; it stops there, so the editor and what's in it stay. Released by the call
 * this returns.
 */
let holds = 0;
export function holdTrack(): () => void {
  holds++;
  let released = false;
  return () => {
    if (!released) holds = Math.max(0, holds - 1);
    released = true;
  };
}

/** bumped on every start: a substitute found late for a track that is no longer current is not played */
let starts = 0;
let suspended = false;

/** Cancel a pending start before handing playback to an embedded service, without losing the queue. */
export function pauseForCatalog() {
  if(remote)return;
  window.clearTimeout(skipTimer);
  const {status}=get();
  if(status==="loading"){
    ++starts;
    suspended=true;
    engine.stop();
    set({status:"paused"});
  }else if(status==="playing")engine.pause();
}
function resumeLocal() {
  if(suspended) start(get().index,{resume:true,startAt:usePosition.getState().position});
  else engine.play();
}

function start(index: number, opts: { autoplay?: boolean; startAt?: number; resume?: boolean } = {}) {
  const track = get().queue[index];
  if (!track) return;
  suspended=false;
  const gen = ++starts;
  const autoplay = opts.autoplay ?? true;
  if (opts.resume) interruptListen();
  else resetListen();
  set({ index, error: null, duration: track.durationMs / 1000 });
  usePosition.setState({ position: opts.startAt ?? 0 });
  if (autoplay) remember(track);
  plan();
  void topUp();
  if (!needsSub(track)) {
    void engine.load(track, { autoplay, startAt: opts.startAt });
    prefetchNextSub();
    return;
  }
  // a protected track: play another upload of it; a preview plays as is if there is none; otherwise skip
  set({ status: "loading" });
  void resolveSub(track).then((alt) => {
    if (gen !== starts) return;
    if (alt && !blocked(alt)) {
      set({ duration: alt.durationMs / 1000 });
      void engine.load(track, { autoplay, startAt: opts.startAt, streamId: alt.id });
    } else if (track.playability === "preview") {
      void engine.load(track, { autoplay, startAt: opts.startAt });
    } else {
      set({ status: "error", error: "unavailable" });
      // not a silent skip: it plays on SoundCloud itself
      useUi.getState().noteSkipped(track);
      window.clearTimeout(skipTimer);
      // in a room: quiet here until the room's next track
      if (!remote) skipTimer = window.setTimeout(() => void advance(true), 600);
      return;
    }
    prefetchNextSub();
  });
}

// ---- whole lists --------------------------------------------------------------------------------------------------

const sourceKey = (s: QueueSource) => JSON.stringify({ ...s, cursor: null });
const idCache = new Map<string, { at: number; ids: number[] }>();
const ID_TTL = 10 * 60_000;

/** Every track id of the list a queue came from (all likes, the whole playlist), cached for a few minutes. */
async function sourceIds(source: QueueSource): Promise<number[]> {
  if (source.kind === "static") return [];
  const key = sourceKey(source);
  const hit = idCache.get(key);
  if (hit && Date.now() - hit.at < ID_TTL) return hit.ids;
  const ids = await call("data:sourceIds", source);
  if(!Array.isArray(ids))return [];
  idCache.set(key, { at: Date.now(), ids });
  return ids;
}
const cachedSourceIds = (source: QueueSource) => {
  const hit = idCache.get(sourceKey(source));
  return hit && Date.now() - hit.at < ID_TTL ? hit.ids : null;
};

/** bumped whenever the queue is rebuilt: a whole-list shuffle that arrives late for an older queue is dropped */
let rebuild = 0;

/**
 * A true shuffle: the rest of the WHOLE list (not just the loaded page) in one uniform random order. What has been
 * played stays, tracks added by hand stay next, everything else is replaced by the shuffled remainder.
 */
async function shuffleWholeList() {
  const gen = ++rebuild;
  const { source } = get();
  let ids: number[];
  try {
    ids = await sourceIds(source);
  } catch {
    return; // keep the shuffle of the loaded tracks
  }
  const now = get();
  if (gen !== rebuild || !now.shuffle || !ids?.length) return;
  const played = new Set(now.queue.slice(0, now.index + 1).map((t) => t.id));
  const keep = now.queue.slice(now.index + 1).filter((t) => manual.has(t));
  for (const t of keep) played.add(t.id);
  if(useTaste.getState().mode==="smart"){
    for(const t of now.queue)played.add(t.id);
    set({pending:shuffled(ids.filter(id=>!played.has(id))),source:{...now.source,cursor:null} as QueueSource});
    plan(); await topUp(true);return;
  }
  set({ queue: [...now.queue.slice(0, now.index + 1), ...keep], pending: shuffled(ids.filter((id) => !played.has(id))), autoFrom: -1 });
  await topUp(true);
}

// ---- keeping the queue filled -------------------------------------------------------------------------------------

let filling:{gen:number;task:Promise<void>}|null=null;

async function fetchPage(source: QueueSource): Promise<Page<Track> | null> {
  switch (source.kind) {
    case "likes":
      if (!source.cursor) return null;
      return source.userId === "me" ? call("data:likes", source.cursor) : call("data:userLikes", source.userId, source.cursor);
    case "userTracks":
      return source.cursor ? call("data:userTracks", source.userId, source.cursor) : null;
    case "playlist":
      return source.cursor ? call("data:playlistTracks", source.playlistId, source.cursor) : null;
    case "search":
      return source.cursor ? ((await call("data:search", source.query, "tracks", source.cursor)) as Page<Track>) : null;
    case "feed":
      return source.cursor ? call("data:feed", source.cursor) : null;
    default:
      return null;
  }
}

const append = (tracks: Track[]) => {
  const fresh = tracks.filter(allowed);
  if (fresh.length) {set({ queue: [...get().queue, ...fresh] });plan()}
  return fresh.length;
};

/**
 * Keeps a few tracks queued ahead. In order: the next ids from `pending`; else the next page of the list (in list
 * order); else the list is really over — repeat "all" starts it again (a fresh shuffle when shuffled), and with
 * repeat off the autopilot continues with similar tracks. The autopilot never steps in while any of the list is left.
 */
function topUp(force=false):Promise<void>{
  if (remote || (!force && get().queue.length-get().index>AHEAD))return Promise.resolve();
  if (filling?.gen===rebuild)return filling.task;
  const gen=rebuild;
  const task=Promise.resolve().then(()=>fill(gen)).finally(()=>{if(filling?.task===task)filling=null});
  filling={gen,task};
  return task;
}

async function fill(gen:number) {
  if(gen!==rebuild||remote)return;
  try {
    for (let guard = 0; guard < 6 && get().queue.length - get().index <= AHEAD; guard++) {
      const s = get();
      if (s.pending.length) {
        const take = s.pending.slice(0, FILL);
        const tracks = await call("data:tracks", take);
        if (gen !== rebuild) return;
        set({ pending: get().pending.slice(take.length) });
        append(tracks);
        continue;
      }
      if (s.source.kind !== "static" && s.source.cursor) {
        const page = await fetchPage(s.source);
        if (gen !== rebuild) return;
        if (!page) break;
        const have = new Set(get().queue.map((t) => t.id));
        set({ source: { ...s.source, cursor: page.next } });
        append(page.items.filter((t) => !have.has(t.id)));
        continue;
      }
      // the list is over
      if (s.repeat === "all") {
        if (s.shuffle && s.source.kind !== "static") {
          const ids = await sourceIds(s.source);
          if (gen !== rebuild) return;
          const current = s.queue[s.index]?.id;
          set({ pending: shuffled(ids.filter((id) => id !== current)) });
          continue;
        }
        break; // in order: advance() wraps around to the first track
      }
      if (!useSettings.getState().prefs.autopilot || (s.source.kind==="playlist" && useTaste.getState().mode==="smart")) break;
      const last = s.queue[s.queue.length - 1];
      if (!last) break;
      const related = await call("data:related", last.id);
      if (gen !== rebuild) return;
      const recent = new Set(get().queue.slice(-200).map((t) => t.id));
      const from = get().queue.length;
      if (!append(related.filter((t) => !recent.has(t.id)))) break;
      if (get().autoFrom < 0) set({ autoFrom: from });
    }
  } catch {
    /* can't grow right now: the queue just ends here */
  }
}

/** Next playable index after `from` (wrapping when allowed), or -1. */
function nextIndex(from: number, wrap: boolean) {
  const { queue } = get();
  for (let i = from + 1; i < queue.length; i++) if (allowed(queue[i])) return i;
  if (wrap) for (let i = 0; i <= from && i < queue.length; i++) if (allowed(queue[i])) return i;
  return -1;
}

// ---- engine → store -----------------------------------------------------------------------------------------------

let skipTimer = 0;

engine.bindEngine({
  loading: () => {
    interruptListen();
    set({ status: "loading" });
  },
  playing: () => {
    set({ status: "playing", error: null });
    const track = currentTrack();
    if (track) sampleListen(track, engine.currentTime(), get().duration);
  },
  paused: () => {
    interruptListen();
    set({ status: get().status === "error" ? "error" : "paused" });
  },
  seeking: interruptListen,
  duration: (d) => set({ duration: d }),
  // nobody sees the time while the window is hidden: no DOM updates then (they kept the GPU process busy)
  time: (t, running) => {
    const track = currentTrack();
    if (running && track && get().status === "playing") sampleListen(track, t, get().duration);
    if (getActivity() !== "hidden") usePosition.setState({ position: t });
  },
  ended: () => {
    resetListen();
    if (stopAtEnd) {
      // the sleep timer's "end of track"
      stopAtEnd = false;
      onStopAtEnd?.();
      if (remote) return remote.sleep();
      engine.seek(0);
      set({ status: "paused" });
      return;
    }
    // in a room the next track is the room's (it starts it for everyone when this one's time is up)
    if (remote) return;
    if (holds) {
      set({ status: "paused" });
      return;
    }
    if (get().repeat === "one" && !blockedCurrent()) {
      engine.seek(0);
      engine.play();
      return;
    }
    void advance(true);
  },
  peekNext: () => {
    const { repeat, index, queue } = get();
    if (repeat === "one" || stopAtEnd || remote || holds) return null;
    const t = queue[nextIndex(index, repeat === "all")];
    if (!t) return null;
    if (!needsSub(t)) return { track: t, streamId: t.id };
    const alt = substituteFor(t);
    if (alt && !blocked(alt)) return { track: t, streamId: alt.id };
    // not found yet: no crossfade into it (the normal change will search and wait)
    return t.playability === "preview" && useSubs.getState().byTrack[t.id]?.state === "none" ? { track: t, streamId: t.id } : null;
  },
  // SoundCloud sent a 30 s preview for a track its list entry called full (the subscription or region changed since
  // the list was read, or it came from history): from now on it's a preview, and another upload is looked for
  snippet: (track) => {
    track.playability = "preview";
    if (!needsSub(track)) return;
    void resolveSub(track).then((alt) => {
      if (!alt || blocked(alt) || currentTrack() !== track || engine.activeStreamId() !== track.id) return;
      set({ duration: alt.durationMs / 1000 });
      void engine.load(track, { autoplay: get().status !== "paused", streamId: alt.id });
    });
  },
  advanced: (track) => {
    const { queue, index } = get();
    let at = queue.indexOf(track, index + 1);
    if (at < 0) at = queue.findIndex((t, i) => i > index && t.id === track.id);
    // with "repeat all" the cross-fade from the last track goes into the first one: the queue starts over
    if (at < 0) at = queue.indexOf(track);
    if (at < 0) at = queue.findIndex((t) => t.id === track.id);
    if (at < 0) return;
    starts++;
    resetListen();
    const alt = needsSub(track) ? substituteFor(track) : null;
    set({ index: at, error: null, duration: (alt ?? track).durationMs / 1000 });
    usePosition.setState({ position: 0 });
    remember(track);
    plan();
    void topUp();
    prefetchNextSub();
  },
  error: (code) => {
    set({ status: "error", error: code });
    // a track SoundCloud won't stream to us (DRM, region): skip it; network trouble waits for "retry" (in a room it
    // just stays quiet here until the room's next track)
    if (!remote && (code === "unavailable" || code === "not_found")) {
      window.clearTimeout(skipTimer);
      skipTimer = window.setTimeout(() => void advance(true), 1200);
    }
  },
});

subscribeActivity(() => {
  if (getActivity() !== "hidden") usePosition.setState({ position: engine.currentTime() });
});

function blockedCurrent(){const t=currentTrack();return !!t&&!!blocked(t)}
async function advance(auto: boolean) {
  const gen=starts;
  if (nextIndex(get().index,false)<0) await topUp(true);
  if(gen!==starts || remote)return;
  const { index, repeat } = get();
  const next = nextIndex(index, repeat === "all" || !auto);
  if (next >= 0) start(next);
  else if(blockedCurrent()) endBlocked();
  else {
    engine.pause();
    engine.seek(0);
    set({ status: "paused" });
  }
}

// ---- actions ------------------------------------------------------------------------------------------------------

export const player = {
  /** Play `tracks` from `index`; `source` lets the queue keep loading (or shuffle) the whole list it came from. */
  playFrom(tracks: Track[], index: number, source: QueueSource, explicit=false) {
    if(!remote && tracks[index] && !explicit && source.kind!=="search" && blocked(tracks[index]!)){
      index=tracks.findIndex((t,i)=>i>=index&&allowed(t));
      if(index<0){emptyNotice();return}
    }
    const target = tracks[index];
    if (!target) return;
    if (remote) return remote.playFrom(tracks, index, source);
    rebuild++;
    if (get().shuffle) {
      const rest = shuffled(tracks.filter((t, i) => i !== index && allowed(t)));
      set({ queue: [target, ...rest], original: [...tracks], pending: [], source, autoFrom: -1 });
      start(0);
      void shuffleWholeList();
    } else {
      const available=tracks.filter((t,i)=>i===index||!blocked(t));
      index=available.indexOf(target);
      set({ queue: available, original: null, pending: [], source, autoFrom: -1 });
      start(index);
    }
  },
  /** The Shuffle button of a list: shuffle on, a random first track from the whole list when it's known. */
  async shuffleFrom(tracks: Track[], source: QueueSource) {
    // in a room: the whole list in a random order
    if (remote) return remote.playFrom(tracks, 0, source, true);
    const gen = ++rebuild;
    if(useTaste.getState().mode==="off")saveTaste({mode:"random"});
    set({ shuffle: true });
    let first = shuffled(tracks.filter(allowed))[0];
    try {
      // a whole-list pick when the ids come quickly (a playlist always does; huge likes may take longer)
      const ids = await Promise.race([sourceIds(source), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
      if (gen !== rebuild) return;
      if (ids?.length) {
        const picks = await call("data:tracks", shuffled(ids).slice(0, 5));
        const pick = picks.find(allowed);
        if (pick) first = pick;
      }
    } catch {
      /* fall back to a loaded track */
    }
    if(gen!==rebuild)return;
    if(!first){emptyNotice();return}
    const chosen = first;
    const index = tracks.findIndex((t) => t.id === chosen.id);
    player.playFrom(index >= 0 ? tracks : [chosen, ...tracks], index >= 0 ? index : 0, source);
  },
  jumpTo(index: number) {
    if (remote) return;
    if (allowed(get().queue[index])) start(index);
  },
  toggle() {
    if (remote) return remote.toggle();
    const { status, index } = get();
    if (index < 0) return;
    if (status === "playing" || status === "loading") engine.pause();
    else if (status === "error") start(index);
    else resumeLocal();
  },
  play: () => (remote ? remote.play() : resumeLocal()),
  pause: () => (remote ? remote.pause() : engine.pause()),
  next: () => {
    if(remote)return remote.next();
    const t=currentTrack();
    if(t&&engine.currentTime()<Math.min(35,get().duration*.5))skipped(t.id);
    void advance(false);
  },
  /** Back to the start if more than 3 s in, otherwise the previous playable track. */
  prev() {
    if (remote) return remote.prev();
    const { index, queue } = get();
    if (engine.currentTime() > 3) {
      engine.seek(0);
      return;
    }
    for (let i = index - 1; i >= 0; i--) if (allowed(queue[i])) return start(i);
    engine.seek(0);
  },
  seek(seconds: number) {
    if (remote) return remote.seek(seconds);
    engine.seek(seconds);
    usePosition.setState({ position: seconds });
  },
  seekBy(delta: number) {
    player.seek(Math.min(get().duration, Math.max(0, engine.currentTime() + delta)));
  },
  setVolume(volume: number) {
    const v = Math.max(0, Math.min(1, volume));
    set({ volume: v, muted: v === 0 ? get().muted : false });
    engine.setVolume(v, get().muted);
    saveVolume();
  },
  toggleMute() {
    set({ muted: !get().muted });
    engine.setVolume(get().volume, get().muted);
    saveVolume();
  },
  /**
   * Shuffle on: the loaded tracks are shuffled at once (no pause in the music), then the whole list is fetched and
   * the rest of the queue becomes a uniform shuffle of all of it. Off: back to list order, right after the track
   * that is playing.
   */
  toggleShuffle(want?: "off"|"random"|"smart") {
    // the room's order is the host's
    if (remote) return;
    const s = get();
    const mode=want??(!s.shuffle?"random":useTaste.getState().mode==="random"?"smart":"off");
    saveTaste({mode});
    const current = s.queue[s.index];
    const played = s.queue.slice(0, s.index + 1);
    const upcoming = s.queue.slice(s.index + 1).filter((t,i)=>mode!=="smart"||s.source.kind!=="playlist"||
      s.autoFrom<0||i+s.index+1<s.autoFrom||manual.has(t));
    const keep = upcoming.filter((t) => manual.has(t));
    rebuild++;
    if(mode!=="off") {
      const rest = shuffled(upcoming.filter((t) => !manual.has(t) && !blocked(t)));
      set({ shuffle: true, original: s.original ?? s.queue.filter((t) => !manual.has(t)), queue: [...played, ...keep, ...rest], pending: shuffled(s.pending), autoFrom: -1 });
      plan();void shuffleWholeList();
      return;
    }
    const ids = cachedSourceIds(s.source);
    const at = current && ids ? ids.indexOf(current.id) : -1;
    if (ids && at >= 0) {
      // the list order after the current track, filled as it plays (the cursor isn't needed any more)
      set({ shuffle: false, original: null, queue: [...played, ...keep], pending: ids.slice(at + 1), source: { ...s.source, cursor: null } as QueueSource, autoFrom: -1 });
    } else {
      const list = s.original ?? [];
      const pos = current ? list.findIndex((t) => t.id === current.id) : -1;
      set({ shuffle: false, original: null, queue: [...played, ...keep, ...(pos >= 0 ? list.slice(pos + 1).filter(t=>!blocked(t)) : [])], pending: [], autoFrom: -1 });
    }
    void topUp(true);
  },
  cycleRepeat() {
    if (remote) return;
    const order: RepeatMode[] = ["off", "all", "one"];
    set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] });
  },
  playNext(track: Track) {
    if(blocked(track))return emptyNotice();
    if (remote) return remote.playNext(track);
    const { queue, index, autoFrom } = get();
    if (index < 0) return player.playFrom([track], 0, { kind: "static" });
    const item = { ...track };
    manual.add(item);
    const q = [...queue];
    // after the current track and any tracks already added by hand
    let at = index + 1;
    while (at < q.length && manual.has(q[at]!)) at++;
    q.splice(at, 0, item);
    set({ queue: q, autoFrom: autoFrom >= at ? autoFrom + 1 : autoFrom });
  },
  addToQueue(track: Track) {
    if(blocked(track))return emptyNotice();
    if (remote) return remote.addToQueue(track);
    const { queue, index, autoFrom } = get();
    if (index < 0) return player.playFrom([track], 0, { kind: "static" });
    const item = { ...track };
    manual.add(item);
    // before the autopilot's suggestions, if there are any
    const q = [...queue];
    const at = autoFrom >= 0 ? autoFrom : q.length;
    q.splice(at, 0, item);
    set({ queue: q, autoFrom: autoFrom >= 0 ? autoFrom + 1 : -1 });
  },
  removeAt(i: number) {
    const { queue, index, autoFrom } = get();
    if (remote || i === index || i < 0 || i >= queue.length) return;
    set({ queue: queue.filter((_, k) => k !== i), index: i < index ? index - 1 : index, autoFrom: autoFrom > i ? autoFrom - 1 : autoFrom });
  },
  /** Drag in the queue panel: move upcoming item `from` to `to` (queue indexes). */
  move(from: number, to: number) {
    const { queue, index } = get();
    if (remote || from === to || from === index || to <= index) return;
    const q = [...queue];
    const [item] = q.splice(from, 1);
    q.splice(to, 0, item!);
    set({ queue: q });
  },
  clearUpcoming() {
    if (remote) return;
    rebuild++;
    const { queue, index } = get();
    set({ queue: queue.slice(0, index + 1), pending: [], source: { kind: "static" }, autoFrom: -1 });
  },
  retry() {
    const { index } = get();
    if (index >= 0) start(index, { startAt: usePosition.getState().position, resume: true });
  },
  /** "Wrong version?": the next found upload for the current protected track, from the start. */
  /**
   * The next found upload of a substituted track (the current one when none is given). At the end of the list the
   * search runs once more, deeper; null when there is no other upload. The current track restarts with the new one.
   */
  async tryAnotherVersion(track?: Track): Promise<{ upload: Track; at: number; of: number } | null> {
    const t = track ?? currentTrack();
    let s = t ? useSubs.getState().byTrack[t.id] : undefined;
    if (!t || !s || s.state !== "found") return null;
    if (s.pick + 1 >= s.candidates.length && !s.deep) {
      const more = await call("data:alternatives", t.id, true).catch(() => [] as Track[]);
      const now = useSubs.getState().byTrack[t.id];
      if (!now || now.state !== "found") return null;
      const fresh = more.filter((c) => !isHidden(c) && !now.candidates.some((x) => x.id === c.id));
      s = { ...now, candidates: [...now.candidates, ...fresh], deep: true };
      setSub(t.id, s);
    }
    if (s.candidates.length < 2) return null;
    const pick = (s.pick + 1) % s.candidates.length;
    setSub(t.id, { ...s, pick });
    const { queue, index } = get();
    if (queue[index]?.id === t.id) start(index);
    return { upload: s.candidates[pick]!, at: pick + 1, of: s.candidates.length };
  },
  /** Substitute this track or not (the menu); the current track restarts with the new choice. */
  setSubstitute(track: Track, on: boolean) {
    const { prefs, setPref } = useSettings.getState();
    setPref("noSubstitute", on ? prefs.noSubstitute.filter((id) => id !== track.id) : [...prefs.noSubstitute.filter((id) => id !== track.id), track.id]);
    const { queue, index } = get();
    if (queue[index]?.id === track.id) start(index);
  },
};

// ---- a listening room drives the player ---------------------------------------------------------------------------

type Saved = Pick<PlayerStore, "queue" | "index" | "source" | "original" | "pending" | "autoFrom" | "shuffle" | "repeat"> & { position: number };
let beforeRoom: Saved | null = null;

/** What state/room.ts plays with while the app is in a room (the actions above go to the room instead). */
export const roomPlayer = {
  /** In a room from now on: what played before is kept, to come back to after. */
  enter(r: Remote) {
    if (!remote) {
      const s = get();
      beforeRoom = { queue: s.queue, index: s.index, source: s.source, original: s.original, pending: s.pending, autoFrom: s.autoFrom, shuffle: s.shuffle, repeat: s.repeat, position: engine.currentTime() };
    }
    remote = r;
  },
  /** Out of the room: back to what played before (paused where it was). */
  leave() {
    if (!remote) return;
    remote = null;
    engine.setRate(1);
    const b = beforeRoom;
    beforeRoom = null;
    rebuild++;
    engine.pause();
    if (!b || b.index < 0) {
      set({ queue: [], index: -1, original: null, pending: [], source: { kind: "static" }, autoFrom: -1, status: "idle" });
      engine.stop();
      return;
    }
    set({ queue: b.queue, index: b.index, source: b.source, original: b.original, pending: b.pending, autoFrom: b.autoFrom, shuffle: b.shuffle, repeat: b.repeat });
    start(b.index, { autoplay: false, startAt: b.position });
  },
  /** The room's track, from `at` seconds, playing or waiting. */
  load(track: Track, at: number, playing: boolean) {
    rebuild++;
    set({ queue: [track], index: -1, original: null, pending: [], source: { kind: "static" }, autoFrom: -1 });
    if(blocked(track)){
      starts++;engine.stop();resetListen();
      set({index:0,status:"paused",duration:track.durationMs/1000,error:null});
      return;
    }
    start(0, { autoplay: playing, startAt: at });
  },
  play: () => {if(!blockedCurrent())engine.play()},
  pause: () => engine.pause(),
  seek(seconds: number) {
    engine.seek(seconds);
    usePosition.setState({ position: seconds });
  },
  /** a touch faster or slower for a few seconds, to meet the room without a jump */
  setRate: (rate: number) => engine.setRate(rate),
  /** where this app is in the track, seconds */
  time: () => engine.currentTime(),
};

// ---- persistence (phase 2 restores this on start) -----------------------------------------------------------------

export function snapshot(): PlayerSnapshot | null {
  const s = get();
  if (s.index < 0) return null;
  return {
    queue: s.queue,
    original: s.original,
    index: s.index,
    source: s.source,
    position: engine.currentTime(),
    volume: s.volume,
    muted: s.muted,
    repeat: s.repeat,
  };
}

/** Volume and mute are remembered between runs (settings.json); written once the slider settles. */
let volumeTimer = 0;
function saveVolume() {
  window.clearTimeout(volumeTimer);
  volumeTimer = window.setTimeout(() => {
    const { volume, muted } = get();
    useSettings.getState().save({ volume, muted });
  }, 300);
}

/** At start: the remembered volume. */
export function initVolume() {
  const { volume, muted } = useSettings.getState();
  set({ volume: Math.max(0, Math.min(1, volume)), muted });
  engine.setVolume(get().volume, get().muted);
}

useTaste.subscribe((s,p)=>{
 if(s.list!==p.list && s.list.some(b=>!p.list.includes(b)))prune();
 if(s.w!==p.w||s.audio!==p.audio||s.skips!==p.skips)plan();
 if(s.w.analysis!==p.w.analysis)observe(currentTrack()??undefined,get().status==="playing");
});
usePlayer.subscribe((s,p)=>{
 if(s.status!==p.status||s.queue[s.index]!==p.queue[p.index])observe(s.queue[s.index],s.status==="playing");
});

// dev only: inspect the queue from DevTools (window.__player.getState()) and drive it (window.__actions.playFrom(…))
if (import.meta.env.DEV) Object.assign(window, { __player: usePlayer, __actions: player });
