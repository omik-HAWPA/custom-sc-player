import { LetterLine, EffectSelect } from "./LyricMotion";
import { flowing, travelTime, easeInOut } from "@/design/lyricMotion";
import {Dislike,Mix} from "@/components/player/Taste";
import { Scene } from "@/design/Deck";
import {staging} from "@/lib/stage";
import { useDesign, useStudio } from "@/design/store";
import { original } from "@/design/model";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { artwork, isLocalTrack, type Lyrics, type Track } from "@shared/types";
import { analyser, currentTime } from "@/audio/engine";
import { useT } from "@/i18n";
import { usePlayingLoop } from "@/lib/playingLoop";
import { duration } from "@/lib/format";
import { player, useCurrentTrack, usePlayer, usePosition, useStreamTrack } from "@/state/player";
import { useNav } from "@/state/nav";
import { useRoom } from "@/state/room";
import { useSettings } from "@/state/settings";
import { useSocial } from "@/state/social";
import { useUi, type FullTab } from "@/state/ui";
import RoomPanel from "../room/RoomPanel";
import { ReviewBar } from "../settings/LyricsReview";
import { Avatar } from "../social/bits";
import { IconButton } from "../ui/Buttons";
import Icon from "../ui/Icon";
import { WindowButtons } from "../chrome/TitleBar";
import { QueueList, useSourceLabel } from "../studio/Queue";
import { outlinePoint, spectrum } from "./CoverRing";
import { LyricsSource, ManualSearch, SuggestLink, useShownLyrics } from "./LyricsPanel";
import { BottomSpectrum, SpectrumPopover } from "./Spectrum";
import { AddToPlaylistButton, LikeButton, PlayButton } from "./PlayerBar";
import Waveform from "./Waveform";

const BANDS = 48;

/**
 * The big cover with thin spectrum lines standing out of its outline: the lows at the bottom, the highs at the top,
 * mirrored left and right; the loud ones take the accent, a faint light breathes behind.
 */
/** Shared by the vertical and full-size decks. */
export function Halo({ track, size }: { track: Track; size: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reach = Math.round(size * 0.25);
  const gap = Math.round(size * 0.04);
  const pad = gap + reach + 6;
  const box = size + pad * 2;
  const levels = useRef(new Float32Array(BANDS));
  const buf = useRef<Uint8Array<ArrayBuffer> | null>(null);
  // Spectrum settings: rays here only when the sound is drawn around the cover
  const look = useSettings((s) => s.prefs.spectrum);
  const off = useDesign((s) => s.design.perf.off);
  const rays = !off && (look.place === "cover" || look.place === "both");

  usePlayingLoop(
    () => {
      if (off) return;
      const cv = canvas.current;
      if (!cv) return;
      const g = cv.getContext("2d")!;
      const s = 2;
      const node = analyser();
      buf.current ??= new Uint8Array(node.frequencyBinCount);
      spectrum(node, buf.current, levels.current);
      const lv = levels.current;
      g.clearRect(0, 0, cv.width, cv.height);
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() || "200, 180, 240";
      const bass = (lv[1]! + lv[2]! + lv[3]!) / 3;
      const c = (pad + size / 2) * s;
      const bloom = g.createRadialGradient(c, c, size * 0.3 * s, c, c, size * 0.85 * s);
      bloom.addColorStop(0, `rgba(${accent}, ${0.1 + bass * 0.08})`);
      bloom.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = bloom;
      g.fillRect(0, 0, cv.width, cv.height);
      if (!rays) return;
      const n = Math.round(size * (look.style === "bars" ? 0.32 : 0.55));
      g.lineWidth = (look.style === "bars" ? 3.4 : 1.6) * s;
      g.lineCap = look.style === "bars" ? "round" : "butt";
      for (let i = 0; i < n; i++) {
        const m = Math.abs((((i / n) * 2 + 1) % 2) - 1);
        const v = lv[Math.min(BANDS - 1, Math.floor(m * BANDS * 0.85))]!;
        const [px, py, nx, ny] = outlinePoint(i / n, (pad - gap) * s, (pad - gap) * s, (size + gap * 2) * s, (size + gap * 2) * s, (8 + gap) * s);
        const len = Math.min(reach, 3 + v * v * reach * 0.9) * s;
        const color =
          look.color === "white"
            ? `rgba(255,255,255,${0.2 + v * 0.7})`
            : v > 0.55
              ? `rgba(${accent}, ${0.55 + v * 0.35})`
              : `rgba(255,255,255,${0.14 + v * 0.4})`;
        if (look.style === "dots") {
          g.fillStyle = color;
          const d = 2.6 * s;
          for (let k = 0; k * d * 1.7 <= len; k++) {
            g.beginPath();
            g.arc(px + nx * (k * d * 1.7 + d / 2), py + ny * (k * d * 1.7 + d / 2), d / 2, 0, Math.PI * 2);
            g.fill();
          }
          continue;
        }
        g.strokeStyle = color;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + nx * len, py + ny * len);
        g.stroke();
      }
    },
    () => {
      levels.current.fill(0);
      const cv = canvas.current;
      cv?.getContext("2d")!.clearRect(0, 0, cv.width, cv.height);
    },
    [size, rays, look.style, look.color, off],
  );

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {!off && (
        <canvas
          ref={canvas}
          width={box * 2}
          height={box * 2}
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{ width: box, height: box, left: -pad, top: -pad }}
        />
      )}
      <div className="np-cover relative h-full w-full overflow-hidden rounded-lg bg-[var(--paper)] shadow-[0_30px_70px_rgba(0,0,0,0.55)]">
        {track.artworkUrl && (
          <img src={artwork(track.artworkUrl, "t500x500") ?? undefined} alt="" className="h-full w-full object-cover" draggable={false} />
        )}
      </div>
    </div>
  );
}

