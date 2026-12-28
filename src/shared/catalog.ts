export const catalogs = ["all", "soundcloud", "youtube", "spotify", "apple"] as const;
export type Catalog = (typeof catalogs)[number];
export type ExternalCatalog = Exclude<Catalog, "all" | "soundcloud">;
export const catalogNames = { soundcloud: "SoundCloud", youtube: "YouTube Music", spotify: "Spotify", apple: "Apple Music" };
export type CatalogTrack = { title: string; artist: string; url: string; durationMs: number | null };
export type CatalogResult = { state: "ok" | "limited" | "unavailable"; items: CatalogTrack[] };
export const isCatalog = (value: unknown): value is Catalog => catalogs.some((id) => id === value);

export function selectedCatalogs(mode: Catalog) {
  return catalogs.filter((id): id is Exclude<Catalog, "all"> => id !== "all" && (mode === "all" || mode === id));
}

/** Distinguish an unavailable catalog from a valid, empty one. */
export function catalogFallback(mode: Catalog, term: string, result?: CatalogResult, error = false) {
  return mode !== "all" && mode !== "soundcloud" && !!catalogQuery(term) &&
    (result ? result.state !== "ok" && !result.items.length : error);
}

// Do not send pasted links (including private SoundCloud sharing links) to other services.
export function catalogQuery(text: string) {
  const q = text.trim();
  return q.length >= 2 && q.length <= 256 && !/(?:https?:\/\/|(?:^|\s)(?:[\w-]+\.)*soundcloud\.com\/|spotify:|file:\/\/)/i.test(q) ? q : "";
}
/** Accept only actual track pages. Discard tracking and sharing parameters. */
export function spotifyTrackId(value: string) {
  return (
    value
      .trim()
      .match(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/|spotify:track:)([a-zA-Z0-9]{22})\/?(?:[?#][^\s]*)?$/i)?.[1] ??
    null
  );
}

export function linkItem(value: string) {
  const id = spotifyTrackId(value);
  if (id) return { title: "", artist: "", durationMs: null, ref: "spotify:" + id };
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !["music.youtube.com", "www.youtube.com", "youtube.com", "youtu.be"].includes(url.hostname)) return null;
    const video = url.hostname === "youtu.be" ? url.pathname.slice(1) : url.pathname === "/watch" ? url.searchParams.get("v") : null;
    if (video && /^[\w-]{11}$/.test(video)) return { title: "", artist: "", durationMs: null, ref: "youtube:" + video };
  } catch {
    /* a text search */
  }
  return null;
}

/** Rebuild the embed from a validated track id, never forward user-supplied query strings. */
export function catalogEmbed(value: string) {
  const ref = linkItem(value)?.ref;
  if (ref?.startsWith("spotify:")) return { id: "spotify" as const, url: "https://open.spotify.com/embed/track/" + ref.slice(8) };
  if (ref?.startsWith("youtube:"))
    return { id: "youtube" as const, url: "https://www.youtube.com/embed/" + ref.slice(8) + "?autoplay=1&playsinline=1" };
  try {
    const url = new URL(value);
    if (!/^https:\/\/(music|itunes)\.apple\.com$/.test(url.origin)) return null;
    const match = url.pathname.match(/^\/([a-z]{2})\/(album|song)\/(?:[^/]+\/)?(\d{1,20})\/?$/);
    if (!match) return null;
    const song = match[2] === "song" ? match[3] : url.searchParams.get("i");
    if (!song || !/^\d{1,20}$/.test(song)) return null;
    return { id: "apple" as const, url: "https://embed.music.apple.com" + url.pathname + (match[2] === "song" ? "" : "?i=" + song) };
  } catch {
    return null;
  }
}

/** Use a fixed metadata lookup for a pasted track, never a request to an arbitrary URL. */
export function catalogItem(track: CatalogTrack) {
  const {title,artist,durationMs,url}=track;
  if(title && artist) return {title,artist,durationMs};
  const item=linkItem(url);
  if(item) return item;
  const embed=catalogEmbed(url);
  if(embed?.id==="apple"){
    const u=new URL(embed.url);
    const id=u.searchParams.get("i")??u.pathname.split("/").filter(Boolean).at(-1);
    return {title:"",artist:"",durationMs:null,ref:"apple:"+u.pathname.slice(1,3)+id};
  }
  return title ? {title,artist,durationMs} : null;
}

type Recording = { title: string; artist: string; durationMs: number; playability: string };
const words = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Order playable versions by catalog position, without fetching a stream or resolving
 * each result individually. Preserve other versions and the original queue objects. */
export function catalogOrder<T extends Recording>(page: T[], hits: CatalogTrack[] | undefined): T[] {
  if (!hits?.length || !page.length) return page;
  const versions = page.map(track => ({ track, title: words(track.title), artist: words(track.artist) }));
  const top = new Set<T>();
  for (const hit of hits) {
    const title = words(hit.title), artist = words(hit.artist);
    if (!title || !artist) continue;
    const match = versions.find(v => v.track.playability === "ok" &&
      (hit.durationMs == null || Math.abs(v.track.durationMs - hit.durationMs) <= 3000) &&
      ((v.title === title && v.artist === artist) || v.title === artist + " " + title));
    if (match) top.add(match.track);
  }
  return top.size ? [...top, ...page.filter(t => !top.has(t))] : page;
}
