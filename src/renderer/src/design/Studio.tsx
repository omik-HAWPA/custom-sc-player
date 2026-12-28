import { useEffect, useRef, useState } from "react";
import {PREFS_DEFAULTS} from "@shared/ipc";
import {SpectrumSettings} from "@/components/player/Spectrum";
import { useT } from "@/i18n";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { useCurrentTrack } from "@/state/player";
import { ask, askText } from "@/state/dialog";
import { Toggle } from "@/components/settings/Controls";
import { schema } from "./schema";
import { LyricPresets } from "@/components/player/LyricMotion";
import { bound, cleanGroup, lyricEffect, layout, panePreset, recipe, shower, snowfall, type Field, type Group, type Pane } from "./model";
import { apply, change, readPreset, remember, snapshot, useDesign, useStudio, type Saved } from "./store";

function FieldControl({ label, f, v, set }: { label: string; f: Field; v: Field["value"]; set: (value: Field["value"]) => void }) {
  const t = useT(),
    [temp, draft] = useState<string | null>(null);
  const number = (s: string) => {
    const a = Number(s.replace(",", "."));
    if (s && Number.isFinite(a)) set(bound(a, f.min!, f.max!));
  };
  return (
    <div className="studio-field-row">
      <span>{label}</span>
      {typeof v === "boolean" ? (
        <Toggle label={label} on={v} onChange={set} />
      ) : typeof v === "number" ? (
        <>
          <input
            className="studio-range"
            type="range"
            min={f.min}
            max={f.max}
            step={f.step}
            value={v}
            aria-label={label}
            onChange={(e) => number(e.target.value)}
          />
          <input
            className="studio-value"
            inputMode="decimal"
            aria-label={label + " · 123"}
            value={temp ?? v}
            onChange={(e) => {
              draft(e.target.value);
              number(e.target.value);
            }}
            onBlur={() => draft(null)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </>
      ) : f.options ? (
        <select aria-label={label} value={v} onChange={(e) => set(e.target.value)}>
          {f.options.map((o, i) => (
            <option key={o} value={o}>
              {(labelOptions(t.atelier, f) ?? [])[i] ?? o}
            </option>
          ))}
        </select>
      ) : (
        <>
          <input type="color" aria-label={label} value={v.slice(0, 7)} onChange={(e) => set(e.target.value + v.slice(7))} />
          <input
            className="studio-hex"
            aria-label={label + " HEX"}
            value={temp ?? v}
            maxLength={9}
            onChange={(e) => {
              draft(e.target.value);
              if (/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(e.target.value)) set(e.target.value);
            }}
            onBlur={() => draft(null)}
          />
          <input
            className="studio-range"
            type="range"
            min={0}
            max={255}
            aria-label={label + " α"}
            value={parseInt(v.slice(7) || "ff", 16)}
            onChange={(e) => set(v.slice(0, 7) + Number(e.target.value).toString(16).padStart(2, "0"))}
          />
        </>
      )}
      <button className="studio-reset" title={t.reset + " · " + label} disabled={v === f.value} onClick={() => set(f.value)}>
        ↺
      </button>
    </div>
  );
}
function labelOptions(labels: Record<string, string>, f: Field) {
  for (const [g, fields] of Object.entries(schema))
    for (const [k, v] of Object.entries(fields)) if (v === f) return labels[g + "." + k + "*"]?.split(",");
}
function Chips({ names, choose }: { names: string; choose: (i: number) => void }) {
  return (
    <div className="studio-chips">
      {names.split(",").map((n, i) => (
        <button type="button" className="s-btn" key={i} onClick={() => choose(i)}>
          {n}
        </button>
      ))}
    </div>
  );
}

function Presets() {
  const t = useT(),
    a = t.atelier,
    legacy=useDesign(s=>s.legacy),
    presets = useDesign((s) => s.presets);
  const input = useRef<HTMLInputElement>(null);
  const toast = useUi((s) => s.showToast);
  const replace = (list: Saved[]) => useDesign.setState({ presets: list });
  const write = (p: Saved, i = -1) => {
    replace(i === -1 ? [...presets, p] : presets.map((x, j) => (j === i ? p : x)));
    toast(a.saved);
  };
  const name = async (label: string, base = "") => (await askText(label, t.save, base || a.presets, 56))?.trim();
  const download = (p: Saved) => {
    const anchor = document.createElement("a");
    const url = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: "application/json" }));
    anchor.href = url;
    anchor.download = p.name.replace(/[^\p{L}\p{N} _-]/gu, "_") + ".json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <>
      {legacy&&<div className="studio-chips"><button className="s-btn" onClick={()=>apply(legacy)}>Original Legacy</button><button className="s-btn" onClick={()=>download(legacy)}>{a.export} JSON</button></div>}
      <Chips
        names={a.looks}
        choose={(i) => {
          remember();
          const p = useDesign.getState().baseline!;
          apply({
            ...p,
            design: recipe(i),
            visual: i ? { ...p.visual, skin: "glass", weather: i === 2 || i === 3 ? "rain" : "off", weatherDensity: 50 } : p.visual,
          });
        }}
      />
      <div className="studio-chips">
        <button
          className="s-btn"
          onClick={async () => {
            const n = await name(a.create);
            if (n) write(snapshot(n));
          }}
        >
          ＋ {a.create}
        </button>
        <button className="s-btn" onClick={() => download(snapshot(a.custom))}>
          {a.export} JSON
        </button>
        <button className="s-btn" onClick={() => input.current?.click()}>
          {a.import} JSON
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 300000) throw Error();
              const p = readPreset(JSON.parse(await file.text()));
              write(p);
              apply(p);
            } catch {
              toast(a.bad);
            }
          }}
        />
      </div>
      {presets.map((p, i) => (
        <div className="studio-chips studio-saved" key={i}>
          <button className="s-btn truncate" title={p.name} onClick={() => apply(p)}>
            {p.name}
          </button>
          <button
            onClick={async () => {
              if (await ask(p.name + " · " + a.update + "?", a.update)) write(snapshot(p.name), i);
            }}
          >
            {a.update}
          </button>
          <button
            onClick={async () => {
              const n = await name(a.rename, p.name);
              if (n) write({ ...p, name: n }, i);
            }}
          >
            {a.rename}
          </button>
          <button onClick={() => write({ ...p, name: p.name.slice(0, 50) + " (2)" })}>{a.copy}</button>
          <button onClick={() => download(p)}>{a.export}</button>
          <button
            onClick={async () => {
              if (await ask(t.delete + " " + p.name + "?", t.delete, true)) replace(presets.filter((_, j) => j !== i));
            }}
          >
            {t.delete}
          </button>
        </div>
      ))}
    </>
  );
}

