import {Dislike,Mix} from "@/components/player/Taste";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Track } from "@shared/types";
import { useT } from "@/i18n";
import { duration } from "@/lib/format";
import { player, useCurrentTrack, usePlayer, useStreamTrack } from "@/state/player";
import { useUi } from "@/state/ui";
import { useSettings } from "@/state/settings";
import { useNav } from "@/state/nav";
import Icon from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/Buttons";
import { LikeButton, AddToPlaylistButton } from "@/components/player/PlayerBar";
import { Halo, Elapsed, StudioPlay, FullVolume, Words, useResting } from "@/components/player/NowPlaying";
import { BottomSpectrum } from "@/components/player/Spectrum";
import Waveform from "@/components/player/Waveform";
import { change, useDesign, useStudio } from "./store";
import { bound, layout, parts, type Part, type Values, type Box } from "./model";

function Transport({ mini: m }: { mini?: Values["mini"] }) {
  const t = useT(),
    repeat = usePlayer((s) => s.repeat);
  return (
    <div className="deck-transport">
      {(!m || m.shuffle) && <Mix />}
      {(!m || m.previous) && <IconButton icon="prev" label={t.previous} onClick={player.prev} />}
      {(!m || m.play) && <StudioPlay />}
      {(!m || m.next) && <IconButton icon="next" label={t.next} onClick={player.next} />}
      {(!m || m.repeat) && (
        <IconButton
          icon={repeat === "one" ? "repeatOne" : "repeat"}
          label={repeat === "off" ? t.repeatOff : repeat === "one" ? t.repeatOne : t.repeatAll}
          on={repeat !== "off"}
          onClick={player.cycleRepeat}
        />
      )}
    </div>
  );
}
function Timeline({ track, mini: m }: { track: Track; mini?: Values["mini"] }) {
  const sound = useStreamTrack(track),
    total = usePlayer((s) => s.duration),
    white = useSettings((s) => s.prefs.spectrum.color === "white");
  return (
    <div className="w-full">
      {sound && (!m || m.wave) && <Waveform track={sound} height={m ? 24 : 29} white={white} />}
      {(!m || m.time) && (
        <div className="flex items-center justify-between text-xs tabular-nums text-muted">
          <Elapsed />
          {duration((total || 0) * 1000)}
        </div>
      )}
    </div>
  );
}
function Art({ track, max = 480 }: { track: Track; max?: number }) {
  const holder = useRef<HTMLDivElement>(null),
    [size, set] = useState(80);
  useLayoutEffect(() => {
    const r = new ResizeObserver(([entry]) => {
      if (entry) set(Math.max(1, Math.floor(Math.min(entry.contentRect.width, entry.contentRect.height))));
    });
    r.observe(holder.current!);
    return () => r.disconnect();
  }, []);
  return (
    <div className="relative grid h-full w-full place-items-center" ref={holder}>
      <div className="absolute">
        <Halo track={track} size={Math.min(max, size)} />
      </div>
    </div>
  );
}
function Artist({ track }: { track: Track }) {
  return (
    <button
      className="block w-full truncate text-muted hover:text-text"
      onClick={() => {
        useUi.getState().closeFull();
        useNav.getState().go({ name: "profile", userId: track.user.id });
      }}
    >
      {track.artist}
    </button>
  );
}
function Actions({ track, mini: m }: { track: Track; mini?: Values["mini"] }) {
  const white = useSettings((s) => s.prefs.spectrum.color === "white");
  return (
    <div className="flex items-center justify-center">
      {(!m || m.like) && <><LikeButton track={track} white={white} /><Dislike track={track}/></>}
      {(!m || m.add) && <AddToPlaylistButton track={track} />}
    </div>
  );
}

