import { useEffect, useRef, useState } from "react";
import { getActivity, subscribeActivity } from "@/lib/activity";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { quality, useDesign } from "./store";
import { bound, surfaces, type Values } from "./model";
import { Water } from "./water";

export const rainfall = { level: 0 };
function tile(n: number) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  return c;
}
// R and G are signed sample offsets. The transparent edge blends into the neutral field.
function lens(d: Values["drops"]) {
  const n = 64,
    normal = tile(n),
    gloss = tile(n);
  const a = normal.getContext("2d")!,
    b = gloss.getContext("2d")!;
  const field = a.createImageData(n, n),
    color = b.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const y = (Math.floor(i / n) + 0.5) / 32 - 1;
    const x = (((i % n) + 0.5) / 32 - 1) * (1 - y * 0.09);
    const r = Math.hypot(x, y);
    if (r >= 1) continue;
    const edge = bound((1 - r) / (0.04 + d.soft * 0.002), 0, 1);
    const z = Math.sqrt(1 - r * r),
      rim = r ** (4 + d.bulge * 0.05);
    const power = (d.zoom * 0.006 + d.distort * 0.012 * rim) * (1 + d.bulge * 0.006 * z);
    field.data.set([bound(128 - 124 * power * x, 0, 255), bound(128 - 124 * power * y, 0, 255), 128, edge * 255], i * 4);
    const spot = Math.exp(-((x + 0.31) ** 2 + (y + 0.58) ** 2) / (d.size * 0.00068));
    const arc = Math.max(0, -y * 0.9 - x * 0.45) ** 3 * Math.exp(-((r - 0.8) ** 2) / 0.006);
    const bounce = Math.max(0, y + 0.15 * x) ** 4 * Math.exp(-((r - 0.68) ** 2) / 0.025);
    const lit = ((spot + arc * 0.95 + bounce * 0.88) * d.shine) / 75;
    const shadow = ((rim * 0.8 + Math.max(0, -y) * 0.38) * d.shadow) / 60;
    const value = bound(lit - shadow, -1, 1);
    color.data.set(value > 0 ? [229, 244, 255, 255 * edge * value] : [3, 10, 21, -244 * edge * value], i * 4);
  }
  a.putImageData(field, 0, 0);
  b.putImageData(color, 0, 0);
  return { normal, gloss };
}

function clip(el: HTMLElement) {
  const paths: string[] = [];
  for (const node of document.querySelectorAll(surfaces.join(","))) {
    if (node.closest(".s-shell.full-open") && !node.closest(".now-playing")) continue;
    const { x, y, width: w, height: h } = node.getBoundingClientRect();
    if (w < 6 || h < 6 || x > innerWidth || y > innerHeight || y + h < 0 || x + w < 0) continue;
    const r = Math.min(w / 2, h / 2, parseFloat(getComputedStyle(node).borderRadius) || 0);
    paths.push(
      "M" +
        (x + r) +
        " " +
        y +
        "h" +
        (w - r * 2) +
        "q" +
        r +
        " 0 " +
        r +
        " " +
        r +
        "v" +
        (h - 2 * r) +
        "q0 " +
        r +
        " " +
        -r +
        " " +
        r +
        "h" +
        (2 * r - w) +
        "q" +
        -r +
        " 0 " +
        -r +
        " " +
        -r +
        "v" +
        (2 * r - h) +
        "q0 " +
        -r +
        " " +
        r +
        " " +
        -r +
        "Z",
    );
  }
  el.style.clipPath = paths.length ? 'path("' + paths.join(" ") + '")' : "inset(100%)";
}

