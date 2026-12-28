import WetGlass from "@/design/WetGlass";
import { quality, useDesign } from "@/design/store";
import { useUi } from "@/state/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { artwork } from "@shared/types";
import { getActivity, subscribeActivity } from "@/lib/activity";
import { bgUrl, onPalette, palette, shownLook, type RGB } from "@/lib/look";
import { listen, onLevels, type Levels } from "@/lib/reactive";
import { usePlayer, useCurrentTrack } from "@/state/player";
import { useSettings } from "@/state/settings";

type Kind = "liquid" | "image" | "video" | "none";
interface Want {
  key: string;
  kind: Kind;
  src: string;
}
interface Layer extends Want {
  id: number;
  shown: boolean;
}

/**
 * The studio design's background, under everything: a dim field in the colours of the cover that drifts with the
 * music (or the cover itself, or your own picture / GIF / video, or nothing), then a veil that keeps it quiet under
 * the interface (Settings → Appearance: blur, dim, how much it reacts). A new background — another kind, or the next
 * track's cover — goes on top invisible, waits until it has loaded, fades in over ~1.2 s, and only then the old one
 * underneath goes away: nothing ever snaps.
 */
export default function LivingBackdrop({sample}:{sample?:string}={}) {
  const look = useSettings((s) => shownLook(s.prefs));
  const full = useUi((s) => s.fullOpen);
  const bg = useDesign((s) => (full ? s.design.fullBg : s.design.bg)),
    perf = useDesign((s) => s.design.perf);
  const cinema = useDesign((s) => s.design.full.mode === "cinema") && full;
  const saver = useSettings((s) => s.prefs.memorySaver) || perf.off || perf.save;
  const track = useCurrentTrack();
  const cover = track?.artworkUrl ? artwork(track.artworkUrl, "t500x500") : null;
  const want: Want = sample?{key:sample,kind:'image',src:sample}:
    look.bg === "liquid" && !perf.off
      ? { key: "liquid", kind: "liquid", src: "" }
      : look.bg === "cover" && cover
        ? { key: `cover:${cover}`, kind: "image", src: cover }
        : look.bg === "file" && look.bgFile
          ? { key: `file:${look.bgFile}`, kind: look.bgFileType === "video" ? "video" : "image", src: bgUrl(look.bgFile) }
          : { key: "none", kind: "none", src: "" };

  const [layers, setLayers] = useState<Layer[]>(() => [{ ...want, id: 0, shown: true }]);
  // a new background: on top, hidden until ready (adjusting state while rendering, React's pattern for this)
  const top = layers[layers.length - 1]!;
  if (top.key !== want.key) setLayers([...layers, { ...want, id: top.id + 1, shown: false }]);

  const ready = useCallback(
    (id: number) => setLayers((ls) => (ls.some((l) => l.id === id && !l.shown) ? ls.map((l) => (l.id === id ? { ...l, shown: true } : l)) : ls)),
    [],
  );
  // once a layer has faded in, everything under it can go
  const settled = (id: number) =>
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === id);
      return i > 0 && ls[i]!.shown ? ls.slice(i) : ls;
    });

  useEffect(() => {
    if (!top.shown || layers.length < 2) return;
    const timer = setTimeout(() => settled(top.id), bg.transition + 40);
    return () => clearTimeout(timer);
  }, [top.id, top.shown, layers.length, bg.transition]);
  const filter = bg.custom
    ? "blur(" + bg.blur + "px) saturate(" + bg.sat + "%) brightness(" + bg.brightness + "%) contrast(" + bg.contrast + "%)"
    : undefined;
  const dim = bg.dark ? bg.dim / 100 : 0;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--bg)]">
      {layers.map((l) => (
        <div
          key={l.id}
          className="absolute inset-0"
          style={{ opacity: l.shown ? 1 : 0, transition: "opacity " + bg.transition + "ms ease" }}
          onTransitionEnd={(e) => e.target === e.currentTarget && l.shown && settled(l.id)}
        >
          <div className="absolute inset-0" style={{ filter }}>
            {l.kind === "liquid" && <LiquidField react={look.bgReact} onReady={() => ready(l.id)} />}
            {(l.kind === "image" || l.kind === "video") && (
              <Media kind={l.kind} src={l.src} react={look.bgReact} still={saver} onReady={() => ready(l.id)} />
            )}
            {l.kind === "none" && <Ready onReady={() => ready(l.id)} />}
          </div>
        </div>
      ))}
      {bg.custom && <style>{".studio-media,.studio-field{filter:none!important}"}</style>}
      <WetGlass raw />
      {bg.custom ? (
        <div
          className="studio-veil"
          style={{
            opacity: 1,
            background: [
              "linear-gradient(rgba(4,6,12," + dim + "),rgba(4,6,12," + dim + "))",
              "linear-gradient(" + bg.angle + "deg,transparent,rgba(0,0,0," + (bg.dark ? bg.gradient / 100 : 0) + "))",
              "radial-gradient(ellipse at center,transparent 30%,rgba(0,0,0," + (bg.dark && bg.vignetteOn ? bg.vignette / 100 : 0) + "))",
              (bg.warmth >= 0 ? "rgba(255,154,52," : "rgba(62,135,255,") + Math.abs(bg.warmth) * 0.003 + ")",
            ].join(","),
          }}
        />
      ) : (
        <div className="studio-veil" style={cinema ? { opacity: 0.12 } : undefined} />
      )}
    </div>
  );
}

