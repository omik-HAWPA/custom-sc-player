import { useQuery } from "@tanstack/react-query";
import { dateLocale, useT } from "@/i18n";
import { bgUrl } from "@/lib/look";
import { call } from "@/lib/sky";
import { ask } from "@/state/dialog";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import Icon from "../ui/Icon";

/** Offline copies of Workshop and custom wallpapers, shared by both interface styles. */
export default function SavedBackgrounds({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const look = useSettings((s) => s.prefs.look);
  const setPref = useSettings((s) => s.setPref);
  const toast = useUi((s) => s.showToast);
  const list = useQuery({ queryKey: ["saved-backgrounds", look.bgFile], queryFn: () => call("bg:list"), networkMode: "always", staleTime: 0 });
  const remove = async (file: string) => {
    if (!(await ask(t.removeWall, t.delete, true))) return;
    if (!(await call("bg:forget", file).catch(() => false))) toast(t.wallError);
    await list.refetch();
  };
  if (list.isError) return <p className="p-3 text-sm text-muted">{t.wallError}</p>;
  if (!list.data?.length) return compact ? null : <p className="text-sm text-muted">{t.emptyWalls}</p>;
  return (
    <div className={compact ? "px-3 py-2" : ""}>
      <h2 className="mb-2 text-sm font-semibold">{t.savedWalls}</h2>
      <div className="grid max-h-72 grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-3 overflow-y-auto p-1">
        {list.data.map(({ file, type, modified, bytes }) => {
          const label = (file.startsWith("ws-") ? t.workshop : type === "video" ? t.video : t.bgImage) + " · " + new Date(modified).toLocaleDateString(dateLocale());
          const selected = look.bg === "file" && look.bgFile === file;
          return (
            <div key={file} className="relative min-w-0">
              <button type="button" aria-pressed={selected} title={label + " · " + (bytes / 1048576).toFixed(1) + " MB"}
                className="saved-wall block w-full text-left" onClick={() => setPref("look", { ...look, bg: "file", bgFile: file, bgFileType: type })}>
                <span className={`grid aspect-video place-items-center overflow-hidden rounded-xl border-2 bg-white/5 ${selected ? "border-glow" : "border-transparent hover:border-white/50"}`}>
                  {type === "image" ? <img src={bgUrl(file)} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" /> : <Icon name="play" size={22} />}
                </span>
                <span className="mt-1 block truncate text-xs text-muted">{label}</span>
              </button>
              {look.bgFile !== file && (
                <button type="button" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white" aria-label={t.delete + " · " + label} onClick={() => void remove(file)}>
                  <Icon name="close" size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