/** A second view of the existing transport. Dragging only changes normalized display coordinates. */
export function MiniPlayer() {
  const full = useUi((s) => s.fullOpen);
  const m = useDesign((s) => s.design.mini),
    point = useDesign((s) => s.design.point);
  const el = useRef<HTMLElement>(null),
    drag = useRef<{ x: number; y: number } | null>(null);
  const track = useCurrentTrack(),
    t = useT(),
    ui = useUi.getState(),
    compact = m.mode === "compact",
    floating = m.mode === "floating",
    overlay = floating || m.placement === "overlay";
  const set = (v: Partial<typeof m>) => change({ mini: { ...m, ...v } });
  const x = floating && point ? point.x : m.side === "left" ? 0 : 100;
  const y = floating && point ? point.y : m.vertical === "middle" ? 50 : m.vertical === "top" ? 0 : 100;
  const offset = (v: number) => "calc(" + v + "% + " + m.margin * (1 - v / 50) + "px)";
  const show = () => {
    ui.setFullTab("lyrics");
    ui.openFull();
  };
  if (full) return null;
  const style = {
    width: compact ? Math.min(m.width, 236) : m.width,
    height: m.collapse ? 90 : compact ? Math.min(450, m.height) : m.height,
    "--edge": m.margin + "px",
    "--cover-radius": m.radius + "px",
    "--button": (compact ? Math.min(m.button, 36) : m.button) + "px",
    opacity: m.opacity / 100,
    ...(overlay
      ? { position: "absolute", left: offset(x), top: offset(y), transform: "translate(" + -x + "%," + -y + "%)" }
      : { order: m.side === "left" ? -1 : 1, alignSelf: y === 50 ? "center" : y ? "flex-end" : "flex-start", margin: m.margin }),
  } as CSSProperties & Record<"--edge" | "--cover-radius" | "--button", string>;
  return (
    <aside
      ref={el}
      aria-label={t.atelier.mini}
      style={style}
      data-collapsed={m.collapse}
      data-edge={x < 50 ? "left" : "right"}
      className={"studio-mini " + (m.glass ? "mini-glass s-glass " : "") + (overlay ? "overlay " : "") + (m.auto && !m.pin ? "autohide" : "")}
    >
      <div className="mini-toolbar">
        <button onClick={() => set({ pin: !m.pin })} aria-pressed={m.pin} title={m.pin ? t.unpin : t.pin}>
          <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" fill={m.pin ? "currentColor" : "none"} strokeWidth="1.7">
            <path d="M7 3h10l-2 3v5l4 4H5l4-4V6zM12 15v7" />
          </svg>
        </button>
        {floating && !m.pin ? (
          <button
            className="mini-grip"
            title={t.atelier.drag}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const r = el.current!.getBoundingClientRect();
              drag.current = { x: e.clientX - r.left, y: e.clientY - r.top };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onPointerMove={(e) => {
              const node = el.current,
                parent = node?.parentElement,
                start = drag.current;
              if (!node || !parent || !start) return;
              const r = parent.getBoundingClientRect();
              const ratio = (px: number, space: number) => bound(((px - m.margin) * 100) / Math.max(1, space - 2 * m.margin), 0, 100);
              change({
                point: {
                  x: ratio(e.clientX - r.left - start.x, r.width - node.offsetWidth),
                  y: ratio(e.clientY - r.top - start.y, r.height - node.offsetHeight),
                },
              });
            }}
          >
            <i />
          </button>
        ) : (
          <span className="flex-1" />
        )}
        <button title={t.queue} onClick={ui.toggleSideQueue}>
          <Icon name="queue" size={14} />
        </button>
        <button title={t.fullPlayer} onClick={show}>
          <Icon name="expand" size={14} />
        </button>
        <button title={t.atelier["mini.collapse"]} aria-pressed={m.collapse} onClick={() => set({ collapse: !m.collapse })}>
          {m.collapse ? "＋" : "−"}
        </button>
      </div>
      {!track ? (
        <div className="grid flex-1 place-content-center text-muted">{t.nothingPlaying}</div>
      ) : m.collapse ? (
        <div className="mini-summary flex min-w-0 items-center gap-2">
          <button className="min-w-0 flex-1 truncate" onClick={show}>
            {track.title}
          </button>
          <StudioPlay />
        </div>
      ) : (
        <div className="mini-inside" style={{ gap: m.gap }}>
          {m.showCover && (
            <button className="mini-cover" onClick={show} title={t.fullPlayer} style={{ height: m.cover, maxHeight: "47%" }}>
              <Art track={track} max={m.cover} />
            </button>
          )}
          <div className="flex w-full items-center gap-1">
            <div className="min-w-0 flex-1 text-left" style={{ fontSize: m.font }}>
              {m.title && (
                <strong className="block truncate" title={track.title}>
                  {track.title}
                </strong>
              )}
              {m.artist && (
                <div style={{ fontSize: m.font * 0.8 }}>
                  <Artist track={track} />
                </div>
              )}
            </div>
            {(m.like || m.add) && <Actions track={track} mini={m} />}
          </div>
          {(m.wave || m.time) && <Timeline track={track} mini={m} />}
          {m.transport && <Transport mini={m} />}
          {m.volume && (
            <div className="deck-volume w-full">
              <FullVolume width="100%" />
            </div>
          )}
          {m.lyrics && (
            <div className="mini-words">
              <Words track={track} />
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

function useParts(track: Track, words: ReactNode) {
  const spec = useSettings((s) => s.prefs.spectrum),
    off = useDesign((s) => s.design.perf.off);
  return {
    cover: <Art track={track} />,
    title: (
      <strong className="block truncate" title={track.title}>
        {track.title}
      </strong>
    ),
    artist: <Artist track={track} />,
    likes: <Actions track={track} />,
    words,
    controls: <Transport />,
    wave: <Timeline track={track} />,
    volume: <FullVolume width="100%" />,
    viz: !off && <BottomSpectrum look={{ ...spec, style: "dots", mirror: true }} />,
    spectrum: !off && <BottomSpectrum look={spec} />,
  };
}
type Content = ReturnType<typeof useParts>;
function Editor({ content }: { content: Content }) {
  const boxes = useDesign((s) => s.design.boxes),
    edit = useStudio((s) => s.editing),
    snap = useDesign((s) => s.design.full.snap);
  const [selected, select] = useState<Part>("cover"),
    [guides, setGuides] = useState({ x: -1, y: -1 });
  const t = useT(),
    a = t.atelier,
    names = a.parts.split(","),
    b = boxes[selected];
  const ref = useRef<HTMLDivElement>(null),
    drag = useRef<{ id: Part; x: number; y: number; b: Box; size: boolean } | null>(null);
  const patch = (id: Part, v: Partial<Box>) => change({ boxes: { ...boxes, [id]: { ...boxes[id], ...v } } });
  return (
    <div className={"custom-stage" + (edit ? " editing" : "")} ref={ref}>
      {parts.map((id, i) => {
        const r = boxes[id];
        if (!r.show) return null;
        return (
          <div
            key={id}
            className={"deck-part part-" + id + (id === selected ? " chosen" : "")}
            style={{
              left: r.x + "%",
              top: r.y + "%",
              width: r.w + "%",
              height: r.h + "%",
              opacity: edit ? Math.max(0.35, r.alpha / 100) : r.alpha / 100,
            }}
          >
            {content[id]}
            {edit && (
              <div
                className="part-handle"
                onPointerDown={(e) => {
                  select(id);
                  if (r.locked) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { id, x: e.clientX, y: e.clientY, b: r, size: (e.target as HTMLElement).tagName === "I" };
                }}
                onLostPointerCapture={() => {
                  drag.current = null;
                  setGuides({ x: -1, y: -1 });
                }}
                onPointerMove={(e) => {
                  const p = drag.current;
                  if (!p || id !== p.id) return;
                  const root = ref.current!,
                    dx = ((e.clientX - p.x) / root.clientWidth) * 100,
                    dy = ((e.clientY - p.y) / root.clientHeight) * 100;
                  const next = { x: -1, y: -1 };
                  const align = (v: number, w: number, key: "x" | "y") => {
                    if (snap)
                      for (const guide of [0, 50, 100])
                        for (const offset of [0, w / 2, w])
                          if (Math.abs(v + offset - guide) < 0.8) {
                            next[key] = guide;
                            return guide - offset;
                          }
                    return v;
                  };
                  const { x, y, w, h } = p.b;
                  patch(
                    id,
                    p.size
                      ? { w: bound(align(x + w + dx, 0, "x") - x, 5, 100 - x), h: bound(align(y + h + dy, 0, "y") - y, 5, 100 - y) }
                      : { x: bound(align(x + dx, w, "x"), 0, 100 - w), y: bound(align(y + dy, h, "y"), 0, 100 - h) },
                  );
                  setGuides(next);
                }}
              >
                <span>{names[i]}</span>
                {!r.locked && <i />}
              </div>
            )}
          </div>
        );
      })}
      {guides.x >= 0 && <div className="stage-guide" style={{ left: guides.x + "%", height: "100%", width: 1 }} />}
      {guides.y >= 0 && <div className="stage-guide" style={{ top: guides.y + "%", width: "100%", height: 1 }} />}
      <div className="layout-tools s-glass">
        {edit && (
          <>
            <select aria-label={a.placement} value={selected} onChange={(e) => select(e.target.value as Part)}>
              {parts.map((id, i) => (
                <option key={id} value={id}>
                  {names[i]}
                </option>
              ))}
            </select>
            <label>
              <input type="checkbox" checked={b.show} onChange={() => patch(selected, { show: !b.show })} /> {a.show}
            </label>
            <label>
              <input type="checkbox" checked={b.locked} onChange={() => patch(selected, { locked: !b.locked })} /> {a.lock}
            </label>
            <input
              aria-label={a["mini.opacity"]}
              type="range"
              min={0}
              max={100}
              value={b.alpha}
              onChange={(e) => patch(selected, { alpha: +e.target.value })}
            />
            {b.alpha}%<button onClick={() => change({ boxes: layout() })}>{t.reset}</button>
          </>
        )}
        <button className="s-btn" onClick={() => useStudio.setState({ editing: !edit })}>
          {edit ? a.finish : a.edit}
        </button>
      </div>
    </div>
  );
}

/** Keep the classic queue and manual lyrics search outside layout editing. */
export function Scene({ track, words, bottom }: { track: Track; words: ReactNode; bottom: number }) {
  const f = useDesign((s) => s.design.full),
    l = useDesign((s) => s.design.lyrics);
  const c = useParts(track, words),
    mode = f.mode,
    small = ["minimal", "cinema", "focus"].includes(mode);
  const resting = useResting(f.auto || mode === "cinema" || mode === "focus");
  const place =
    l.position !== "auto"
      ? l.position
      : mode === "reverse"
        ? "left"
        : mode === "cinema"
          ? "bottom"
          : mode === "minimal"
            ? "under"
            : mode === "focus"
              ? "center"
              : "right";
  const reverse = place === "left",
    stack = ["top", "bottom", "above", "under"].includes(place),
    center = mode === "center" && l.position === "auto";
  const part = (k: Part, enabled = true) => enabled && <div className={"deck-part part-" + k}>{c[k]}</div>;
  const style = { "--ratio": f.ratio + "%", "--distance": f.gap + "px", "--lx": l.x + "%", "--ly": l.y + "%", bottom } as CSSProperties;
  const byCover = place === "under" || place === "above";
  return (
    <div
      className={
        "deck-scene scene-" +
        mode +
        " place-" +
        place +
        (resting ? " sleeping" : "") +
        (reverse ? " reversed" : "") +
        (stack ? " stacked" : "") +
        (center ? " centered" : "")
      }
      style={style}
    >
      {mode === "custom" ? (
        <Editor content={c} />
      ) : (
        <>
          <div className="deck-stack">
            {place === "above" && part("words")}
            {part("cover", f.cover)}
            {place === "under" && part("words")}
            {part("title", f.info)}
            {!small && part("likes")}
            {mode !== "center" && part("artist", f.info)}
            {part("wave", !small && f.wave)}
            {part("controls")}
            {mode === "center" && part("artist", f.info)}
            {part("volume", !small && f.volume)}
          </div>
          {!byCover && part("words")}
        </>
      )}
    </div>
  );
}
