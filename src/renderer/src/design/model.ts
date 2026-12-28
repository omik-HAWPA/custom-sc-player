import { schema } from "./schema.ts";

export type Field = { value: string | boolean | number; min?: number; max?: number; step?: number; options?: string[]; color?: boolean };
export type Group = keyof typeof schema;
export type Values = { [G in Group]: { [K in keyof (typeof schema)[G]]: (typeof schema)[G][K] extends { value: infer T } ? T : never } };
export type Pane = Pick<Values, "glass" | "light">;
export const surfaces = [
  ".s-side",
  ".s-player,.catalog-player",
  ".mini-glass",
  ".s-tb",
  ".s-search",
  "[role=row],.s-qi,.catalog-track",
  ".home-pick,.s-pin,.s-card,.s-playlist-card",
  ".settings-card,.atelier",
  ".s-pop,[role=menu]",
  ".float-card,dialog,[role=dialog]",
  ".s-dock,.s-from,.s-fullq,.lyrics-glass",
  ".s-btn,.s-ib,.s-opt,.s-seg button,[role=switch]",
];
export const parts = ["cover", "title", "artist", "words", "controls", "wave", "volume", "likes", "viz", "spectrum"] as const;
export type Part = (typeof parts)[number];
export type Box = { x: number; y: number; w: number; h: number; alpha: number; locked: boolean; show: boolean };
export type Layout = Record<Part, Box>;
export type MotionSettings = Pick<Values["lyrics"], "speed" | "duration" | "ease" | "strength">;
export type Design = Values & {
  motions: Record<string, MotionSettings>;
  areas: Record<number, Pane>;
  fullBg: Values["bg"];
  boxes: Layout;
  point: { x: number; y: number } | null;
};
export const bound = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max));
const num = (x: unknown, d: number, min = 0, max = 100) => (typeof x === "number" && Number.isFinite(x) ? bound(x, min, max) : d);
const record = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Only properties and enum values from the local schema can reach styles and timers. */
export function cleanGroup<G extends Group>(id: G, input?: unknown): Values[G] {
  const raw = record(input);
  return Object.fromEntries(
    Object.entries<Field>(schema[id]).map(([k, f]) => {
      const v = raw[k],
        d = f.value;
      const valid = typeof v === "string" && (f.color ? /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) : f.options?.includes(v));
      return [k, typeof d === "number" ? num(v, d, f.min, f.max) : typeof d === "boolean" ? (typeof v === "boolean" ? v : d) : valid ? v : d];
    }),
  ) as Values[G];
}

const initial = [
  [10, 4, 30, 42],
  [7, 48, 36, 7],
  [7, 55, 36, 6],
  [51, 5, 45, 87],
  [8, 74, 34, 11],
  [7, 62, 36, 11],
  [10, 86, 30, 7],
  [40, 10, 8, 10],
  [44, 23, 6, 40],
  [5, 94, 90, 6],
];
/** Store rectangles as percentages of the safe area between the title bar and dock. */
export function layout(input?: unknown): Layout {
  return Object.fromEntries(
    parts.map((id, i) => {
      const b = record(record(input)[id]),
        a = initial[i]!;
      const w = num(b.w, a[2]!, 5),
        h = num(b.h, a[3]!, 5);
      return [
        id,
        {
          x: num(b.x, a[0]!, 0, 100 - w),
          y: num(b.y, a[1]!, 0, 100 - h),
          w,
          h,
          alpha: num(b.alpha, 100),
          locked: b.locked === true,
          show: typeof b.show === "boolean" ? b.show : i < 8,
        },
      ];
    }),
  ) as Layout;
}
/** Read old versions defensively, supplying new defaults without altering unrelated preferences. */
export function normalize(input?: unknown): Design {
  const raw = record(input),
    point = record(raw.point);
  const design = Object.fromEntries((Object.keys(schema) as Group[]).map((k) => [k, cleanGroup(k, raw[k])])) as Values;
  const areas: Design["areas"] = {};
  surfaces.forEach((_, i) => {
    const value = record(record(raw.areas)[i + 1]);
    if (value.glass) areas[i + 1] = { glass: cleanGroup("glass", value.glass), light: cleanGroup("light", value.light) };
  });
  const motions: Record<string, MotionSettings> = {};
  for (const id of schema.lyrics.animation.options) {
    const value = record(raw.motions)[id];
    if (value) {
      const { speed, duration, ease, strength } = cleanGroup("lyrics", value);
      motions[id] = { speed, duration, ease, strength };
    }
  }
  return {
    ...design,
    motions,
    areas,
    point: typeof point.x === "number" ? { x: num(point.x, 100), y: num(point.y, 50) } : null,
    boxes: layout(raw.boxes),
    fullBg: cleanGroup("bg", raw.fullBg),
  };
}
export const original = normalize();

