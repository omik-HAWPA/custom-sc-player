import { useEffect, useMemo } from "react";
import { getActivity } from "@/lib/activity";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { bound, surfaces, type Pane, type Values } from "./model";
import { useDesign } from "./store";

function tint(color: string, pct: number) {
  const a = parseInt(color.slice(7) || "ff", 16);
  return (
    color.slice(0, 7) +
    Math.round((a * bound(pct, 0, 100)) / 100)
      .toString(16)
      .padStart(2, "0")
  );
}
function displacement(g: Values["glass"]) {
  const n = 144,
    canvas = document.createElement("canvas");
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext("2d")!,
    pixels = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const x = (((i % n) + 0.5) * 2) / n - 1,
      y = ((Math.floor(i / n) + 0.5) * 2) / n - 1;
    const dx = Math.abs(x),
      dy = Math.abs(y);
    const edge = bound(1 - ((1 - Math.max(dx, dy)) * 50) / g.rim, 0, 1);
    const curve = Math.sin(Math.PI * edge) ** (1.7 - g.soft * 0.014);
    const shift = (0.15 + 0.85 * curve) * g.distort * 0.01 * edge + g.bulge * 0.0025 * (dx * dx + dy * dy) + g.zoom * 0.005;
    pixels.data.set([128 - 126 * x * shift, 128 - 126 * y * shift, 128, 255], i * 4);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}
function SurfaceFilter({ g, id }: { g: Values["glass"]; id: string }) {
  const map = useMemo(() => displacement(g), [g]);
  return (
    <filter id={id} colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
      <feFlood floodColor="#808080" result="flat" />
      <feImage href={map} result="texture" preserveAspectRatio="none" />
      <feComposite in="texture" in2="flat" operator="over" result="map" />
      <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" scale={g.refract} result="base" />
      {g.rgb && g.fringe > 0 && (
        <>
          <feOffset in="base" dx={g.fringe * 0.38} result="shift" />
          <feColorMatrix in="shift" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
          <feColorMatrix in="base" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="cyan" />
          <feBlend in="red" in2="cyan" mode="screen" />
        </>
      )}
    </filter>
  );
}

function rules({ glass: g, light: l }: Pane, id: string, selector: string, simple: boolean) {
  if (!g.enabled) return "";
  const light = (v: number) => tint(l.color, v),
    a = (l.direction * Math.PI) / 180;
  const pos = (n: number) => 50 + 40 * n + "%";
  const bg = [
    l.glint
      ? "radial-gradient(ellipse " +
        l.size +
        "px " +
        l.width +
        "px at var(--light-x," +
        pos(Math.cos(a)) +
        ") var(--light-y," +
        pos(Math.sin(a)) +
        ")," +
        light((l.power * l.opacity) / 100) +
        " " +
        (100 - l.soft) +
        "%, transparent 100%)"
      : "",
    "linear-gradient(" + (l.angle % 360) + "deg," + light(l.rim * 0.45) + ",transparent 30%,transparent 77%," + light(l.rim * 0.28) + ")",
    "linear-gradient(" + tint(g.tint, g.tintPower) + "," + tint(g.tint, g.tintPower) + ")",
    "linear-gradient(" + tint("#050813", g.dim) + "," + tint("#050813", g.dim) + ")",
    tint("#1c2940", g.opacity),
  ]
    .filter(Boolean)
    .join(",");
  const shadows = [
    "inset 0 " + g.thick + "px " + g.soft * 0.12 + "px " + light(l.inner),
    "inset 0 " + -g.thick + "px " + g.depth * 0.4 + "px " + tint("#030817", g.inset),
    "0 0 " + l.outer * 0.55 + "px " + light(l.outer * 0.48),
    "0 " + g.offset + "px " + g.spread + "px " + tint("#020617", g.shadow),
    "inset 0 0 0 " + g.stroke + "px " + tint(g.line, g.alpha),
    g.gradient ? "inset " + Math.cos(a) * g.stroke * 1.25 + "px " + Math.sin(a) * g.stroke * 1.25 + "px .5px " + tint(g.line, g.alpha * 1.5) : "",
  ]
    .filter(Boolean)
    .join(",");
  const filter =
    (g.refract > 0 || g.rgb ? "url(#" + id + ") " : "") +
    "blur(" +
    g.blur +
    "px) brightness(" +
    g.brightness +
    "%) saturate(" +
    g.saturation +
    "%) contrast(" +
    g.contrast +
    "%)";
  return (
    selector +
    "{background:" +
    bg +
    "!important;backdrop-filter:" +
    (simple ? "none" : filter) +
    "!important;border-color:transparent!important;box-shadow:" +
    shadows +
    "!important;border-radius:" +
    g.radius +
    "px!important;}" +
    (l.motion && l.press && !simple
      ? selector + ":active:is(button,[role=row],.home-pick){scale:" + (1 - l.strength * 0.00025) + ";transition:scale " + 14000 / l.pace + "ms}"
      : "")
  );
}