/** One displacement field for the whole viewport. Only normals are encoded, never screen contents. */
export default function WetGlass({ raw = false }: { raw?: boolean }) {
  const d = useDesign((s) => s.design.drops),
    p = useDesign((s) => s.design.perf),
    full = useUi((s) => s.fullOpen);
  const lite = useSettings((s) => s.prefs.memorySaver || s.prefs.look.lite);
  const active = d.enabled && !p.off && (d.layer === "raw") === raw && !((full && d.layer === "main") || (!full && d.layer === "full"));
  const [leaving, leave] = useState(false);
  const surface = useRef<HTMLCanvasElement>(null),
    img = useRef<SVGFEImageElement>(null),
    root = useRef<HTMLDivElement>(null);
  const mounted = active || leaving;
  useEffect(() => {
    if (active) {
      const frame = requestAnimationFrame(() => leave(true));
      return () => cancelAnimationFrame(frame);
    }
    const timer = setTimeout(() => leave(false), 620);
    return () => clearTimeout(timer);
  }, [active]);
  useEffect(() => {
    const canvas = surface.current,
      image = img.current,
      element = root.current;
    if (!canvas || !image || !element || !mounted) return;
    const ctx = canvas.getContext("2d")!,
      map = tile(1),
      dis = map.getContext("2d", { alpha: false })!;
    const water = new Water();
    // Encode normals asynchronously. One pending map is enough even on a busy GPU.
    let pending = false, disposed = false, url = "";
    const publish = () => {
      pending = true;
      map.toBlob(blob => {
        pending = false;
        if (disposed || !blob || getActivity() === "hidden") return;
        const old = url;
        url = URL.createObjectURL(blob);
        image.setAttribute("href", url);
        if (old) URL.revokeObjectURL(old);
      });
    };
    let w = 0,
      h = 0,
      frame = 0,
      last = 0,
      mask = 0,
      lastMap = 0,
      wet = 0,
      lag = 0,
      factor = 1;
    let config = useDesign.getState().design.drops,
      sprites = lens(config);
    const scale = quality(p) * (lite ? 0.65 : 1),
      reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const resize = () => {
      w = Math.max(1, innerWidth);
      h = Math.max(1, innerHeight);
      const k = Math.min(devicePixelRatio * scale, Math.sqrt(2450000 / (w * h)));
      const m = Math.min(0.65, Math.sqrt(248000 / (w * h)) * scale * factor);
      canvas.width = Math.ceil(w * k);
      canvas.height = Math.ceil(h * k);
      map.width = Math.ceil(w * m);
      map.height = Math.ceil(h * m);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      dis.setTransform(m, 0, 0, m, 0, 0);
      mask = 0;
    };
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const cap = Math.min(
        Number(p.fps) || 240,
        lite || p.save || reduced.matches ? 15 : getActivity() === "active" ? (p.quality === "medium" ? 30 : p.quality === "low" ? 20 : 144) : 20,
      );
      if (now - last < 1000 / cap - 1) return;
      const elapsed = now - last,
        dt = Math.min(0.1, elapsed / 1000);
      last = now;
      if (p.adaptive && factor > 0.55 && elapsed > 1800 / cap && ++lag > 15) {
        factor *= 0.75;
        lag = 0;
        resize();
      }
      const { drops, physics, weather } = useDesign.getState().design;
      if (drops !== config) {
        config = drops;
        sprites = lens(config);
      }
      const target = weather.sync ? rainfall.level : 1;
      wet = target > wet ? target : Math.max(target, wet - dt / Math.max(0.001, weather.dry));
      if (config.layer !== "glass" && element.style.clipPath) element.style.clipPath = "";
      if (config.layer === "glass" && now - mask > 200) {
        clip(element);
        mask = now;
      }
      const distort =
        !pending && config.refract > 0 && !lite && now - lastMap >= 1000 / (p.save ? 10 : p.quality === "ultra" ? 45 : p.quality === "medium" ? 15 : 24) - 1;
      if (!wet && !water.beads.length && !water.traces.length && lastMap < 0) return;
      water.step(dt, w, h, config, physics, wet);
      ctx.clearRect(0, 0, w, h);
      if (distort) {
        dis.globalAlpha = 1;
        dis.fillStyle = "#808080";
        dis.fillRect(0, 0, w + 3, h + 3);
      }
      if (config.wet && wet) {
        ctx.fillStyle = "rgba(170,200,236," + config.wet * 0.0012 * Math.min(1, wet) + ")";
        ctx.fillRect(0, 0, w, h);
      }
      for (const t of water.traces) {
        const alpha = t.left / t.life;
        const len = Math.max(t.w * 1.35, Math.abs(t.endY - t.y) + 1);
        ctx.globalAlpha = (alpha * physics.opacity) / 100;
        ctx.drawImage(sprites.gloss, t.x - t.w / 2, t.y - t.w * 0.45, t.w, len);
        if (distort && physics.distort) {
          dis.globalAlpha = (alpha * physics.distort) / 100;
          dis.drawImage(sprites.normal, t.x - t.w / 2, t.y - t.w * 0.45, t.w, len);
        }
      }
      for (const b of water.beads) {
        const fade = bound(Math.min(b.age * 3, (b.ttl - b.age) * 1.4), 0, 1);
        const ratio = 1 + b.stretch + Math.min(0.6, b.v * 0.004) + 0.07 * Math.sin(b.seed + 2 * b.age);
        const x = b.r / Math.sqrt(ratio),
          y = b.r * Math.sqrt(ratio);
        ctx.globalAlpha = fade * (0.56 + 0.44 * Math.min(1, b.r / 8));
        ctx.drawImage(sprites.gloss, b.x - x, b.y - y, 2 * x, 2 * y);
        if (distort) {
          dis.globalAlpha = fade * Math.min(1, b.r / 10);
          dis.drawImage(sprites.normal, b.x - x, b.y - y, 2 * x, 2 * y);
        }
      }
      ctx.globalAlpha = 1;
      if (distort) {
        publish();
        lastMap = now;
      }
      if (!wet && !water.beads.length && !water.traces.length && distort) lastMap = -1;
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      last = performance.now();
      if (getActivity() !== "hidden") frame = requestAnimationFrame(draw);
    };
    const off = subscribeActivity(sync);
    resize();
    sync();
    window.addEventListener("resize", resize);
    return () => {
      off();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      disposed = true;
      image.removeAttribute("href");
      if (url) URL.revokeObjectURL(url);
      map.width = 0;
    };
  }, [mounted, p, lite, d.layer]);
  const id = raw ? "wet-back" : "wet-surface";
  if (!mounted) return null;
  return (
    <div
      ref={root}
      aria-hidden="true"
      className="wet-surface pointer-events-none fixed inset-0"
      style={{
        opacity: active ? d.opacity / 100 : 0,
        zIndex: raw ? "auto" : d.layer === "back" ? 2 : 12,
        transition: "opacity .6s",
        backdropFilter: d.refract && !lite ? "url(#" + id + ")" : "none",
      }}
    >
      <svg width="0" height="0" className="absolute">
        <defs>
          <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feFlood floodColor="#808080" result="neutral" />
            <feImage ref={img} preserveAspectRatio="none" result="lens" />
            <feComposite in="lens" in2="neutral" operator="over" result="normal" />
            <feDisplacementMap in="SourceGraphic" in2="normal" xChannelSelector="R" yChannelSelector="G" scale={d.refract * 0.25} />
          </filter>
        </defs>
      </svg>
      <canvas ref={surface} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