/** Switching effects remembers each effect's tuning without changing text layout or colours. */
export function lyricEffect(d: Design, next: string): Pick<Design,"lyrics"|"motions"> {
  const {animation, speed, duration, ease, strength}=d.lyrics;
  const motions={...d.motions,[animation]:{speed,duration,ease,strength}};
  const lyrics=cleanGroup("lyrics",{...d.lyrics,animation:next});
  const defaults=original.lyrics;
  const profile=motions[lyrics.animation]??defaults;
  return {lyrics:{...lyrics,speed:profile.speed,duration:profile.duration,ease:profile.ease,strength:profile.strength},motions};
}
export const panes: Partial<Values["glass"]>[] = [
  {},
  { blur: 3, opacity: 12, dim: 6, tintPower: 5 },
  { tint: "#1c2358", dim: 52, opacity: 42, blur: 20 },
  { blur: 38, opacity: 38, tintPower: 18, refract: 2 },
  { blur: 7, refract: 19, zoom: 26, depth: 50, thick: 3, rgb: true },
  { blur: 1, refract: 12, opacity: 7, tintPower: 4, alpha: 42, dim: 7, rgb: true },
  { blur: 4, dim: 18, opacity: 9, tintPower: 0, depth: 0, stroke: 0, thick: 0, shadow: 0, refract: 0 },
];
/** A glass recipe is independent of the player's audio and wallpaper. */
export function panePreset(i: number): Pane {
  return {
    glass: { ...original.glass, enabled: i !== 0, ...panes[i] },
    light: { ...original.light, ...(i === 6 ? { glint: false, rim: 0, inner: 0, outer: 0 } : i === 4 ? { outer: 18, inner: 32, power: 90 } : {}) },
  };
}
/** Snow recipes leave rain, water and the workshop background untouched. */
export function snowfall(i:number):Values["snow"]{
 const options:Partial<Values["snow"]>[]=[
   {count:72,sizeMax:8,speed:70,wind:4,gust:5},
   {count:105,shape:"mixed",sizeMin:5,sizeMax:28,speed:65,gust:11,opacity:65},
   {count:100,shape:"crystal",sizeMin:8,sizeMax:27,opacity:82,spin:56,speed:75},
   {count:178,shape:"mixed",color:"#b0dcff",sizeMax:19,brightness:142,speed:68,variation:32},
   {count:350,shape:"mixed",sizeMax:18,speed:134,wind:27,gust:44,opacity:67,variation:18},
   {count:530,shape:"mixed",sizeMax:16,speed:184,angle:-35,direction:"left",wind:90,gust:106,frequency:35,sway:146,variation:48},
 ];
 return {...original.snow,...options[i]};
}
/** Wet glass can also be used with no rain. */
export function shower(i: number) {
  const [count, speed, length, width, amount, wind, gust] = [
    [65, 52, 9, 0.6, 50, 5, 10],
    [115, 70, 19, 1, 112, 12, 22],
    [190, 82, 27, 1.3, 172, 46, 74],
    [175, 88, 31, 1.2, 178, 15, 45],
    [310, 112, 35, 1.5, 235, 70, 60],
    [475, 135, 52, 1.6, 340, 65, 122],
    [530, 148, 60, 1.8, 380, 145, 185],
    [150, 100, 30, 1, 200, 0, 0],
  ][i]! as [number, number, number, number, number, number, number];
  return {
    rain: { ...original.rain, count, speed, length, width, wind, gust, color: i === 3 ? "#8cadff" : i === 2 ? "#fbe1c6" : "#c6e4ff" },
    weather: { ...original.weather, sync: i !== 7, variation: i === 6 ? 70 : 14 },
    drops: { ...original.drops, count: amount, enabled: true, rate: Math.ceil(amount / 6) },
    physics: { ...original.physics, speed },
  };
}
/** Build a fresh recipe instead of carrying over hidden per-surface adjustments. */
export function recipe(i: number): Design {
  const base = normalize();
  const cinema = i === 6;
  const bg = { ...base.bg, custom: i === 2 || i === 3, dim: i === 2 ? 52 : 32, warmth: i === 2 ? -28 : 32, blur: i === 3 ? 3 : 0, vignette: 30 };
  return {
    ...base,
    ...panePreset([0, 4, 2, 3, 5, 6, 6][i]!),
    ...(i === 2 ? shower(3) : i === 3 ? shower(1) : {}),
    bg: i === 0 ? base.bg : bg,
    fullBg: cinema ? { ...base.bg, custom: true, dim: 7, vignette: 22, words: 28 } : base.fullBg,
    full: { ...base.full, mode: cinema ? "cinema" : i === 5 ? "minimal" : "classic", cover: !cinema, info: !cinema },
    lyrics: { ...base.lyrics, style: cinema ? "subtitles" : i === 5 ? "single" : "classic" },
  };
}