/** Shared by the vertical and full-size decks. */
export function Elapsed() {
  const position = usePosition((s) => s.position);
  return <span className="font-type text-xs tabular-nums text-muted">{duration(position * 1000)}</span>;
}

/** Studio, full screen: the volume under the transport. */
/** Shared by the vertical and full-size decks. */
export function FullVolume({ width }: { width: number | string }) {
  const t = useT();
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const shown = muted ? 0 : volume;
  return (
    <div className="mt-3 flex items-center gap-2.5" style={{ width }}>
      <button
        type="button"
        onClick={player.toggleMute}
        aria-label={muted ? t.unmute : t.mute}
        title={muted ? t.unmute : t.mute}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:text-text"
      >
        <Icon name={muted || volume === 0 ? "mute" : "volume"} size={16} />
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={shown}
        aria-label={t.volume}
        onChange={(e) => player.setVolume(Number(e.target.value))}
        onWheel={(e) => player.setVolume(volume + (e.deltaY < 0 ? 0.05 : -0.05))}
        className="s-vol !w-auto flex-1"
        style={{ "--fill": `${shown * 100}%` } as CSSProperties}
      />
    </div>
  );
}

/** Shared by the vertical and full-size decks. */
export function StudioPlay() {
  const t = useT();
  const status = usePlayer((s) => s.status);
  const active = status === "playing" || status === "loading";
  return (
    <button
      type="button"
      onClick={player.toggle}
      aria-label={active ? t.pause : t.play}
      title={active ? t.pause : t.play}
      className="s-pp h-[52px] w-[52px]"
    >
      <Icon name={active ? "pause" : "play"} size={22} />
    </button>
  );
}

/** Cover, title, waveform and transport, sized to the space they have. */
function Stage({ track, sound, studio = false }: { track: Track; sound: Track | null; studio?: boolean }) {
  const t = useT();
  const go = useNav((s) => s.go);
  const close = useUi((s) => s.closeFull);
  const repeat = usePlayer((s) => s.repeat);
  const durationS = usePlayer((s) => s.duration);
  const canSend = useSocial((s) => !!s.status?.profile);
  const openSend = useSocial((s) => s.openSend);
  // Spectrum → White / Accent colours the waveform and the ♥ here too
  const white = useSettings((s) => s.prefs.spectrum.color === "white");
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(300);

  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      // the halo needs ~0.24 of the cover on each side; title, waveform and buttons ~210 px under it
      setSize(Math.round(Math.max(150, Math.min(340, (height - (studio ? 252 : 214)) / 1.5, width / 1.6))));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [studio]);

  const repeatLabel = repeat === "off" ? t.repeatOff : repeat === "all" ? t.repeatAll : t.repeatOne;
  const width = Math.max(300, Math.min(440, size + 80));

  return (
    <div ref={box} className="flex h-full min-h-0 w-full min-w-0 flex-col items-center justify-center">
      <div style={{ margin: `${Math.round(size * 0.24)}px 0` }}>
        <Halo track={track} size={size} />
      </div>
      <div className="np-ui flex items-end gap-3" style={{ width }}>
        <div className="min-w-0 flex-1">
          <p
            className={`np-title truncate font-semibold leading-tight text-text ${studio ? "text-[22px] tracking-[-0.015em]" : "text-[1.45rem]"}`}
            title={track.title}
          >
            {track.title}
          </p>
          <button
            type="button"
            onClick={() => {
              close();
              go({ name: "profile", userId: track.user.id });
            }}
            className="mt-1 block max-w-full truncate text-sm text-muted hover:text-text hover:underline"
          >
            {track.artist}
          </button>
        </div>
        {canSend && !studio && !isLocalTrack(track.id) && <IconButton icon="send" label={t.sendToFriends} onClick={() => openSend(track)} />}
        <><LikeButton track={track} white={white} /><Dislike track={track}/></>
        <AddToPlaylistButton track={track} />
      </div>
      <div className="np-ui mt-3" style={{ width }}>
        {sound ? <Waveform key={sound.id} track={sound} height={34} white={white} /> : <div className="h-[34px]" />}
        <div className="mt-1 flex justify-between">
          <Elapsed />
          <span className="font-type text-xs tabular-nums text-muted">{duration((durationS || 0) * 1000)}</span>
        </div>
      </div>
      <div className="np-ui mt-2 flex items-center justify-between" style={{ width }}>
        <Mix />
        <IconButton icon="prev" label={t.previous} onClick={player.prev} />
        {studio ? <StudioPlay /> : <PlayButton />}
        <IconButton icon="next" label={t.next} onClick={player.next} />
        <IconButton icon={repeat === "one" ? "repeatOne" : "repeat"} label={repeatLabel} on={repeat !== "off"} onClick={player.cycleRepeat} />
      </div>
      {studio && (
        <div className="np-ui">
          <FullVolume width={width} />
        </div>
      )}
    </div>
  );
}

