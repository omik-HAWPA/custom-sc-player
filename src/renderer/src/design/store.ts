import { create } from "zustand";
import { PREFS_DEFAULTS, type Prefs } from "@shared/ipc";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { tr } from "@/i18n";
import { normalize, bound, type Design } from "./model";

function visuals(p: Prefs) {
  const { bgDim, bgBlur, bgReact, panelOpacity, panelBlur, accent, surface, lite } = p.look;
  return {
    skin: p.skin,
    restingPlayer:p.restingPlayer,
    weather: p.weather,
    weatherDensity: p.weatherDensity,
    spectrum: p.spectrum,
    look: { bgDim, bgBlur, bgReact, panelOpacity, panelBlur, accent, surface, lite },
  };
}
type Visuals = ReturnType<typeof visuals>;
export type Saved = { name: string; design: Design; visual: Visuals; format: "sc.design.1" };
const key = "sc.atelier.1";
function cleaned<T extends Record<string, string | number | boolean>>(v: unknown, base: T): T {
  const raw = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(base).map(([k, d]) => {
      const a = raw[k];
      if (typeof a === typeof d) {
        if (typeof a === "boolean") return [k, a];
        if (typeof a === "number" && Number.isFinite(a))
          return [
            k,
            bound(
              a,
              k === "panelOpacity" ? 10 : k === "weatherDensity" ? 10 : k === "height" ? 20 : 0,
              k === "height" ? 240 : k === "panelBlur" ? 60 : k === "bgBlur" ? 40 : 100,
            ),
          ];
        const list: Record<string, string[]> = {
          skin: ["studio", "glass"],
          weather: ["off", "rain", "snow"],
          style: ["bars", "lines", "dots"],
          place: ["cover", "bottom", "both", "off"],
          color: ["white", "accent"],
        };
        if (typeof a === "string" && (list[k]?.includes(a) || (["surface", "accent"].includes(k) && /^(#[0-9a-f]{6})?$/i.test(a)))) return [k, a];
      }
      return [k, d];
    }),
  ) as T;
}
/** Never import a path, account, connection setting or arbitrary CSS from another person's preset. */
export function readPreset(value: unknown): Saved {
  const p = value as Saved;
  if (p?.format !== "sc.design.1" || !p.design?.mini || !p.design?.glass || !p.visual || typeof p.name !== "string" || !p.name.trim())
    throw Error("format");
  const { look, spectrum, ...other } = visuals(PREFS_DEFAULTS);
  const visual = {
    ...cleaned(p.visual, other),
    look: cleaned(p.visual.look, look),
    spectrum: cleaned(p.visual.spectrum, { ...spectrum }),
  } as Visuals;
  return { format: p.format, name: p.name.trim().slice(0, 56), visual, design: normalize(p.design) };
}
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}") as { design?: unknown; presets?: unknown[]; baseline?: Saved; legacy?: Saved; lyricMotion?: number };
    const design=normalize(saved.design);
    // Migrate only the old default. Explicit motion choices and saved presets stay intact.
    if (!saved.lyricMotion && design.lyrics.animation === "classic" && !Object.keys(design.motions).length)
      design.lyrics.animation="smooth";
    return {
      design,
      presets: (saved.presets ?? []).map(readPreset),
      legacy: saved.legacy ? readPreset(saved.legacy) : null,
      baseline: saved.baseline ? readPreset(saved.baseline) : null,
    };
  } catch {
    return { design: normalize(), presets: [] as Saved[], baseline: null as Saved | null, legacy: null as Saved | null };
  }
}
export const useDesign = create(restore);
export const useStudio = create(() => ({ preview: false, editing: false, scene:'glass', area:0, fullBg:false }));
let pending = 0;
function save() {
  clearTimeout(pending);
  pending = 0;
  try {
    localStorage.setItem(key, JSON.stringify({...useDesign.getState(),lyricMotion:1}));
  } catch {
    useUi.getState().showToast(tr.atelier.storage);
  }
}
if(window===window.top) useDesign.subscribe(() => {
  clearTimeout(pending);
  pending = window.setTimeout(save, 160);
});
for (const event of ["pagehide", "beforeunload"])
  window.addEventListener(event, () => {
    if (pending) save();
  });

/** Keep the original skin and workshop adjustments available even after a theme switch. */
export function remember() {
  if (!useDesign.getState().baseline) useDesign.setState({ baseline: snapshot("Original") });
}
/** Capture only visual preferences. */
export function snapshot(name: string): Saved {
  return { name, design: useDesign.getState().design, visual: visuals(useSettings.getState().prefs), format: "sc.design.1" };
}
/** Merge only the changed appearance groups, preserving the running player. */
export function change(patch: Partial<Design>) {
  remember();
  useDesign.setState((s) => ({ design: { ...s.design, ...patch } }));
}
/** Apply all theme fields without replacing the selected wallpaper or playback preferences. */
export function apply(p: Saved) {
  change(p.design);
  const { prefs, save } = useSettings.getState();
  save({ prefs: { ...prefs, ...p.visual, look: { ...prefs.look, ...p.visual.look } } });
}
/** Scale auxiliary graphics independently of media and audio timing. */
export function quality(p: Design["perf"]) {
  const tier = p.quality === "low" ? 0.5 : p.quality === "medium" ? 0.8 : p.quality === "ultra" ? 1.3 : 1;
  return bound(((p.save ? 0.45 : tier) * p.resolution) / 100, 0.25, 1.8);
}