/** "nothing" is ready at once */
function Ready({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  return <div className="absolute inset-0 bg-[var(--bg)]" />;
}

/**
 * A video's first frame as a picture (a blob: URL), "" if it can't be read; null while loading or when not asked.
 * Memory saver draws on the processor, where a video, even a paused one, costs a third of a core: it is converted
 * again for every frame drawn. A picture costs nothing once drawn.
 */
function useFirstFrame(src: string | null): string | null {
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    let gone = false;
    let url = "";
    const v = document.createElement("video");
    const drop = () => {
      v.removeAttribute("src");
      v.load();
    };
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.preload = "auto";
    v.onloadeddata = () => {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      try {
        c.getContext("2d")?.drawImage(v, 0, 0);
        c.toBlob(
          (b) => {
            drop();
            if (gone) return;
            url = b ? URL.createObjectURL(b) : "";
            setFrame(url);
          },
          "image/jpeg",
          0.92,
        );
      } catch {
        drop();
        if (!gone) setFrame("");
      }
    };
    v.onerror = () => !gone && setFrame("");
    v.src = src;
    return () => {
      gone = true;
      drop();
      if (url) URL.revokeObjectURL(url);
      setFrame(null);
    };
  }, [src]);
  return src ? frame : null;
}

/**
 * a picture or a video, blurred by the knob, breathing a little with the bass; with Memory saver (no graphics card)
 * a video shows its first frame instead
 */
