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
function displacement(g: Pick<Values["glass"], "rim"|"soft"|"distort"|"bulge"|"zoom"|"material">) {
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
    const classic=g.material==="classic",power=g.material==="fluid"?5:g.material==="crystal"?18:10;
    const distance=classic?Math.max(dx,dy):Math.pow(dx**power+dy**power,1/power);
    const edge=bound(1-((1-distance)*50)/g.rim,0,1);
    const curve = Math.sin(Math.PI * edge) ** (1.7 - g.soft * 0.014);
    const shift = (0.15 + 0.85 * curve) * g.distort * 0.01 * edge + g.bulge * 0.0025 * (dx * dx + dy * dy) + g.zoom * 0.005;
    // Bend rays mainly along the normal, keeping the middle transparent.
    const warp=(axis:number)=>classic?axis*shift:Math.sign(axis)*(
      Math.abs(axis)**(power/2)*curve*g.distort*.015+axis*axis*edge*g.bulge*.004+g.zoom*.002*Math.abs(axis));
    pixels.data.set([128-126*warp(x),128-126*warp(y),128,255],i*4);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}
function SurfaceFilter({ g, id }: { g: Values["glass"]; id: string }) {
  const {rim,soft,distort,bulge,zoom,material}=g;
  const map = useMemo(() => displacement({rim,soft,distort,bulge,zoom,material}), [rim,soft,distort,bulge,zoom,material]);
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

// Rendering coefficients never overwrite the user's sliders.
function optics(p:Pane):Pane {
  const {glass:g,light:l}=p;
  const presets:Record<string,[number,number,number,number,number,number,number]> = {
    apple:[.38,.54,1.9,1.25,1.4,1.25,1.15],fluid:[.55,.46,2.25,1.9,1.7,.86,1.48],
    crystal:[.12,.09,2.8,.66,.55,1.66,.8],soft:[1.08,1.3,.32,1.6,.6,.48,.42],
    experimental:[.46,.31,2,1.6,1.3,1.25,1.45]
  };
  const v=presets[g.material];
  if(!v || !g.enabled) return p;
  const [mix,blur,bend,rim,edge,line,shine]=v;
  return {glass:{...g,opacity:g.opacity*mix,dim:g.dim*(.3+.7*mix),tintPower:g.tintPower*(.35+.65*mix),
    blur:Math.min(65,g.blur*blur),thick:g.thick*edge,alpha:g.alpha*line,refract:Math.min(52,g.refract*bend),
    rim:bound(g.rim*rim,1,49),saturation:Math.min(300,g.saturation*(g.material==="experimental"?1.24:1))},
    light:{...l,inner:l.inner*shine,rim:l.rim*shine,power:l.power*shine}};
}
function rules({ glass: g, light: l }: Pane, id: string, selector: string, simple: boolean, surface:number) {
  if (!g.enabled) return "";
  const light = (v: number) => tint(l.color, v),
    a = (l.direction * Math.PI) / 180;
  const pos = (n: number) => 50 + 40 * n + "%";
  const bg = [
    g.material==="experimental"?"linear-gradient(119deg,#67f4dc38,transparent 33%,#797bff19 55%,#ff7ac833)":"",
    g.material==="classic"?"":"radial-gradient(ellipse 75% 98% at 50% 50%,transparent 46%,"+light(l.inner*.24)+" 72%,transparent 91%)",
    g.material==="fluid"?"linear-gradient(165deg,#51cfff16,transparent 60%,#97feea18)":"",
    l.glint && g.material!=="classic" ? "radial-gradient(ellipse "+l.size+"px "+l.width*.55+"px at var(--light-x,"+pos(Math.cos(a))+") 0%,"+light(l.power*l.opacity/130)+",transparent 100%),radial-gradient(ellipse "+l.width*.48+"px "+l.size+"px at 100% var(--light-y,"+pos(Math.sin(a))+"),"+light(l.power*l.opacity/200)+",transparent 100%)" : l.glint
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
    surface===4 ? "" : "0 0 " + l.outer * 0.55 + "px " + light(l.outer * 0.48),
    surface===12 ? "0 2px 5px #03071918" : surface===4 ? "0 2px 6px #03071926" : "0 " + g.offset + "px " + g.spread + "px " + tint("#020617", g.shadow),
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
    (surface===6?Math.min(30,g.radius):surface===9||surface===10?Math.min(22,g.radius):[1,2,8,11].includes(surface)?Math.min(32,g.radius):g.radius) +
    "px!important;" +
    (surface===7||surface===3?"--shell-curve:"+g.radius+"px;":"") +
    "}" +
    (l.motion && l.travel!=="static" && l.press && !simple
      ? selector + ":active:is(button,.home-pick){scale:" + (1 - l.strength * 0.00025) + ";transition:scale " + 14000 / l.pace + "ms}"
      : "")
  );
}

// Dense lists share one pane. Row interactions still use the original surface
// IDs for the moving lens. Pins and queue items already sit on a glass panel.
const panels = surfaces.map(group => group.includes("[role=row]")
  ? ".track-pane"
  : group.split(",").filter(selector => selector !== ".s-pin").join(","));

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
    const selectors = panels.join(",");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let pointer: PointerEvent | null = null;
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
      pointer = null;
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const draw = (time: number) => {
      frame = 0;
      if (getActivity() === "hidden") return clear();
      if (time - last < 1000 / (Number(p.fps) || 240) - 1) {
        frame = requestAnimationFrame(draw);
        return;
      }
      last = time;
      // Coalesce high-rate mouse reports. Read the rectangle before writing style.
      if (pointer) {
        const {target,clientX,clientY} = pointer;
        pointer = null;
        const el = target instanceof Element ? target.closest<HTMLElement>(selectors) : null;
        if(!el?.isConnected || reduced.matches) return clear();
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return clear();
        if (el !== active) {
          clear();
          const area = areas[panels.findIndex((s)=>el.matches(s))+1] ?? {glass:g,light:l};
          light = area.light;
          if (!area.glass.enabled || !light.glint || !light.dynamic || !light.motion || light.travel==="static") return;
          active=el;
        }
        tx = 50 + ((clientX - r.left) / r.width - 0.5) * light.sensitivity;
        ty = 50 + ((clientY - r.top) / r.height - 0.5) * light.sensitivity;
      }
      if (!active?.isConnected) return clear();
      const k = bound(light.speed / (100 + light.smooth * 6), 0.02, 1);
      x += (tx - x) * k;
      y += (ty - y) * k;
      active.style.setProperty("--light-x", x.toFixed(1) + "%");
      active.style.setProperty("--light-y", y.toFixed(1) + "%");
      if (Math.abs(x - tx) + Math.abs(y - ty) > 0.4) frame = requestAnimationFrame(draw);
    };
    const follow = (e: PointerEvent) => {
      pointer = e;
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
  const profiles = [optics({glass:g,light:l}), ...surfaces.map((_, i) => areas[i+1]?optics(areas[i+1]!):undefined)];
  const styles = on
    ? panels
        .map((s, i) =>
          rules(profiles[i + 1] ?? profiles[0]!, areas[i + 1] ? "optics" + (i + 1) : "optics0", "html[data-skin=glass] :is(" + s + ")", simple, i+1),
        )
        .join("")
    : "";
  return (
    <>
      {on && !simple && (
        <svg aria-hidden="true" className="pointer-events-none absolute" width="0" height="0">
          <defs><SurfaceFilter id="drop-bend" g={{...g,material:"fluid",rgb:false,rim:12,refract:0,zoom:0,bulge:0,distort:82}}/>{profiles.map((a, i) => a?.glass.enabled && (a.glass.refract > 0 || a.glass.rgb) && <SurfaceFilter key={i} id={"optics" + i} g={a.glass} />)}</defs>
        </svg>
      )}
      <style>
        {styles +
          (on&&(profiles[6]??profiles[0])?.glass.enabled ? "html[data-skin=glass] .track-pane [role=row]{border-radius:"+Math.min(26,(profiles[6]??profiles[0]!).glass.radius)+"px}" : "")+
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
