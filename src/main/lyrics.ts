import { setTimeout as wait } from "node:timers/promises";
import { LyricsCache, within } from "./lyrics-cache";
import { join } from "node:path";
import { app, net } from "electron";
import type { Lyrics, LyricsHit, Provider,SourceOptions,LyricRequest } from "@shared/types";
import { randomUUID } from "node:crypto";
import { adjust, betterKey, canUse, compare, options, remote, report, type Result } from "./lyric-sources";
import { clean, norm } from "../shared/taste";
import { parseTtml } from "./ttml";
import { normalize, primaryArtist } from "./soundcloud/match";
import { JsonFile } from "./store/json-file";
import { log } from "./system/log";

// Only explicit selections survive clearing the automatic result cache.
const API = "https://lrclib.net/api";
const UA = () => `sc player/${app.getVersion()} (https://github.com/waterlilo/sc-player)`;

interface Raw {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string | null;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

export type LyricsQuery=LyricRequest;

/** LRCLIB said "busy" (503): that step is skipped, and a search that found nothing is not remembered. */
class Busy extends Error {}


// at most 3 requests to LRCLIB at a time: a song's lookups start together, but LRCLIB is free and often busy
let lrclibActive = 0;
const lrclibWaiting: (() => void)[] = [];
async function lrclibSlot<T>(run: () => Promise<T>): Promise<T> {
  if (lrclibActive >= 3) await new Promise<void>((r) => lrclibWaiting.push(r));
  lrclibActive++;
  try {
    return await run();
  } finally {
    lrclibActive--;
    lrclibWaiting.shift()?.();
  }
}

/**
 * One LRCLIB request. Busy (503 / 429) or a dropped connection is tried twice more after a pause (LRCLIB sits behind
 * Cloudflare, which is slow and flaky from some networks) before the step gives up. `signal`: the answer is no longer
 * needed (another source already had the words).
 */
async function get<T>(path: string, params: Record<string, string | number>, signal?: AbortSignal): Promise<T | null> {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const last = attempt === 2;
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(5000);
      res = await lrclibSlot(() => {
        signal?.throwIfAborted();
        return net.fetch(url.href, { headers: { "User-Agent": UA(), Accept: "application/json" }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      });
    } catch (err) {
      if (last || signal?.aborted) throw err;
      await wait(1500 * (attempt + 1), undefined, { signal });
      continue;
    }
    report("lrclib",res.status);
    if (res.status === 404) return null;
    // a miss by artist and title makes LRCLIB ask other sources, and it answers 503 when they don't come through in
    // time: a miss all the same (only the free-text search's 503 means LRCLIB itself is busy)
    if (res.status === 503 && (path === "/get" || "artist_name" in params)) return null;
    if (res.status === 503 || res.status === 429) {
      if (last) throw new Busy(`LRCLIB is busy (${res.status})`);
      await wait(700 * (attempt + 1), undefined, { signal });
      continue;
    }
    if (!res.ok) throw new Error(`LRCLIB answered ${res.status}`);
    return (await res.json()) as T;
  }
}

/** "[01:02.34] words" lines; a line may carry several times. */
export function parseLrc(lrc: string): { t: number; text: string }[] {
  const lines: { t: number; text: string }[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!times.length) continue;
    const text = row.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of times) {
      const frac = m[3] ? Number(m[3]) / 10 ** m[3].length : 0;
      lines.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac, text });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

const toLyrics = (r: Raw): Lyrics => ({
  id: r.id,
  artist: r.artistName,
  title: r.trackName,
  synced: r.syncedLyrics ? parseLrc(r.syncedLyrics) : null,
  plain: r.plainLyrics?.trim() || null,
  instrumental: r.instrumental,
  source: "lrclib",
});

const toHit = (r: Raw): LyricsHit => ({ source: "lrclib", id: r.id, artist: r.artistName, title: r.trackName, album: r.albumName ?? "", durationMs: Math.round(r.duration * 1000), synced: !!r.syncedLyrics });

