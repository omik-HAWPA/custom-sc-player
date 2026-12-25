import { setTimeout as wait } from "node:timers/promises";
import { LyricsCache, within } from "./lyrics-cache";
import { join } from "node:path";
import { app, net } from "electron";
import type { Lyrics, LyricsHit } from "@shared/types";
import { parseTtml } from "./ttml";
import { normalize, primaryArtist } from "./soundcloud/match";
import { JsonFile } from "./store/json-file";
import { log } from "./system/log";

/**
 * Song words, from three open sources tried in turn:
 * 1. Better Lyrics (betterlyrics.org, used with its author's permission): often timed word by word. Without a key it
 *    answers only songs already in its cache, so a miss is quick and normal;
 * 2. Unison (Better Lyrics' community catalog), searched by name: small, mostly timed word by word;
 * 3. LRCLIB (lrclib.net: free, open, no key), synced line by line when available.
 * Looked up by artist, title and length; SoundCloud titles are noisy ("Artist - Title (Official Video) [prod. X]"),
 * so a few cleaned-up variants are tried. What the user picks by hand is remembered per track.
 */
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

export interface LyricsQuery {
  trackId: number;
  artist: string;
  title: string;
  durationMs: number;
}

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

/** Without anything in brackets, as written: what to search by (a normalized name has lost its й and ё). */
const unbracketed = (s: string) =>
  s
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** Without anything in brackets, for comparing: "Судно (Борис Рыжий)" and "Судно (Sudno)" are both "судно". */
const bare = (s: string) => normalize(unbracketed(s));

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

/**
 * The best record of the same song: the title must match (brackets aside) and the length be within 4 s — within 2 s
 * when the artist doesn't match by name (another alphabet: "молчат дома" / "Molchat Doma"). Synced words first.
 */
function closest(list: Raw[], durationMs: number, want: { artist: string; title: string }): Raw | null {
  const title = bare(want.title);
  const artist = normalize(primaryArtist(want.artist));
  const ok = list.filter((r) => {
    const t = bare(r.trackName);
    if (!title || !t || !(t === title || t.includes(title) || title.includes(t))) return false;
    const a = normalize(r.artistName);
    const sameArtist = !!artist && (a.includes(artist) || artist.includes(a));
    const off = durationMs ? Math.abs(r.duration * 1000 - durationMs) : 0;
    return off <= (sameArtist ? 4000 : 2000) && (sameArtist || durationMs > 0);
  });
  const rank = (r: Raw) => (r.syncedLyrics ? 0 : r.plainLyrics ? 1 : 2) * 1e6 + Math.abs(r.duration * 1000 - durationMs);
  return ok.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/**
 * Last resort: the same song by the same artist at another length — a remix, a sped-up or slowed upload, a longer
 * intro. Its timing would be wrong, so only its words come along, as plain text (the player follows them roughly and
 * the listener can align them by a click).
 */
function otherVersion(list: Raw[], want: { artist: string; title: string }): Raw | null {
  const title = bare(want.title);
  const artist = normalize(primaryArtist(want.artist));
  if (!title || !artist) return null;
  const ok = list.filter((r) => {
    const t = bare(r.trackName);
    const a = normalize(r.artistName);
    return !r.instrumental && !!(r.plainLyrics?.trim() || r.syncedLyrics) && !!t && (t === title || t.includes(title) || title.includes(t)) && !!a && (a.includes(artist) || artist.includes(a));
  });
  return ok.sort((a, b) => (b.plainLyrics?.length ?? 0) - (a.plainLyrics?.length ?? 0))[0] ?? null;
}

/** A record's words without their times. */
function wordsOnly(r: Raw): Lyrics {
  const l = toLyrics(r);
  return { ...l, synced: null, plain: l.plain ?? l.synced?.map((x) => x.text).join("\n") ?? null };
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
    const res = await net.fetch(url.href, { headers: { "User-Agent": UA(), Accept: "application/json" }, signal });
    if (res.status === 429) {
      betterQuietUntil = Date.now() + Math.max(1, Number(res.headers.get("retry-after")) || 30) * 1000;
      return null;
    }
    // 401: not in its cache (keys aren't handed out), 404 / 422: nothing
    if (!res.ok) return null;
    const body = (await res.json()) as { ttml?: unknown };
    return typeof body.ttml === "string" ? fromTtml(body.ttml, v.artist, v.title, "betterlyrics") : null;
  } catch {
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

/** Automatic matches require both credits and a compatible duration. */
async function unison(v: { artist: string; title: string }, durationMs: number, signal: AbortSignal): Promise<Lyrics | null> {
  try {
    const hits = await unisonHits(`${v.artist} ${unbracketed(v.title)}`, signal);
    const title = bare(v.title);
    const artist = normalize(primaryArtist(v.artist));
    const ok = hits.filter((h) => {
      const t = bare(h.song);
      if (!t || !(t === title || t.includes(title) || title.includes(t))) return false;
      const a = normalize(h.artist);
      const sameArtist = !!artist && (a.includes(artist) || artist.includes(a));
      const off = durationMs ? Math.abs(h.duration * 1000 - durationMs) : 0;
      return sameArtist && off <= 3000;
    });
    const best = ok.sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0))[0];
    return best ? await unisonRecord({ id: best.id, artist: best.artist, title: best.song }, signal) : null;
  } catch {
    return null;
  }
}