/** how far (0..1) each word of a line has been sung: the line's time is shared out by the length of its words */
function sweep(words: string[], start: number, next: number, now: number) {
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  const span = Math.min((next - start) * 0.9, Math.max(1.2, total * 0.075));
  const p = (now - start) / span;
  let at = 0;
  return words.map((w) => {
    const a = at / total;
    const b = (at + w.length) / total;
    at += w.length + 1;
    return Math.max(0, Math.min(1, (p - a) / (b - a)));
  });
}

/**
 * Synced words, big: the line being sung lights up word by word (timed by word length — the words come with line
 * times only), the lines around it soften with distance. It follows the song unless you scrolled in the last 4 s; a
 * click on a line jumps there.
 */
function boundFill(fraction: number, speed: number, duration: number, ease: number) {
  const n = Math.min(1, (((fraction * speed) / 100) * 440) / Math.max(1, duration));
  return fraction === 1 ? 1 : n + ((n * n * (3 - 2 * n) - n) * ease) / 100;
}
function lyricOffset(box:HTMLElement,row:HTMLElement,anchor:number){
  const half=row.offsetHeight/2;
  const center=Math.min(box.clientHeight-half,Math.max(half,box.clientHeight*anchor));
  return Math.max(0,row.offsetTop+half-(row.offsetHeight>box.clientHeight?half:center));
}