/** A shared optical profile for each surface, with one pointer animation at a time. */
export default function Glass() {
  const g = useDesign((s) => s.design.glass),
    l = useDesign((s) => s.design.light),
    areas = useDesign((s) => s.design.areas),
    p = useDesign((s) => s.design.perf);
  const on = useSettings((s) => s.prefs.skin === "glass"),
    lite = useSettings((s) => s.prefs.look.lite || s.prefs.memorySaver);
  const full = useUi((s) => s.fullOpen);
  const bg = useDesign((s) => (full ? s.design.fullBg : s.design.bg));
  const simple = p.off || p.save || lite;
  useEffect(() => {
    if (simple || !on || (!g.enabled && !Object.keys(areas).length)) return;
    let active: HTMLElement | null = null,
      frame = 0,
      last = 0,
      tx = 50,
      ty = 50,
      x = 50,
      y = 50,
      light = l;
    const clear = () => {
      active?.style.removeProperty("--light-x");
      active?.style.removeProperty("--light-y");
      active = null;
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const draw = (time: number) => {
      frame = 0;
      if (!active?.isConnected || getActivity() === "hidden") return clear();
      if (time - last < 1000 / (Number(p.fps) || 240) - 1) {
        frame = requestAnimationFrame(draw);
        return;
      }
      last = time;
      const k = bound(light.speed / (100 + light.smooth * 6), 0.02, 1);
      x += (tx - x) * k;
      y += (ty - y) * k;
      active.style.setProperty("--light-x", x.toFixed(1) + "%");
      active.style.setProperty("--light-y", y.toFixed(1) + "%");
      if (Math.abs(x - tx) + Math.abs(y - ty) > 0.4) frame = requestAnimationFrame(draw);
    };
    const follow = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>(surfaces.join(",")) : null;
      if (el !== active) clear();
      if (!el) return;
      const area = areas[surfaces.findIndex((s) => el.matches(s)) + 1] ?? { glass: g, light: l };
      light = area.light;
      if (!area.glass.enabled || !light.glint || !light.dynamic || !light.motion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      active = el;
      const r = el.getBoundingClientRect();
      tx = 50 + ((e.clientX - r.left) / r.width - 0.5) * light.sensitivity;
      ty = 50 + ((e.clientY - r.top) / r.height - 0.5) * light.sensitivity;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    document.addEventListener("pointermove", follow, { passive: true });
    document.documentElement.addEventListener("pointerleave", clear);
    return () => {
      clear();
      document.removeEventListener("pointermove", follow);
      document.documentElement.removeEventListener("pointerleave", clear);
    };
  }, [g, l, areas, p, simple, on]);
  const profiles = [{ glass: g, light: l }, ...surfaces.map((_, i) => areas[i + 1])];
  const styles = on
    ? surfaces
        .map((s, i) =>
          rules(profiles[i + 1] ?? profiles[0]!, areas[i + 1] ? "optics" + (i + 1) : "optics0", "html[data-skin=glass] :is(" + s + ")", simple),
        )
        .join("")
    : "";
  return (
    <>
      {on && !simple && (
        <svg aria-hidden="true" className="pointer-events-none absolute" width="0" height="0">
          <defs>{profiles.map((a, i) => a?.glass.enabled && <SurfaceFilter key={i} id={"optics" + i} g={a.glass} />)}</defs>
        </svg>
      )}
      <style>
        {styles +
          (bg.custom && bg.dark
            ? ".lyrics-panel{background-color:" +
              tint("#04050a", bg.words) +
              "!important}.np-cover{box-shadow:0 10px 80px 55px " +
              tint("#04050a", bg.cover) +
              "!important}"
            : "") +
          (p.off
            ? ".s-glass,.settings-card,.glass-drop,.float-card,.s-pop,.s-search{backdrop-filter:none!important}.glass-drop,.studio-field,.np-cover+canvas{display:none!important}"
            : "")}
      </style>
    </>
  );
}