// ---- remembered answers ------------------------------------------------------------------------------------------

const found = new LyricsCache();
// Older versions saved the LRCLIB id as a number. Keep those picks readable.
type RecordPick = Pick<LyricsHit, "id" | "source" | "artist" | "title">;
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
export const forgetLyrics = (trackId: number) => found.delete(trackId);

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
  if (typeof pick !== "number" && pick.source === "unison") return unisonRecord(pick, signal);
  const id = typeof pick === "number" ? pick : pick.id;
  const raw = await get<Raw>(`/get/${id}`, {}, signal);
  if (!raw || !(raw.syncedLyrics || raw.plainLyrics?.trim() || raw.instrumental)) return null;
  return toLyrics(raw);
}

/** Keep the preferred sources first, but bound their wait and cancel unnecessary work on success. */
async function lookUp(q: LyricsQuery, signal: AbortSignal): Promise<Lyrics | null> {
  let failed: Error | undefined;
  const start = <T>(run: () => Promise<T | null>): Promise<T | null> =>
    run().catch((err: Error) => {
      failed = err;
      return null;
    });
  const picked = pickFile().get().byTrack[String(q.trackId)];
  if (picked) {
    const result = await start(() => record(picked, AbortSignal.any([signal, AbortSignal.timeout(3500)])));
    if (result) return result;
  }

  const seconds = Math.round(q.durationMs / 1000);
  const all = variants(q);
  const first = all[0] ?? { title: q.title.trim(), artist: q.artist.trim() };
  const priority = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
  const made = community ? within(community(q.trackId), priority) : Promise.resolve(null);
  const better = all.slice(0, 2).map((v) => betterLyrics(v, seconds, priority));
  const fromUnison = first.title ? unison(first, q.durationMs, priority) : null;

  const pool: Raw[] = [];
  const search = async (params: Record<string, string>, want: { artist: string; title: string }) => {
    const list = (await get<Raw[]>("/search", params, signal)) ?? [];
    pool.push(...list);
    return closest(list, q.durationMs, want);
  };
  const lookups: Promise<Raw | null>[] = [];
  for (const v of all) {
    if (seconds) lookups.push(start(() => get<Raw>("/get", { artist_name: v.artist, track_name: v.title, duration: seconds }, signal)));
    lookups.push(start(() => search({ track_name: v.title, artist_name: v.artist }, v)));
  }
  const title = unbracketed(first.title);
  if (title && first.artist) lookups.push(start(() => search({ q: `${first.artist} ${title}` }, first)));
  if (title) lookups.push(start(() => search({ track_name: title }, first)));

  const approved = await made;
  if (approved) return communityLyrics(q, approved.lrc, approved.by);
  for (const attempt of [...better, fromUnison]) {
    const result = await attempt;
    if (result) return result;
  }

  // A slow retry in one LRCLIB query should not delay a successful timed match from another.
  const timed = await Promise.any(lookups.map(async (lookup) => {
    const raw = await lookup;
    if (!raw?.syncedLyrics) throw new Error("No timed lyrics");
    return toLyrics(raw);
  })).catch(() => null);
  if (timed) return timed;
  const records = await Promise.all(lookups);
  const plain = records.find((r) => r?.plainLyrics?.trim()) ?? records.find((r) => r?.instrumental);
  if (plain) return toLyrics(plain);
  for (const v of all) {
    const other = otherVersion(pool, v);
    if (other) return wordsOnly(other);
  }
  if (failed) {
    log("main", `lyrics: ${failed.message}`);
    throw failed;
  }
  signal.throwIfAborted();
  return null;
}

/** Manual results keep the provider with the id. One catalogue can answer while the other is down. */
export async function searchLyrics(text: string): Promise<LyricsHit[]> {
  const signal = AbortSignal.timeout(5500);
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
  const result = await record(pick, AbortSignal.timeout(8000));
  if (!result || before !== ownFile().get().byTrack[key]) return null;
  pickFile().patch({ byTrack: { ...pickFile().get().byTrack, [key]: pick.source === "lrclib" ? pick.id : pick } });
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
}