/** The title without SoundCloud's noise: bracketed "official video", "prod.", featurings ("feat. x", "w/ lil tracy"). */
export function cleanTitle(title: string) {
  return title
    .replace(/[([{][^)\]}]*\b(official|video|audio|lyrics?|visuali[sz]er|prod|free|download|out now|premiere|explicit|clean|hq|hd)\b[^)\]}]*[)\]}]/gi, " ")
    .replace(/[([{]\s*(w\/|\/w|with\s)[^)\]}]*[)\]}]/gi, " ")
    .replace(/\s(feat|ft|featuring)\.?\s.*$/i, "")
    .replace(/\s(w\/|\/w)\s?.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Name pairs to try, most likely first: "Artist - Title" read from the title, then the credits as they are. */
function variants(q: LyricsQuery): { artist: string; title: string }[] {
  const title = cleanTitle(q.title);
  const out: { artist: string; title: string }[] = [];
  // fans' uploads put "Artist - Title" in the title and the credited artist is just the uploader
  const dash = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) out.push({ artist: dash[1]!.trim(), title: cleanTitle(dash[2]!) });
  out.push({ artist: q.artist, title }, { artist: primaryArtist(q.artist), title });
  if (dash) out.push({ artist: q.artist, title: cleanTitle(dash[2]!) });
  // "Title - Artist" (the uploader's own name last): "pls dont die. - overtonight"
  if (dash && normalize(dash[2]!).includes(normalize(primaryArtist(q.artist)))) out.push({ artist: dash[2]!.trim(), title: cleanTitle(dash[1]!) });
  const seen = new Set<string>();
  return out.filter((v) => v.artist && v.title && !seen.has(`${v.artist}|${v.title}`) && seen.add(`${v.artist}|${v.title}`));
}

// ---- Better Lyrics and Unison --------------------------------------------------------------------------------------

const BETTER = "https://api.betterlyrics.org/getLyrics";
const UNISON = "https://unison.boidu.dev";
/** after a 429, Better Lyrics is left alone until then (its Retry-After) */
let betterQuietUntil = 0;

/** TTML into our shape; null when it holds no lines. */
function fromTtml(ttml: string, artist: string, title: string, source: "betterlyrics" | "unison", id = 0): Lyrics | null {
  const lines = parseTtml(ttml);
  if (!lines.length) return null;
  return {
    id,
    artist,
    title,
    synced: lines.map((l) => ({ t: l.t, text: l.text, ...(l.words?.length ? { words: l.words } : {}) })),
    plain: lines.map((l) => l.text).join("\n"),
    instrumental: false,
    source,
  };
}

/** Better Lyrics by artist, title and length (whole seconds, as its cache is keyed); null on a miss or any trouble. */
async function betterLyrics(v: { artist: string; title: string }, seconds: number, signal: AbortSignal): Promise<Lyrics | null> {
  if (!seconds || Date.now() < betterQuietUntil) return null;
  const url = new URL(BETTER);
  url.searchParams.set("s", v.title);
  url.searchParams.set("a", v.artist);
  url.searchParams.set("d", String(seconds));
  try {
    const key=betterKey();
    const res = await net.fetch(url.href, { headers: { "User-Agent": UA(), Accept: "application/json",...(key?{"X-API-Key":key}:{}) },redirect:"error", signal });
    report("betterlyrics",res.status);
    if (res.status === 429) {
      betterQuietUntil = Date.now() + Math.max(1, Number(res.headers.get("retry-after")) || 30) * 1000;
      return null;
    }
    // A public cache miss can return 401 or 404.
    if (!res.ok) return null;
    const body = (await res.json()) as { ttml?: unknown };
    return typeof body.ttml === "string" ? fromTtml(body.ttml, v.artist, v.title, "betterlyrics") : null;
  } catch {
    if(!signal.aborted)report("betterlyrics",0);
    return null;
  }
}

interface UnisonHit {
  id: number;
  song: string;
  artist: string;
  duration: number;
  matchScore?: number;
  effectiveScore?: number;
}

