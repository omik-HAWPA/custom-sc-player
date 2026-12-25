import { net } from "electron";
import { catalogQuery, type CatalogResult, type ExternalCatalog } from "@shared/catalog";
import { appleTracks, youtubeTracks } from "@shared/catalogTracks";
import { youtubeSearchMetadata } from "./import/sources";

// One channel per request, so a failed provider cannot stall another list. Return metadata and links only.
export async function searchCatalog(id: ExternalCatalog, text: string, language: "en" | "ru"): Promise<CatalogResult> {
  const q = catalogQuery(text);
  if (!q) return { state: "ok", items: [] };
  try {
    if (id === "spotify") return { state: "website", items: [] };
    if (id === "youtube") {
      const data = await youtubeSearchMetadata(q, language);
      return { state: "ok", items: youtubeTracks(data) };
    }
    if (id === "apple") {
      const params = new URLSearchParams({ term: q, media: "music", entity: "song", country: "US", limit: "10" });
      const res = await net.fetch("https://itunes.apple.com/search?" + params, { credentials: "omit", signal: AbortSignal.timeout(8500) });
      if (res.ok) return { state: "ok", items: appleTracks(await res.json()) };
      if (res.status === 429) return { state: "limited", items: [] };
    }
  } catch {
    // Surface this beside the relevant service without exposing the request or the account.
  }
  return { state: "unavailable", items: [] };
}