// With wrapping disabled, fit each line to its column without shrinking the whole song.
function useLineFit(box: React.RefObject<HTMLDivElement | null>, enabled: boolean, content: unknown, at: number, style: unknown) {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !enabled) return;
    let live = true;
    const fit = () => {
      if (!live || !el.clientWidth) return;
      const spans = Array.from(el.querySelectorAll<HTMLElement>(".ly-fit"));
      const parent = spans[0]?.parentElement;
      if (!parent) return;
      const css = getComputedStyle(parent);
      const width = Math.max(1, parent.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 2);
      const factors = spans.map(span => Math.min(1, width / Math.max(1, span.offsetWidth)));
      spans.forEach((span, i) => {span.style.zoom = String(factors[i])});
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    void document.fonts.ready.then(fit);
    return () => { live = false; observer.disconnect() };
  },[box,enabled,content,at,style]);
}
function SweepLines({ lines }: { lines: NonNullable<Lyrics["synced"]> }) {
  const t = useT();
  const l = useDesign((s) => s.design.lyrics),
    mode = useDesign((s) => s.design.full.mode);
  const style =
    l.style === "classic" ? (mode === "cinema" ? "subtitles" : mode === "minimal" ? "single" : mode === "focus" ? "focus" : l.style) : l.style;
  const flow = flowing(l.animation);
  // Selecting a motion preset must not change the font, margins or wrapping.
  const layout = flow || l.animation==="classic" ? {...l,animation:original.lyrics.animation,speed:original.lyrics.speed,
    duration:original.lyrics.duration,ease:original.lyrics.ease,strength:original.lyrics.strength} : l;
  const custom = style !== "classic" || JSON.stringify(layout) !== JSON.stringify(original.lyrics);
  const wrap=l.wrap;
  const count = l.lines || (style === "single" ? 1 : ["subtitles", "double"].includes(style) ? 2 : 0);
  const vertical = custom ? l.vertical / 100 : 0.4;
  const speed = l.animation === "off" ? 0 : (l.duration * 100) / l.speed;
  const studioWords = useSettings((s) => s.prefs.look.design === "studio");
  const box = useRef<HTMLDivElement>(null);
  const userScroll = useRef(0);
  const [at, setAt] = useState(-1);
  const lastRow = useRef(-1);
  const [resume,follow] = useState(0);
  const timer = useRef(0);
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  const interval = (lines[at+1]?.t??(lines[at]?.t??0)+5)-(lines[at]?.t??0);
  const travel=travelTime(l,interval);
  useLineFit(box,!l.wrap,lines,at,l);
  const words = useMemo(() => lines.map((l) => l.text.split(/\s+/).filter(Boolean)), [lines]);

  const paint = () => {
    const now = currentTime() + (flow ? .085 : .2);
    let cur = -1;
    for (let i = 0; i < lines.length; i++)
      if (lines[i]!.t <= now) cur = i;
      else break;
    setAt(cur);
    if (cur < 0 || flow) return;
    const row = box.current?.querySelector<HTMLElement>(`[data-line="${cur}"]`);
    const spans = row?.querySelectorAll<HTMLElement>(".w");
    if (!spans?.length) return;
    const timed = lines[cur]!.words;
    // the source's own word times when it has them (a small lead only), else shared out by word length
    const k = timed
      ? timed.map((w) => Math.max(0, Math.min(1, (now - 0.15 - w.t) / Math.max(0.05, w.end - w.t))))
      : sweep(words[cur]!, lines[cur]!.t, lines[cur + 1]?.t ?? lines[cur]!.t + 5, now);
    const power = l.animation === "words" ? l.strength / 100 : 1;
    spans.forEach((s, i) => {
      const fraction = k[i] ?? 0;
      const progress = l.animation === "words" ? boundFill(fraction, l.speed, l.duration, l.ease) : fraction;
      s.style.setProperty("--k", (1 - power + power * progress) * 100 + "%");
    });
  };
  // 15 times a second while the window is visible behind another one (a second screen): fast rap changes lines more
  // often than the player's time updates come
  usePlayingLoop(paint, paint, [lines, l], 66);
  // paused, a seek still moves the light; new times show at once
  useEffect(
    () => {
      const first = requestAnimationFrame(paint);
      const off = usePosition.subscribe(() => usePlayer.getState().status !== "playing" && paint());
      return () => {
        cancelAnimationFrame(first);
        off();
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, l],
  );

  // lines coming quicker than every 1.5 s (fast rap): the easing would keep them behind the voice
  const fast = useMemo(() => {
    const gaps = lines
      .slice(1)
      .map((l, i) => l.t - lines[i]!.t)
      .filter((g) => g > 0)
      .sort((a, b) => a - b);
    return gaps.length > 4 && gaps[gaps.length >> 1]! < 1.5;
  }, [lines]);

  useEffect(() => {
    const el = box.current;
    if (!el || Date.now() - userScroll.current < 4000) return;
    const row = el.querySelector<HTMLElement>(`[data-line="${Math.max(0, at)}"]`);
    if (!row) return;
    const top = lyricOffset(el,row,vertical);
    const jump=lastRow.current<0||Math.abs(lastRow.current-at)>1;
    lastRow.current=at;
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches||useDesign.getState().design.perf.off;
    if(reduced||flow&&(jump||!travel||count===1)){
      el.scrollTop=top;
      return;
    }
    if (!flow && (!custom || !speed || fast || count === 1)) {
      el.scrollTo({ top, behavior: fast || !speed || count === 1 ? "instant" : "smooth" });
      return;
    }
    const from = el.scrollTop,
      start = performance.now();
    let frame = 0;
    if(Math.abs(from-top)<.5)return;
    const tick = (time: number) => {
      if (Date.now() - userScroll.current < 4000) return;
      const k = Math.max(0, Math.min(1, (time - start) / (flow?travel:speed)));
      const bias = l.animation === "scroll" || l.animation === "mix" ? Math.sin(k * Math.PI) * l.strength * 0.001 : 0;
      el.scrollTop = from + (top - from) * (flow ? easeInOut(k,l.ease) : k + ((1 - (1 - k) ** 3 - k) * l.ease) / 100 + bias);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [at, fast, vertical, speed, l, custom, count, flow, travel, resume]);

  useLayoutEffect(()=>{
    const el=box.current;
    const row=el?.querySelector<HTMLElement>('[data-line="'+Math.max(0,at)+'"]');
    if(!el||!row)return;
    let width=el.clientWidth,height=el.clientHeight,lineHeight=row.offsetHeight;
    const observer=new ResizeObserver(()=>{
      if(width===el.clientWidth&&height===el.clientHeight&&lineHeight===row.offsetHeight)return;
      width=el.clientWidth;height=el.clientHeight;lineHeight=row.offsetHeight;
      if(Date.now()-userScroll.current>=4000)el.scrollTop=lyricOffset(el,row,vertical);
    });
    observer.observe(el);observer.observe(row);
    return ()=>observer.disconnect();
  },[at,vertical]);

  return (
    <div
      ref={box}
      data-style={style}
      data-motion={l.animation}
      data-flow={flow}
      data-word={style === "karaoke" || l.animation === "words" || (l.animation === "classic" && style === "classic")}
      style={
        custom
          ? ({
              "--ly-step": travel+"ms",
              "--ly-wrap": l.wrap ? "normal" : "nowrap",
              "--ly-font": l.font,
              "--ly-height": l.spacing,
              "--ly-space": l.tracking + "px",
              "--ly-size": l.size + "px",
              "--ly-weight": l.weight,
              "--ly-align":
                l.align === "auto" ? (["center", "single", "double", "subtitles", "minimal"].includes(style) ? "center" : "left") : l.align,
              "--ly-active": l.active,
              "--ly-inactive": l.inactive,
              "--ly-alpha": l.alpha / 100,
              "--ly-muted": l.muted / 100,
              "--ly-blur": (style === "focus" ? Math.max(3, l.blur) : l.blur) + "px",
              "--ly-scale": (l.scale / 100) * (style === "focus" ? 1.1 : 1),
              "--ly-shadow": l.shadow + "px",
              "--ly-glow": (l.lit ? l.glow : 0) + "px",
              "--ly-time": speed + "ms",
              "--ly-ease": "cubic-bezier(.2," + l.ease / 100 + ",.35,1)",
              "--ly-strength": l.strength / 100,
              paddingInline: "min("+l.padding+"px, 16%)",
              maskImage: "linear-gradient(transparent,black " + l.fade + "%,black " + (100 - l.fade) + "%,transparent)",
            } as CSSProperties)
          : ({"--ly-step":travel+"ms"} as CSSProperties)
      }
      onWheel={() => {
        userScroll.current=Date.now();
        window.clearTimeout(timer.current);
        timer.current=window.setTimeout(()=>follow(n=>n+1),4010);
      }}
      className={`np-lines relative h-full w-full overflow-y-auto pr-10${custom ? " styled-lines" : ""}${fast ? " fast" : ""}`}
      data-keys-own
    >
      <div style={{ height: vertical * 100 + "%" }} />
      {lines.map((line, i) => {
        const d = Math.abs(i - at);
        const first = Math.max(0, at - Math.floor((count - 1) / 2));
        const hidden = Boolean(count) && (i < first || i >= first + count);
        return (
          <button
            key={`${line.t}-${i}`}
            type="button"
            data-line={i}
            style={hidden ? { visibility: "hidden", opacity: 0 } : undefined}
            onClick={() => {
              userScroll.current = 0;
              window.clearTimeout(timer.current);
              if(i===at)follow(n=>n+1);
              player.seek(line.t);
            }}
            className={`np-line ${i === at ? "on" : d === 1 ? "near" : d > 2 ? "far" : ""}`}
          >
            <span className={custom && !wrap ? "ly-fit" : undefined}>
            {flow&&i===at&&line.text.trim()?(
              <LetterLine line={line} next={lines[i+1]?.t??Math.max(line.t+5,line.words?.at(-1)?.end??0)} options={l}/>
            ):line.words?.length ? (
              line.words.map((w, j) => (
                <span key={j} className={w.bg ? "w bg" : "w"}>
                  {w.text}
                </span>
              ))
            ) : words[i]!.length ? (
              words[i]!.map((w, j) => (
                <span key={j}>
                  {j > 0 && " "}
                  <span className="w">{w}</span>
                </span>
              ))
            ) : (
              <span className="np-gap">{studioWords ? t.instrumentalShort : "♪"}</span>
            )}
            </span>
          </button>
        );
      })}
      <div style={{ height: custom ? (1 - vertical) * 100 + "%" : "55%" }} />
    </div>
  );
}

/** The right side: synced words, plain words (until they are synced, when Auto-sync is on), or nothing. */
/** Shared by the vertical and full-size decks. */
export function Words({ track }: { track: Track }) {
  const q = useShownLyrics(staging?null:track);
  const label=useT().atelier.liveText;
  const sample=useMemo(()=>staging?{synced:label.split("|").map((text,i)=>({text,t:i*2.5})),aligned:false,plain:null}:null,[label]);
  const l = sample??q.data;
  const opt = useDesign((s) => s.design.lyrics);
  const plainBox=useRef<HTMLDivElement>(null);
  useLineFit(plainBox,!opt.wrap,l?.plain,-1,opt);
  const panel = (child: ReactNode) => (
    <div
      className={"lyrics-panel " + (opt.glass ? "s-glass lyrics-glass" : "")}
      style={{ width: opt.width + "%", height: opt.height + "%", margin: "auto", borderRadius: opt.glass ? 22 : 0 }}
    >
      {child}
    </div>
  );
  if (!staging&&q.isPending) return <LyricsSkeleton />;
  if (l?.synced?.length) return panel(<SweepLines key={l.aligned ? "aligned" : "source"} lines={l.synced} />);
  if (l?.plain)
    return panel(
      <div ref={plainBox} className={"np-lines h-full overflow-y-auto pr-10"+(flowing(opt.animation)?" ly-plain-in":"")} data-keys-own>
        <p
          style={
            JSON.stringify(opt) === JSON.stringify(original.lyrics)
              ? undefined
              : {
                  fontFamily: opt.font,
                  fontSize: opt.size,
                  fontWeight: opt.weight,
                  lineHeight: opt.spacing,
                  letterSpacing: opt.tracking,
                  color: opt.active,
                  opacity: opt.alpha / 100,
                  textAlign: opt.align === "auto" ? "center" : (opt.align as CSSProperties["textAlign"]),
                  whiteSpace: opt.wrap ? "pre-wrap" : "pre",
                }
          }
          className="whitespace-pre-line py-[18vh] text-[1.35rem] font-medium leading-relaxed text-text/80"
        >
          {opt.wrap?l.plain:l.plain.split(/\r?\n/).map((text,index)=><span className="block" key={index}><span className="ly-fit">{text||"\u00a0"}</span></span>)}
        </p>
      </div>,
    );
  return null;
}

function hasWords(l: Lyrics | null | undefined) {
  return !!(l?.synced?.length || l?.plain);
}

const TABS: { id: FullTab; icon: "lyrics" | "queue" | "wave" }[] = [
  { id: "lyrics", icon: "lyrics" },
  { id: "queue", icon: "queue" },
  { id: "visualizer", icon: "wave" },
];

/**
 * Studio: the full screen player over the whole window — its own top bar ("Playing from …", Send to friends, back,
 * window buttons), the cover with its spectrum on the left, and on the right the words, the queue or nothing but the
 * picture (Visualizer); a dock at the bottom right switches them and opens Background.
 */
/**
 * The stage keeps its width; without a right side it glides to the middle (and grows a little for Visualizer) instead
 * of jumping there, and the right side fades in and out.
 */
export function StudioBody({
  track,
  sound,
  right,
  scale,
  bottom,
  children,
}: {
  track: Track;
  sound: Track | null;
  right: boolean;
  scale: number;
  bottom: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => {
      const cs = getComputedStyle(el);
      setInner(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const width = Math.round(Math.min(620, Math.max(360, inner * 0.45)));
  const x = right ? 0 : Math.max(0, (inner - width) / 2);
  return (
    <div ref={box} className="absolute inset-x-0 bottom-0 top-12 flex min-h-0 gap-6 pl-6 pr-14" style={{ paddingBottom: bottom }}>
      <motion.div
        className="flex min-h-0 shrink-0"
        style={{ width }}
        initial={false}
        animate={{ x, scale }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <Stage track={track} sound={sound} studio />
      </motion.div>
      <AnimatePresence initial={false}>
        {right && (
          <motion.div
            key="right"
            className="flex min-h-0 min-w-0 flex-1 justify-center pt-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { delay: 0.15, duration: 0.4 } }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Waiting for the words: a few quiet lines where they will be. */
function LyricsSkeleton() {
  const t = useT();
  return (
    <div className="flex w-full flex-col justify-center gap-6 pb-[8vh]" aria-label={t.loadingMore} role="status">
      {[72, 58, 84, 46, 66].map((w, i) => (
        <span key={i} className="np-skel block h-[26px] rounded-md" style={{ width: `${w}%`, animationDelay: `${i * 0.12}s` }} />
      ))}
    </div>
  );
}

/**
 * Resting (Settings → Appearance → Let the player rest): true after a few seconds without the mouse or keys, false at
 * the first move. Only while `on`.
 */
/** Shared by the vertical and full-size decks. */
export function useResting(on: boolean) {
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!on) return;
    const rest = () => setResting(true);
    let timer = window.setTimeout(rest, 3000);
    const wake = () => {
      setResting(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, 3000);
    };
    const events = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    for (const e of events) window.addEventListener(e, wake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, wake);
      setResting(false);
    };
  }, [on]);
  return on && resting;
}

function StudioFull() {
  const full = useDesign((s) => s.design.full),
    position = useDesign((s) => s.design.lyrics.position);
  const bg = useDesign((s) => s.design.fullBg),
    disabled = useDesign((s) => s.design.perf.off);
  const customized = full.mode !== "classic" || position !== "auto" || !full.wave || !full.volume || !full.info || !full.cover || full.auto;
  useEffect(
    () => () => {
      useStudio.setState({ editing: false });
    },
    [],
  );
  const t = useT();
  const close = useUi((s) => s.closeFull);
  const tab = useUi((s) => s.fullTab);
  const setTab = useUi((s) => s.setFullTab);
  const appearance = useUi((s) => s.appearance);
  const setAppearance = useUi((s) => s.setAppearance);
  const track = useCurrentTrack();
  const sound = useStreamTrack(track);
  const from = useSourceLabel();

  // Esc leaves the full screen player, unless something on top of it takes the key: a menu, a sheet or a dialog
  // closes itself on the same press (its element is still in the page while this runs), and a text field keeps it
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  const canSend = useSocial((s) => !!s.status?.profile);
  const openSend = useSocial((s) => s.openSend);
  const words = useShownLyrics(track);
  const hasLyrics = words.isPending || hasWords(words.data);
  // looking for the words by hand (for this track only)
  const [searchFor, setSearchFor] = useState<number | null>(null);
  const searching = !!track && searchFor === track.id;
  const right = !!track && (tab === "queue" || (tab === "lyrics" && (hasLyrics || searching)));
  const label = (id: FullTab) => (id === "lyrics" ? t.lyrics : id === "queue" ? t.queue : t.visualizer);
  // the sound along the bottom (Spectrum settings) takes room from the stage
  const spec = useSettings((s) => s.prefs.spectrum);
  const bottomBand = !disabled && !(tab === "lyrics" && full.mode === "custom") && (spec.place === "bottom" || spec.place === "both");
  const [specOpen, setSpecOpen] = useState(false);
  // in a listening room: who's here (the queue tab shows the room)
  const listeners = useRoom((s) => s.room?.members ?? null);
  // nothing to read here (the visualizer, a track without words) and nobody touching: the buttons fade back
  const restingOn = useSettings((s) => s.prefs.restingPlayer);
  const resting = useResting(restingOn && !!track && !specOpen && (tab === "visualizer" || (tab === "lyrics" && !hasLyrics && !searching)));

  return (
    <motion.section
      aria-label={t.nowPlaying}
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.24, ease: "easeOut" }}
      className={`now-playing absolute inset-0 z-40 overflow-hidden${resting ? " resting" : ""}`}
    >
      <div className="absolute inset-0" style={{ background: bg.custom || full.mode === "cinema" ? "transparent" : "rgba(4,4,7,0.22)" }} />
      <header className="s-ftb">
        {track && from && (
          <div className="s-from s-glass">
            <span className="h-5 w-5 shrink-0 overflow-hidden rounded-[3px] bg-white/10">
              {track.artworkUrl && (
                <img src={artwork(track.artworkUrl, "large") ?? undefined} alt="" className="h-full w-full object-cover" draggable={false} />
              )}
            </span>
            {t.playingFrom} <b className="truncate">{from}</b>
          </div>
        )}
        <div className="ml-auto flex h-full items-center gap-1.5">
          {listeners && (
            <button type="button" className="s-btn s-glass" onClick={() => setTab("queue")} title={t.listenTogether}>
              <span className="flex -space-x-1.5">
                {listeners.slice(0, 4).map((m) => (
                  <Avatar key={m.code} name={m.name} code={m.code} size={18} />
                ))}
              </span>
              {t.roomListeners(listeners.length)}
            </button>
          )}
          {canSend && track && !isLocalTrack(track.id) && (
            <button type="button" className="s-btn s-glass" onClick={() => openSend(track)}>
              <Icon name="send" size={14} />
              {t.sendToFriends}
            </button>
          )}
          <button type="button" className="s-ib s-glass !h-[30px] !w-[30px]" onClick={close} aria-label={t.fullPlayerClose} title={t.fullPlayerClose}>
            <Icon name="collapse" size={14} />
          </button>
          <div className="ml-1 h-full">
            <WindowButtons />
          </div>
        </div>
      </header>
      {track && customized && tab === "lyrics" && !searching ? (
        <Scene track={track} words={<Words key={track.id} track={track} />} bottom={bottomBand ? spec.height + 72 : 66} />
      ) : track ? (
        <StudioBody track={track} sound={sound} right={right} scale={tab === "visualizer" ? 1.08 : 1} bottom={bottomBand ? spec.height + 72 : 56}>
          {tab === "queue" ? (
            <div className="s-fullq flex min-h-0 w-full max-w-[460px] flex-col overflow-y-auto">{listeners ? <RoomPanel /> : <QueueList />}</div>
          ) : searching ? (
            <div className="w-full max-w-[560px] overflow-y-auto pt-[12vh]" data-keys-own>
              <ManualSearch key={track.id} track={track} onDone={() => setSearchFor(null)} />
            </div>
          ) : (
            <div className="flex min-h-0 w-full max-w-[640px]">
              <Words key={track.id} track={track} />
            </div>
          )}
        </StudioBody>
      ) : (
        <p className="relative grid h-full place-items-center text-sm text-muted">{t.nothingPlaying}</p>
      )}
      {track && tab === "lyrics" && (
        <p className="np-ui lyrics-actions absolute bottom-5 left-6 flex items-center gap-1.5 text-[11px] text-[var(--s-dim)]">
          {!searching&&words.data?.synced?.length?<EffectSelect/>:<Icon name="lyrics" size={14} />}
          {searching ? (
            <button type="button" className="hover:text-text" onClick={() => setSearchFor(null)}>
              {t.cancel}
            </button>
          ) : hasWords(words.data) ? (
            <>
              <LyricsSource lyrics={words.data} syncing={words.syncing} />
              <SuggestLink track={track} lyrics={words.data} /> ·
              <button type="button" className="hover:text-text" onClick={() => setSearchFor(track.id)}>
                {words.data?.source === "own" ? t.lyricsEdit : t.lyricsWrong}
              </button>
            </>
          ) : words.isError ? (
            <>
              <button type="button" className="text-muted hover:text-text" onClick={() => setSearchFor(track.id)} title={t.lyricsOffline}>
                {t.lyricsSearch}
              </button>{" "}
              ·
              <button type="button" className="text-muted hover:text-text" onClick={() => void words.refetch()}>
                {t.tryAgain}
              </button>
            </>
          ) : (
            <>
              {words.isPending ? t.loadingMore : t.noLyricsShort} ·
              <button type="button" className="text-muted hover:text-text" onClick={() => setSearchFor(track.id)}>
                {t.lyricsSearch}
              </button>
            </>
          )}
        </p>
      )}
      {track && tab === "lyrics" && <ReviewBar track={track} />}
      {track && bottomBand && <BottomSpectrum look={spec} />}
      <SpectrumPopover open={specOpen} onClose={() => setSpecOpen(false)} />
      <div className="s-dock s-glass" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={tab === x.id ? "on" : ""} onClick={() => setTab(x.id)}>
            <Icon name={x.icon} size={14} />
            {label(x.id)}
          </button>
        ))}
        <button
          type="button"
          className={specOpen ? "on" : ""}
          onClick={() => {
            setAppearance(null);
            setSpecOpen((o) => !o);
          }}
          aria-expanded={specOpen}
          data-spectrum-toggle
        >
          <Icon name="sparkle" size={14} />
          {t.spectrum}
        </button>
        <button
          type="button"
          className={appearance === "full" ? "on" : ""}
          onClick={() => {
            setSpecOpen(false);
            setAppearance(appearance === "full" ? null : "full");
          }}
          aria-expanded={appearance === "full"}
          data-appearance-toggle
        >
          <Icon name="image" size={14} />
          {t.background}
        </button>
      </div>
    </motion.section>
  );
}

function Full() {
  const studioFull = useSettings((s) => s.prefs.look.design === "studio");
  return studioFull ? <StudioFull /> : <OgFull />;
}

function OgFull() {
  const t = useT();
  const close = useUi((s) => s.closeFull);
  const track = useCurrentTrack();
  const sound = useStreamTrack(track);
  const studio = useSettings((s) => s.prefs.look.design === "studio");
  const words = useShownLyrics(track);
  const split = !!track && (words.isPending || hasWords(words.data));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);

  return (
    <motion.section
      aria-label={t.nowPlaying}
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.24, ease: "easeOut" }}
      className="now-playing absolute inset-x-0 bottom-0 top-10 z-40 overflow-hidden"
    >
      {studio ? (
        <div className="absolute inset-0 bg-[rgba(4,4,7,0.28)]" />
      ) : (
        <div className="absolute inset-0 overflow-hidden bg-[#070915]">
          {track?.artworkUrl && (
            <img
              src={artwork(track.artworkUrl, "t300x300") ?? undefined}
              alt=""
              className="h-full w-full scale-125 object-cover opacity-45 blur-3xl"
              draggable={false}
            />
          )}
          <div className="absolute inset-0 bg-[rgba(6,8,18,0.55)]" />
        </div>
      )}
      <div className="absolute right-4 top-3 z-10">
        <IconButton icon="collapse" label={t.fullPlayerClose} onClick={close} />
      </div>
      {track ? (
        <div className={`relative grid h-full min-h-0 gap-10 px-12 pb-8 pt-10 ${split ? "grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : "grid-cols-1"}`}>
          <Stage track={track} sound={sound} />
          {split && (
            <div className="flex min-h-0 min-w-0">
              <Words key={track.id} track={track} />
            </div>
          )}
        </div>
      ) : (
        <p className="relative grid h-full place-items-center font-type text-sm text-muted">{t.nothingPlaying}</p>
      )}
      {split && words.data && (
        <p className="absolute bottom-3 left-5 font-type text-[0.65rem] text-muted/60">
          <LyricsSource lyrics={words.data} syncing={words.syncing} />
        </p>
      )}
    </motion.section>
  );
}

/** The player over the whole window (under the title bar): opens from the player bar's cover or its ⤢ button. */
export default function NowPlaying() {
  const open = useUi((s) => s.fullOpen);
  return <AnimatePresence>{open && <Full />}</AnimatePresence>;
}