async function unisonHits(text: string, signal: AbortSignal): Promise<UnisonHit[]> {
  const search = new URL(`${UNISON}/lyrics/search`);
  search.searchParams.set("q", text.slice(0, 200));
  const res = await net.fetch(search.href, { headers: { "User-Agent": UA(), Accept: "application/json" }, signal });
  report("unison",res.status);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Unison ${res.status}`);
  const hits = ((await res.json()) as { data?: UnisonHit[] }).data ?? [];
  return hits.filter((h) => Number.isSafeInteger(h.id) && h.id > 0 && typeof h.artist === "string" && typeof h.song === "string" && Number.isFinite(h.duration));
}

async function unisonRecord(hit: Pick<LyricsHit, "id" | "artist" | "title">, signal: AbortSignal) {
  const one = await net.fetch(`${UNISON}/lyrics/${hit.id}`, { headers: { "User-Agent": UA(), Accept: "application/json" }, signal });
  if (one.status === 404) return null;
  if (!one.ok) throw new Error(`Unison ${one.status}`);
  const data = ((await one.json()) as { data?: { lyrics?: unknown } }).data;
  return typeof data?.lyrics === "string" ? fromTtml(data.lyrics, hit.artist, hit.title, "unison", hit.id) : null;
}

// ---- remembered answers ------------------------------------------------------------------------------------------

const found = new LyricsCache();
// Older versions saved the LRCLIB id as a number. Keep those picks readable.
type RecordPick = Pick<LyricsHit, "id" | "source" | "artist" | "title" | "token"> & {snapshot?:Lyrics};
const choices=new Map<string,{trackId:number;lyric:Lyrics}>();
type Entry={id:number;at:number;lyric:Lyrics};
let cache:JsonFile<{entries:Entry[]}>|undefined;
const disk=()=>cache??=new JsonFile<{entries:Entry[]}>(join(app.getPath("userData"),"lyric-results.json"),{entries:[]},1200);
export function clearLyrics(){
  found.clear();
  choices.clear();
  disk().patch({entries:[]});
}
export function lyricOptions(change?:SourceOptions,key?:string,client?:string){
  const info=options(change,key,client);
  if(change)clearLyrics();
  return info;
}
type Picks = { byTrack: Record<string, number | RecordPick> };
let picks: JsonFile<Picks> | null = null;
const pickFile = () => (picks ??= new JsonFile<Picks>(join(app.getPath("userData"), "lyrics-picks.json"), { byTrack: {} }, 1000));

// ---- words of one's own ------------------------------------------------------------------------------------------

/** Words the user pasted for a track (lyrics-own.json): shown before anything found. */
let own: JsonFile<{ byTrack: Record<string, { text: string; at: number }> }> | null = null;
const ownFile = () => (own ??= new JsonFile<{ byTrack: Record<string, { text: string; at: number }> }>(join(app.getPath("userData"), "lyrics-own.json"), { byTrack: {} }, 1000));

/** Pasted words as lyrics: timed lines when they carry LRC times ("[01:23.45] …"), else plain lines. */
function ownLyrics(q: { artist: string; title: string }, text: string): Lyrics {
  const timed = parseLrc(text).filter((l) => l.text);
  const plain = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\[[^\]]*\]/g, "").trim())
    .filter(Boolean)
    .join("\n");
  return { id: 0, original: text, artist: q.artist, title: q.title, synced: timed.length > 0 ? timed : null, plain: timed.length ? plain || null : text, instrumental: false, source: "own" };
}

/** All own words, for the backup and sync. */
export const ownLyricsData = () => ({ ...ownFile().get().byTrack });

let onOwnChange: (() => void) | null = null;
/** Called after own words change here (sync sends them a little later). */
export const onOwnLyricsChange = (fn: () => void) => (onOwnChange = fn);

/** Own words as merged with the other devices (main/sync): they replace these; changed tracks are looked up again. */
export function applyOwnLyrics(byTrack: Record<string, { text: string; at: number }>) {
  const was = ownFile().get().byTrack;
  for (const id of new Set([...Object.keys(was), ...Object.keys(byTrack)])) if (was[id]?.text !== byTrack[id]?.text) found.delete(Number(id));
  ownFile().patch({ byTrack });
}

/** Own words from a backup, for tracks that have none here; how many were added. */
export function mergeOwnLyrics(from: Record<string, { text: string; at: number }>): number {
  const byTrack = { ...ownFile().get().byTrack };
  let n = 0;
  for (const [id, v] of Object.entries(from)) {
    if (byTrack[id] || !/^\d{1,16}$/.test(id) || typeof v?.text !== "string" || !v.text.trim() || v.text.length > 30_000) continue;
    byTrack[id] = { text: v.text, at: Number(v.at) || Date.now() };
    found.delete(Number(id));
    n++;
  }
  if (n) {
    ownFile().patch({ byTrack });
    onOwnChange?.();
  }
  return n;
}

/** The user's own words for a track, as typed (sent for review from here). */
export const ownText = (trackId: number) => ownFile().get().byTrack[String(trackId)]?.text ?? null;

// ---- lyrics people made (approved by the moderator, on sc player's server) ----------------------------------------

type Community = (trackId: number) => Promise<{ lrc: string; by: string } | null>;
let community: Community | null = null;
/** where approved lyrics come from (main/social) */
export const setCommunityLyrics = (fn: Community) => (community = fn);
/** Someone's timed words, signed with their name. */
export const communityLyrics = (q: { artist: string; title: string }, lrc: string, by: string): Lyrics => ({ ...ownLyrics(q, lrc), source: "community", by });
/** Look the words up again next time (approved ones changed). */
export const forgetLyrics = (trackId: number) => {
  found.delete(trackId);
  disk().patch({entries:disk().get().entries.filter(e=>e.id!==trackId)});
};

/** The user's own words for a track (`text` null: back to what's found). The words now shown, or null to look again. */
export function setOwnLyrics(q: { trackId: number; artist: string; title: string }, text: string | null): Lyrics | null {
  const byTrack = { ...ownFile().get().byTrack };
  if (text?.trim()) byTrack[String(q.trackId)] = { text: text.trim(), at: Date.now() };
  else delete byTrack[String(q.trackId)];
  ownFile().patch({ byTrack });
  onOwnChange?.();
  found.delete(q.trackId);
  return text?.trim() ? ownLyrics(q, text.trim()) : null;
}

/** Local edits take priority even when an automatic request was already in flight. */
export async function lyricsFor(q: LyricsQuery): Promise<Lyrics | null> {
  const local = ownText(q.trackId);
  if (local) return ownLyrics(q, local);
  try {
    return await found.load(q.trackId, (signal) => lookUp(q, signal));
  } catch (error) {
    const changed = ownText(q.trackId);
    if (changed) return ownLyrics(q, changed);
    throw error;
  }
}

async function record(pick: number | RecordPick, signal: AbortSignal): Promise<Lyrics | null> {
  if(typeof pick!=="number"&&pick.snapshot)return pick.snapshot;
  if (typeof pick !== "number" && pick.source === "unison") return unisonRecord(pick, signal);
  const id = typeof pick === "number" ? pick : pick.id;
  const raw = await get<Raw>(`/get/${id}`, {}, signal);
  if (!raw || !(raw.syncedLyrics || raw.plainLyrics?.trim() || raw.instrumental)) return null;
  return toLyrics(raw);
}

async function lookUp(q:LyricsQuery,signal:AbortSignal){
  const pick=pickFile().get().byTrack[String(q.trackId)];
  if(pick){
    const result=await within(record(pick,signal),AbortSignal.any([signal,AbortSignal.timeout(3000)]));
    if(result)return result;
  }
  if(!options().automatic)return null;
  const cached=disk().get().entries.find(v=>v.id===q.trackId&&Date.now()-v.at<7*86400000);
  if(cached)return cached.lyric;
  const [best]=await ranked(q,signal);
  signal.throwIfAborted();
  if(!best)return null;
  const lyric=best.lyric;
  if(JSON.stringify(lyric).length<=120000){
    const entries=[{id:q.trackId,lyric,at:Date.now()},...disk().get().entries.filter(v=>v.id!==q.trackId)];
    disk().patch({entries:entries.slice(0,40)});
  }
  return lyric;
}

async function ranked(q:LyricsQuery,signal:AbortSignal,manual?:{text:string;source?:Provider|"auto"}){
  const config=options();
  const only=manual?manual.source||"auto":config.only;
  const enabled=config.order.filter(id=>!config.off.includes(id)&&canUse(id)&&(only==="auto"||only===id));
  const exact={artist:q.artist,title:q.title};
  const all=[exact,...variants(q)];
  const first=all.find((v,i)=>i>0&&clean(v.title))??exact;
  const features=q.title.match(/\b(?:feat(?:uring)?|ft)\.?\s+([^\])}]+)/i)?.[1]?.trim();
  if(features)all.push({artist:features,title:clean(first.title)});
  const pairs=[exact,first,{artist:primaryArtist(first.artist),title:clean(first.title)},
    ...(features?[{artist:features,title:clean(first.title)}]:[]),
    {artist:norm(primaryArtist(first.artist)),title:norm(clean(first.title))}];
  const wanted=new Set<string>();
  const output=new Map<string,Result & {rank:number;match:number;words:boolean}>();
  const add=(r:Result)=>{
    const l=r.lyric;
    if(!l.source||l.source==="own"||!(l.plain||l.synced?.length||l.instrumental))return;
    const fit=compare(q,all,{artist:l.artist,title:l.title,album:r.album,durationMs:r.durationMs});
    if(!manual&&!fit.same)return;
    const lyric=adjust(l,fit);
    const words=!!lyric.synced?.some(line=>line.words&&line.words.length>1);
    const quality=words?21:lyric.synced?.length?10:lyric.instrumental?-8:0;
    const rank=fit.score+quality-config.order.indexOf(l.source)*.65;
    const id=[l.source,l.id,l.title,l.artist,r.durationMs].join("|");
    if((output.get(id)?.rank??-Infinity)<rank)output.set(id,{...r,lyric,rank,match:fit.score,words});
  };
  const sorted=()=>[...output.values()].sort((a,b)=>b.rank-a.rank);
  const inserted=manual?.text.trim();
  const defaultText=q.artist+" "+q.title;
  const custom=inserted&&inserted!==defaultText.trim()?inserted:"";
  const parts=custom.split(/\s+[-—–]\s+/);
  const manualQuery=parts.length>1?{artist:parts[0]!,title:parts.slice(1).join(" - ")}:
    {artist:first.artist,title:custom.toLowerCase().startsWith(first.artist.toLowerCase()+" ")?custom.slice(first.artist.length+1):custom};
  let failed=false;
  const exhausted=new Set<Provider>();
  for(const v of pairs){
    signal.throwIfAborted();
    const term=custom||(v.artist+" "+v.title).trim();
    const searchKey=term.toLocaleLowerCase();
    if(!term||!v.title||wanted.has(searchKey))continue;
    wanted.add(searchKey);
    const scope=new AbortController();
    const stop=AbortSignal.any([signal,scope.signal,AbortSignal.timeout(manual?3800:2300)]);
    let accept!:()=>void;
    const ready=new Promise<void>(resolve=>{accept=resolve});
    const waiting=new Set(enabled.filter(p=>!exhausted.has(p)));
    const tasks=[...waiting].map(async p=>{
      try{
        if(p==="community"){
          exhausted.add(p);
          if(!community||custom)return;
          const item=await within(community(q.trackId),stop);
          if(!stop.aborted)report(p,item?200:404);
          if(item)add({lyric:communityLyrics(q,item.lrc,item.by),durationMs:q.durationMs,album:q.album||""});
        }else if(p==="betterlyrics"){
          const result=await betterLyrics(custom?manualQuery:v,Math.round(q.durationMs/1000),stop);
          if(result)add({lyric:result,durationMs:q.durationMs,album:""});
        }else if(p==="unison"){
          const hits=await unisonHits(term,stop);
          const top=hits.map(h=>({h,fit:compare(q,all,{title:h.song,artist:h.artist,album:"",durationMs:h.duration*1000})}))
            .filter(x=>manual||x.fit.same).sort((a,b)=>b.fit.score-a.fit.score).slice(0,manual?8:2);
          for(const {h} of top){
            const lyric=await unisonRecord({id:h.id,title:h.song,artist:h.artist},stop);
            if(lyric)add({lyric,album:"",durationMs:Math.round(h.duration*1000)});
          }
        }else if(p==="lrclib"){
          const include=(r:Raw)=>{
            if(!r?.trackName||!r.artistName)return;
            add({lyric:toLyrics(r),durationMs:Math.round(r.duration*1000),album:r.albumName||""});
          };
          const requests=[get<Raw[]>("/search",{q:term.slice(0,200)},stop).then(rows=>rows?.slice(0,30).forEach(include))];
          if(!custom){
            const params={track_name:v.title,artist_name:v.artist};
            requests.push(get<Raw[]>("/search",params,stop).then(rows=>rows?.slice(0,30).forEach(include)));
            if(q.durationMs)requests.push(get<Raw>("/get",{...params,duration:Math.round(q.durationMs/1000),...(q.album?{album_name:q.album}:{})},stop).then(r=>{if(r)include(r)}));
          }
          const results=await Promise.allSettled(requests);
          if(results.every(v=>v.status==="rejected"))throw Error("LRCLIB offline");
        }else{
          for(const result of await remote(p,term,stop,!!manual))add(result);
        }
        if(!manual&&(sorted()[0]?.rank??0)>=107)accept();
      }catch{
        if(!stop.aborted){failed=true;report(p,0);exhausted.add(p)}
      }finally{waiting.delete(p)}
    });
    // Allow slower sources to improve an exact match, without waiting for retries.
    await within(Promise.race([Promise.all(tasks),ready.then(()=>wait(280))]),stop);
    if(stop.aborted&&!signal.aborted)for(const p of waiting)report(p,0);
    scope.abort();
    if(custom||(!manual&&(sorted()[0]?.rank??0)>=100)||signal.aborted)break;
  }
  if(!output.size&&failed){log("main","lyrics: provider unavailable");throw Error("Источник текста недоступен")}
  return sorted();
}

export async function searchLyrics(text:string,q?:LyricsQuery,source?:Provider|"auto"):Promise<LyricsHit[]>{
  const signal=AbortSignal.timeout(9000);
  if(q){
    const results=await ranked(q,signal,{text,source});
    return results.map(({lyric:l,album,durationMs,words,match})=>{
      const token=randomUUID();
      if(!l.source)throw Error("Unknown provider");
      choices.set(token,{trackId:q.trackId,lyric:l});
      if(choices.size>240)choices.delete(choices.keys().next().value!);
      return {id:l.id,source:l.source as Provider,artist:l.artist,title:l.title,synced:!!l.synced?.length,album,durationMs,words,match,token,
        preview:(l.plain||l.synced?.map(v=>v.text).join("\n")||"").split("\n").filter(Boolean).slice(0,3).join("\n").slice(0,260)};
    });
  }
  const [unisonResults, library] = await Promise.allSettled([
    unisonHits(text, signal),
    get<Raw[]>("/search", { q: text.slice(0, 200) }, signal),
  ]);
  if (library.status === "rejected" && unisonResults.status === "rejected") throw library.reason;
  const hits: LyricsHit[] = unisonResults.status === "fulfilled" ? unisonResults.value.slice(0, 12).map((h) => ({
    source: "unison", id: h.id, title: h.song, artist: h.artist, album: "", durationMs: Math.round(h.duration * 1000), synced: true,
  })) : [];
  if (library.status === "fulfilled") {
    hits.push(...(library.value ?? []).filter((r) => r.plainLyrics || r.syncedLyrics || r.instrumental).slice(0, 30).map(toHit));
  }
  return hits;
}

/** An unavailable result or an intervening edit must never erase the user's text. */
export async function pickLyrics(trackId: number, pick: RecordPick, replaceOwn: boolean): Promise<Lyrics | null> {
  const key = String(trackId);
  const before = ownFile().get().byTrack[key];
  if (before && !replaceOwn) return null;
  const selection=pick.token?choices.get(pick.token):null;
  if(pick.token&&(!selection||selection.trackId!==trackId))return null;
  const result = selection?.lyric??await record(pick, AbortSignal.timeout(8000));
  if (!result || before !== ownFile().get().byTrack[key]) return null;
  pickFile().patch({ byTrack: { ...pickFile().get().byTrack, [key]: selection ? {id:result.id,title:result.title,artist:result.artist,source:pick.source,snapshot:result} : pick.source === "lrclib" ? pick.id : pick } });
  if (before) {
    const mine = { ...ownFile().get().byTrack };
    delete mine[key];
    ownFile().patch({ byTrack: mine });
    onOwnChange?.();
  }
  found.set(trackId, result);
  return result;
}

export function flushLyrics() {
  picks?.flush();
  own?.flush();
  cache?.flush();
}
