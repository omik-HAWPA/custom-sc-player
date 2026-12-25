export const catalogs = ["all", "soundcloud", "youtube", "spotify", "apple"] as const;
export type Catalog = (typeof catalogs)[number];
export type ExternalCatalog = Exclude<Catalog, "all" | "soundcloud">;
export const catalogNames = { soundcloud: "SoundCloud", youtube: "YouTube Music", spotify: "Spotify", apple: "Apple Music" };
export type CatalogTrack = { title: string; artist: string; url: string; durationMs: number | null };
export type CatalogResult = { state: "ok" | "website" | "limited" | "unavailable"; items: CatalogTrack[] };
export const isCatalog = (value: unknown): value is Catalog => catalogs.some((id) => id === value);

export function selectedCatalogs(mode: Catalog) {
  return catalogs.filter((id): id is Exclude<Catalog, "all"> => id !== "all" && (mode === "all" || mode === id));
}

export function searchUrl(id: ExternalCatalog, text: string) {
  const q = new URLSearchParams({ q: text }).toString().slice(2).replace(/\+/g, "%20");
  if (id === "spotify") return "https://open.spotify.com/search/" + q + "/tracks";
  if (id === "apple") return "https://music.apple.com/us/search?term=" + q;
  return "https://music.youtube.com/search?q=" + q;
}

// Do not send pasted links (including private SoundCloud sharing links) to other services.
export function catalogQuery(text: string) {
  const q = text.trim();
  return q.length >= 2 && q.length <= 256 && !/(?:https?:\/\/|(?:^|\s)(?:[\w-]+\.)*soundcloud\.com\/|spotify:|file:\/\/)/i.test(q) ? q : "";
}
/** Accept only actual track pages. Discard tracking and sharing parameters. */
export function spotifyTrackId(value: string) {
  return value.trim().match(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/|spotify:track:)([a-zA-Z0-9]{22})\/?(?:[?#][^\s]*)?$/i)?.[1] ?? null;
}

export function linkItem(value: string) {
  const id = spotifyTrackId(value);
  if (id) return { title: "", artist: "", durationMs: null, ref: "spotify:" + id };
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !["music.youtube.com", "www.youtube.com", "youtube.com", "youtu.be"].includes(url.hostname)) return null;
    const video = url.hostname === "youtu.be" ? url.pathname.slice(1) : url.pathname === "/watch" ? url.searchParams.get("v") : null;
    if (video && /^[\w-]{11}$/.test(video)) return { title: "", artist: "", durationMs: null, ref: "youtube:" + video };
  } catch { /* a text search */ }
  return null;
}
