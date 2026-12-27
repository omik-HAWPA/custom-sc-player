import { create } from "zustand";
import { catalogEmbed, catalogNames, type CatalogTrack } from "@shared/catalog";
import { inRoom, pauseForCatalog, usePlayer } from "@/state/player";
import { useUi } from "@/state/ui";
import { tr, useT } from "@/i18n";
import Icon from "../ui/Icon";

type Selection = { tracks: CatalogTrack[]; index: number; embed: NonNullable<ReturnType<typeof catalogEmbed>> };
export const useCatalogPlayer = create<{ current: Selection | null }>(() => ({ current: null }));
const close = () => useCatalogPlayer.setState({ current: null });
usePlayer.subscribe((s, p) => {
  if (s.status !== p.status && (s.status === "playing" || s.status === "loading") && useCatalogPlayer.getState().current) close();
});

/** Keep the local queue intact while the provider controls its own media and permissions. */
export function playCatalog(tracks: CatalogTrack[], index: number) {
  const embed = catalogEmbed(tracks[index]?.url ?? "");
  if (!embed || inRoom()) return useUi.getState().showToast(embed ? tr.catalogRoom : tr.catalogBadLink);
  pauseForCatalog();
  useCatalogPlayer.setState({ current: { tracks, index, embed } });
}

/** The frame survives page changes and is destroyed as soon as the local queue starts. */
export default function CatalogPlayer() {
  const t = useT(),
    current = useCatalogPlayer((s) => s.current);
  if (!current) return null;
  const { embed, tracks, index } = current,
    name = catalogNames[embed.id],
    track = tracks[index]!;
  return (
    <section className="catalog-player s-glass flex items-center gap-5 rounded-2xl px-3" style={{ gridColumn: "1/-1" }}>
      <iframe
        key={embed.url}
        src={embed.url}
        title={name}
        width="55%"
        height={embed.id === "youtube" ? 204 : embed.id === "apple" ? 175 : 152}
        sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
      />
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-base">{track.title || name}</strong>
        <p className="truncate">{[track.artist, name].filter(Boolean).join(" · ")}</p>
        <p className="my-2 text-xs text-muted">{t.catalogPreview}</p>
        <div className="flex items-center gap-2">
          {[-1, 1].map(
            (d) =>
              tracks[index + d] && (
                <button type="button" className="s-ib" key={d} title={d < 0 ? t.previous : t.next} onClick={() => playCatalog(tracks, index + d)}>
                  <Icon name={d < 0 ? "prev" : "next"} />
                </button>
              ),
          )}
          <button type="button" onClick={close} className="s-btn">
            <Icon name="close" size={14} />
            {t.catalogReturn}
          </button>
        </div>
      </div>
    </section>
  );
}
