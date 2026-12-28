import type { CatalogTrack } from "./catalog";

function item(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
const text = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 300) : "";
const duration = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

export function uniqueTracks(tracks: CatalogTrack[]) {
  const seen = new Set<string>();
  return tracks.filter(({ title, url }) => {
    if (!title || !url || seen.has(url)) return false;
    seen.add(url);
    return true;
  }).slice(0, 10);
}

export function appleTracks(raw: unknown) {
  return uniqueTracks(list(item(raw).results).map((value) => {
    const row = item(value);
    const url = text(row.trackViewUrl);
    return {
      title: text(row.trackName), artist: text(row.artistName), durationMs: duration(row.trackTimeMillis),
      url: /^https:\/\/(music|itunes)\.apple\.com\//i.test(url) ? url : "",
    };
  }));
}

export function youtubeTracks(raw: unknown) {
  const tracks: CatalogTrack[] = [];
  function visit(o: unknown, depth: number) {
    if (depth > 32 || !o || typeof o !== "object") return;
    const row = item(item(o).musicResponsiveListItemRenderer);
    if (!row.flexColumns) {
      for (const child of Object.values(o)) visit(child, depth + 1);
      return;
    }
    const columns = list(row.flexColumns).map((c) => list(item(item(item(c).musicResponsiveListItemFlexColumnRenderer).text).runs).map(item));
    const first = columns[0]?.[0];
    const endpoint = item(first?.navigationEndpoint);
    if (endpoint.browseEndpoint) return; // album, artist or playlist
    const id = text(item(endpoint.watchEndpoint).videoId ?? item(row.playlistItemData).videoId ?? item(item(row.navigationEndpoint).watchEndpoint).videoId);
    if (!/^[\w-]{11}$/.test(id)) return;
    const details = columns[1] ?? [];
    const artists = details.filter((run) => text(item(item(run.navigationEndpoint).browseEndpoint).browseId).startsWith("UC"));
    // Localized result type labels are not artist names.
    const artist = artists.length ? artists.map((run) => text(run.text)).join(", ") :
      details.map(r=>text(r.text)).find(v=>v && !/^(?:песня|композиция|трек|видео|клип|song|video|track|music video|[•·,–—]|\d{1,3}(:\d\d){1,2})$/iu.test(v)) ?? "";
    const length = details.map((r) => text(r.text)).find((v) => /^\d{1,3}(:\d\d){1,2}$/.test(v));
    tracks.push({
      title: text(first?.text), artist, url: "https://music.youtube.com/watch?v=" + id,
      durationMs: length ? length.split(":").reduce((v, n) => 60 * v + Number(n), 0) * 1000 : null,
    });
  }
  visit(raw, 0);
  return uniqueTracks(tracks);
}