const groups = Object.keys(schema) as Group[];
const hints = {
  timeline: "hintTimeline",
  mini: "hintMini",
  glass: "hintGlass",
  light: "hintGlass",
  weather: "hintRain",
  rain: "hintRain",
  snow:"hintSnow",
  drops: "hintDrops",
  physics: "physicsHint",
  full: "hintFull",
  lyrics: "hintLyrics",
  bg: "hintBg",
  perf: "hintPerf",
} as const;

/** A single open category keeps hundreds of live controls out of the page until needed. */
export default function Studio() {
  const t = useT(),
    a = t.atelier,
    labels: Record<string, string> = a;
  const [open, expand] = useState<string>(""),
    [query, filter] = useState(""),
    [area, target] = useState(0),
    [fullBg, background] = useState(false);
  const d = useDesign((s) => s.design);
  const skin = useSettings((s) => s.prefs.skin),
    weather = useSettings((s) => s.prefs.weather),
    pref = useSettings((s) => s.setPref);
  const track = useCurrentTrack();
  const lastMini = useRef("sidebar");
  useEffect(() => {
    const back = () => useStudio.setState({ preview: false });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") back();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      back();
    };
  }, []);
  useEffect(()=>{useStudio.setState({area,fullBg,scene:open||"glass"})},[area,fullBg,open]);
  const q = query.trim().toLowerCase();
  const pane = d.areas[area] ?? d;
  const glass = (patch: Partial<Pane>) => {
    if (area) change({ areas: { ...d.areas, [area]: { glass: pane.glass, light: pane.light, ...patch } } });
    else change(patch);
    if (skin !== "glass") pref("skin", "glass");
  };
  const editor = (g: Group) => {
    const optic = g === "glass" || g === "light",
      bg = g === "bg" && fullBg;
    const values: Record<string, Field["value"]> = optic ? pane[g] : bg ? d.fullBg : d[g];
    const fields = Object.entries<Field>(schema[g]).filter(
      ([k]) => !q || labels[g]!.toLowerCase().includes(q) || labels[g + "." + k]!.toLowerCase().includes(q),
    );
    if (!fields.length) return null;
    const set = (k?: string, v?: Field["value"]) => {
      const value = cleanGroup(g, k ? { ...values, [k]: v } : undefined);
      if (g === "lyrics" && (!k || k === "animation")) {
        change(k ? lyricEffect(d,String(v)) : {lyrics:cleanGroup("lyrics"),motions:{}});
      } else if (optic)
        glass({ glass: { ...pane.glass, enabled: true }, [g]: g === "glass" && k && k !== "enabled" ? { ...value, enabled: true } : value });
      else if (g === "bg") change({ [bg ? "fullBg" : "bg"]: { ...value, ...(k && k !== "custom" ? { custom: true } : {}) } });
      else change({ [g]: value, ...(g === "mini" && (!k || k === "vertical" || k === "side") ? { point: null } : {}) });
    };
    return (
      <section key={g} className="studio-group" onFocusCapture={()=>{if(q)useStudio.setState({scene:g})}}>
        <button
          className="studio-head"
          aria-expanded={!!q || open === g}
          onClick={() => {
            filter("");
            expand(open === g ? "" : g);
          }}
        >
          {labels[g]}
          <span>{q || open === g ? "−" : "＋"}</span>
        </button>
        {(q || open === g) && (
          <div className="studio-params" key={g + (optic ? area : bg ? "full" : "")}>
            <p>{labels[hints[g]]}</p>
            {g==="lyrics"&&<LyricPresets/>}
            {optic && (
              <>
                <div className="studio-chips">
                  <Toggle
                    label={t.skinGlass}
                    on={skin === "glass"}
                    onChange={(on) => {
                      remember();
                      pref("skin", on ? "glass" : "studio");
                    }}
                  />
                  {t.skinGlass}
                  <select aria-label={a.areas.split(",")[0]} value={area} onChange={(e) => target(Number(e.target.value))}>
                    {a.areas.split(",").map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                        {d.areas[i] ? " •" : ""}
                      </option>
                    ))}
                  </select>
                  {!!area && (
                    <>
                      <Toggle
                        label={a.personal}
                        on={!!d.areas[area]}
                        onChange={(on) => {
                          if (on) glass({});
                          else {
                            const areas = { ...d.areas };
                            delete areas[area];
                            change({ areas });
                          }
                        }}
                      />
                      {a.personal}
                    </>
                  )}
                </div>
                {g === "glass" && <Chips names={a.glassPresets} choose={(i) => {
                  const recipe=panePreset(i);
                  glass({glass:{...recipe.glass,material:pane.glass.material},light:{...pane.light,glint:recipe.light.glint,outer:recipe.light.outer,inner:recipe.light.inner,rim:recipe.light.rim,power:recipe.light.power}});
                }} />}
              </>
            )}
            {g === "bg" && (
              <div className="studio-chips">
                {[a.main, a.fullBg].map((n, i) => (
                  <button className="s-btn" aria-pressed={fullBg === !!i} key={i} onClick={() => background(!!i)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            {(g==="snow"||g==="weather")&&<>
              <div className="studio-chips">
                <Toggle label={t.snow} on={weather==="snow"} onChange={on=>{remember();pref("weather",on?"snow":"off")}}/>
                {t.snow}
              </div>
              {g==="snow"&&<Chips names={a.snowPresets} choose={i=>{change({snow:snowfall(i)});pref("weather","snow")}}/>}
            </>}
            {(g === "rain" || g === "weather") && (
              <>
                <div className="studio-chips">
                  <Toggle
                    label={t.rain}
                    on={weather === "rain"}
                    onChange={(on) => {
                      remember();
                      pref("weather", on ? "rain" : "off");
                    }}
                  />
                  {t.rain}
                  <Toggle label={a.drops} on={d.drops.enabled} onChange={(enabled) => change({ drops: { ...d.drops, enabled } })} />
                  {a.drops}
                </div>
                <Chips
                  names={a.rainPresets}
                  choose={(i) => {
                    change(shower(i));
                    pref("weather", i === 7 ? "off" : "rain");
                  }}
                />
              </>
            )}
            {g === "full" && (
              <div className="studio-chips layout-shortcuts">
                <strong>{a.layoutTitle}</strong>
                <button
                  className="s-btn"
                  disabled={!track}
                  onClick={() => {
                    const ui = useUi.getState();
                    ui.setFullTab("lyrics");
                    ui.openFull();
                  }}
                >
                  {a.hide}
                </button>
                <button
                  className="s-btn"
                  disabled={!track}
                  onClick={() => {
                    change({ full: { ...d.full, mode: "custom" } });
                    useStudio.setState({ editing: true });
                    useUi.getState().setFullTab("lyrics");
                    useUi.getState().openFull();
                  }}
                >
                  {a.placement}
                </button>
                <button
                  onClick={async () => {
                    if (await ask(a.resetPos + "?", t.reset)) change({ boxes: layout() });
                  }}
                >
                  {a.resetPos}
                </button>
              </div>
            )}
            {g === "mini" && (
              <div className="studio-chips">
                <Toggle
                  label={a.showMini}
                  on={d.mini.mode !== "classic"}
                  onChange={(on) => {
                    if (!on) lastMini.current = d.mini.mode;
                    change({ mini: { ...d.mini, mode: on ? lastMini.current : "classic" } });
                  }}
                />
                {a.showMini}
              </div>
            )}
            {g === "mini" && d.point && (
              <button className="s-btn" onClick={() => change({ point: null })}>
                {a.resetPos}
              </button>
            )}
            {fields.map(([k, f]) => (
              <FieldControl key={k} f={f} label={labels[g + "." + k]!} v={values[k]!} set={(v) => set(k, v)} />
            ))}
            <button className="s-btn mt-2" onClick={() => set()}>
              ↺ {a.resetSection}
            </button>
          </div>
        )}
      </section>
    );
  };
  const items = groups.map(editor);
  return (
    <div className="atelier settings-card mb-6 max-w-3xl" data-keys-own>
      <div className="studio-top">
        <strong>{a.studio}</strong>
        <input type="search" value={query} placeholder={a.search} aria-label={a.search} onChange={(e) => filter(e.target.value)} />

      </div>
      {!q && (
        <section className="studio-group">
          <button className="studio-head" aria-expanded={open === "presets"} onClick={() => expand(open === "presets" ? "" : "presets")}>
            {a.presets}
            <span>{open === "presets" ? "−" : "＋"}</span>
          </button>
          {open === "presets" && (
            <div className="studio-params">
              <Presets />
            </div>
          )}
        </section>
      )}
      {items}
      {(!q||t.spectrum.toLowerCase().includes(q))&&<section className="studio-group">
      <button className="studio-head" aria-expanded={open==="spectrum"} onClick={()=>expand(open==="spectrum"?"":"spectrum")}>{t.spectrum}<span>{open==="spectrum"?"−":"＋"}</span></button>
      {open==="spectrum"&&<div className="studio-params"><SpectrumSettings/><button className="s-btn mt-2" onClick={()=>pref("spectrum",PREFS_DEFAULTS.spectrum)}>↺ {a.resetSection}</button></div>}</section>}
      {q && !items.some(Boolean) && <p className="p-3">{t.noResults}</p>}
    </div>
  );
}