function Media({ kind, src, react, still, onReady }: { kind: "image" | "video"; src: string; react: number; still: boolean; onReady: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const playing = kind === "video" && !still;
  const frame = useFirstFrame(kind === "video" && still ? src : null);
  useEffect(() => listen(box.current), []);
  // a video only runs while someone looks at the window
  useEffect(() => {
    if (!playing) return;
    const sync = () => {
      const v = video.current;
      if (!v) return;
      if (getActivity() === "hidden") v.pause();
      else void v.play().catch(() => undefined);
    };
    sync();
    const off = subscribeActivity(sync);
    return () => {
      off();
    };
  }, [playing, src]);
  // a frame that can't be read still fades in (to nothing), like a broken file
  useEffect(() => {
    if (frame === "") onReady();
  }, [frame, onReady]);
  const picture = kind === "image" ? src : frame;
  // a broken file still fades in (to nothing) rather than holding the old picture forever
  return (
    <div ref={box} className="studio-media" style={{ ["--react-k" as string]: String(react / 40) }}>
      {playing ? (
        <video ref={video} src={src} autoPlay loop muted playsInline onLoadedData={onReady} onError={onReady} />
      ) : (
        picture && <img src={picture} alt="" draggable={false} crossOrigin="anonymous" onLoad={onReady} onError={onReady} />
      )}
    </div>
  );
}

const FRAG = `precision highp float;
uniform vec2 res; uniform float t; uniform vec4 band; uniform float high;
uniform vec3 c0, c1, c2, c3, c4;
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float a = .5, s = 0.; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 5; i++){ s += a * noise(p); p = m * p; a *= .5; } return s; }
void main(){
  vec2 uv = (gl_FragCoord.xy - .5 * res) / res.y;
  float slow = t * .05;
  vec2 q = vec2(fbm(uv * 1.3 + vec2(0., slow)), fbm(uv * 1.3 + vec2(3.1, -slow * 1.3) + band.x * .2));
  float k = 2.3 + band.y * .7;
  vec2 r = vec2(fbm(uv * 1.1 + k * q + vec2(1.7, 9.2) + slow * .7 + band.z * .15),
                fbm(uv * 1.1 + k * q + vec2(8.3, 2.8) - slow * .5 + band.w * .18));
  float f = fbm(uv * 1.2 + (2.1 + band.y * .4) * r);
  vec3 col = mix(c0, c1, smoothstep(.3, .68, f));
  col = mix(col, c2, smoothstep(.48, .88, r.x));
  col = mix(col, c3, smoothstep(.55, .92, q.y) * .8);
  col = mix(col, c4, smoothstep(.62, .95, f * r.y * 1.7) * .6);
  float lum = dot(col, vec3(.3, .59, .11));
  col = mix(vec3(lum), col, .58);
  col *= .5 + .12 * band.y + .04 * high;
  float v = smoothstep(1.3, .2, length(uv * vec2(.82, 1.)));
  col = mix(vec3(.02, .02, .024), col, .2 + .5 * v);
  gl_FragColor = vec4(col, 1.);
}`;

/**
 * The cover's palette poured into a slowly warping noise field (domain-warped fbm, a public technique), drawn at
 * 264×172 and stretched blurred over the window: a few hundred thousand pixel runs per frame, 30 frames a second, and
 * only while music plays and the window is in front. Paused, it holds still; a new palette fades in over ~1.2 s.
 */
function LiquidField({ react, onReady }: { react: number; onReady: () => void }) {
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  }, [onReady]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const k = useRef(react / 40);
  useEffect(() => {
    k.current = react / 40;
  }, [react]);

  useEffect(() => {
    const cv = canvas.current!;
    const gl = cv.getContext("webgl", { antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
    if (!gl) return;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    const vertex = shader(gl.VERTEX_SHADER, "attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }");
    const fragment = shader(gl.FRAGMENT_SHADER, FRAG);
    gl.attachShader(prog, vertex);
    gl.attachShader(prog, fragment);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const mesh = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = u("res"),
      uT = u("t"),
      uBand = u("band"),
      uHigh = u("high");
    const uC = [0, 1, 2, 3, 4].map((i) => u("c" + i));

    const playingNow = () => usePlayer.getState().status === "playing";
    let levels: Levels = { bass: 0, treble: 0, beat: 0, energy: 0 };
    let from: RGB[] = palette().field;
    let to: RGB[] = from;
    let fade = 1;
    let time = 37;
    let last = performance.now();
    // how much it moves and reacts: eases to 0 on pause and back to 1 on play (~0.5 s) instead of snapping, so
    // the field neither goes dark nor jumps bright in one frame
    let pace = playingNow() ? 1 : 0;
    const settled = () => pace === (playingNow() ? 1 : 0);

    const draw = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const target = playingNow() ? 1 : 0;
      pace = getActivity() === "active" ? pace + (target - pace) * Math.min(1, dt / 0.18) : target;
      if (Math.abs(target - pace) < 0.01) pace = target;
      time += dt * pace;
      fade = Math.min(1, fade + dt / 1.2);
      const m = fade * fade * (3 - 2 * fade);
      const kk = k.current * pace;
      const b = Math.min(1.5, levels.bass * kk),
        e = Math.min(1.5, levels.energy * kk),
        h = Math.min(1.5, levels.treble * kk);
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(uRes, cv.width, cv.height);
      gl.uniform1f(uT, time);
      gl.uniform4f(uBand, b, b, e, e);
      gl.uniform1f(uHigh, h);
      uC.forEach((loc, i) => {
        const a = from[i] ?? from[0]!,
          c = to[i] ?? to[0]!;
        gl.uniform3f(loc, a[0] + (c[0] - a[0]) * m, a[1] + (c[1] - a[1]) * m, a[2] + (c[2] - a[2]) * m);
      });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    // run at 30 fps while it moves (music playing, window in front), while a new palette fades in, or while it eases
    // into a pause or out of one
    let timer = 0;
    const tick = () => {
      draw();
      const moving = playingNow() && getActivity() === "active";
      if (!moving && fade >= 1 && settled()) stop();
    };
    const start = () => {
      if (timer) return;
      last = performance.now();
      const p = useDesign.getState().design.perf;
      timer = window.setInterval(
        tick,
        Math.max(1000 / (Number(p.fps) || 144), p.save ? 66 : p.quality === "medium" ? 33 : p.quality === "low" ? 50 : 8),
      );
    };
    const stop = () => {
      window.clearInterval(timer);
      timer = 0;
    };
    const sync = () => {
      stop();
      if (getActivity() === "hidden") return;
      if (getActivity() === "active" && (playingNow() || !settled() || fade < 1)) start();
      else draw();
    };
    const adapt = () => {
      const k = quality(useDesign.getState().design.perf);
      cv.width = Math.round(330 * k);
      cv.height = Math.round(215 * k);
      sync();
    };
    const offQuality = useDesign.subscribe((s, p) => {
      if (s.design.perf !== p.design.perf) adapt();
    });
    adapt();
    draw();
    sync();
    readyRef.current();
    // paused, the last levels are kept and faded out with the pace (they'd drop to nothing at once otherwise)
    const offLevels = onLevels((l) => {
      if (playingNow()) levels = l;
    });
    const offPalette = onPalette((p) => {
      const m = fade * fade * (3 - 2 * fade);
      from = from.map((a, i) => {
        const c = to[i] ?? a;
        return [a[0] + (c[0] - a[0]) * m, a[1] + (c[1] - a[1]) * m, a[2] + (c[2] - a[2]) * m];
      });
      to = p.field;
      fade = 0;
      sync();
    });
    const offActivity = subscribeActivity(sync);
    const offPlayer = usePlayer.subscribe((s, prev) => s.status !== prev.status && sync());
    return () => {
      stop();
      offQuality();
      offLevels();
      offPalette();
      offActivity();
      offPlayer();
      gl.useProgram(null);
      gl.deleteBuffer(mesh);
      gl.deleteProgram(prog);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
    };
  }, []);

  return <canvas ref={canvas} width={264} height={172} className="studio-field" />;
}
