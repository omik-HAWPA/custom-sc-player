import test from "node:test";
import assert from "node:assert/strict";
import { easeInOut, letters, travelTime, effects } from "./lyricMotion.ts";
import { lyricEffect, normalize, original, recipe, panePreset, shower, snowfall, parts, layout, type Field } from "./model.ts";
import { combine, Water, type Bead } from "./water.ts";
import { schema } from "./schema.ts";

test("an empty profile and all original switches preserve the normal player", () => {
  assert.deepEqual(normalize(), original);
  assert.equal(original.mini.mode, "classic");
  assert.equal(original.full.mode, "classic");
  assert.equal(original.lyrics.style, "classic");
  assert.ok(!original.drops.enabled && !original.glass.enabled && !original.bg.custom);
});
test("visual recipes and every field survive JSON including option boundaries", () => {
  for (let i = 0; i < 7; i++) assert.deepEqual(normalize(JSON.parse(JSON.stringify(recipe(i)))), recipe(i));
  for (let i = 0; i < 8; i++) {
    const d = { ...original, ...shower(i), areas: { 12: panePreset(i % 7) } };
    assert.deepEqual(normalize(JSON.parse(JSON.stringify(d))), d);
  }
  for (const [group, fields] of Object.entries(schema))
    for (const [k, f] of Object.entries<Field>(fields)) {
      const cases = f.options ?? (f.color ? ["#eeff11", "#003344a1"] : typeof f.value === "number" ? [f.min, f.max] : [true, false]);
      for (const value of cases) {
        const d = normalize(JSON.parse(JSON.stringify({ [group]: { [k]: value } })));
        assert.equal(Reflect.get(Reflect.get(d, group), k), value, group + "." + k);
      }
    }
});
test("reject malformed fields, arbitrary CSS, locations and extra preferences", () => {
  const d = normalize({
    glass: { blur: 1e6, tint: "url(https://example.invalid)" },
    mini: { mode: "evil" },
    bg: { path: "file:///C:/test" },
    token: "secret",
    areas: { 123: { glass: {} } },
    boxes: { title: { x: 99, w: 80, y: -1, h: 40 } },
  });
  assert.equal(d.glass.blur, 65);
  assert.equal(d.glass.tint, original.glass.tint);
  assert.equal(d.mini.mode, "classic");
  assert.ok(!("path" in d.bg) && !("token" in d));
  assert.deepEqual(d.areas, {});
  assert.equal(d.boxes.title.x, 20);
  assert.equal(d.boxes.title.y, 0);
  for (const i of parts) {
    const b = layout()[i];
    assert.ok(b.x + b.w <= 100 && b.y + b.h <= 100);
  }
});
test("a collision combines mass and momentum", () => {
  const bead = (r: number, v: number): Bead => ({ x: 0, y: 0, r, v, age: 1, seed: 1, rest: false, wait: 2, ttl: 3, stretch: 0 });
  const a = bead(3, 25),
    b = bead(4, 0);
  combine(a, b);
  assert.equal(a.r, 5);
  assert.equal(a.v, 9);
  assert.equal(b.r, 0);
});
test("bounded water simulation converges to a dry surface", () => {
  const w = new Water(),
    d = { ...original.drops, limit: 40, rate: 200 },
    p = original.physics;
  for (let i = 0; i < 200; i++) {
    w.step(0.04, 900, 600, d, p, 1);
    assert.ok(w.beads.length <= 40);
  }
  assert.ok(w.beads.length);
  for (let i = 0; i < 300; i++) w.step(0.04, 900, 600, d, p, 0);
  assert.equal(w.beads.length, 0);
  assert.equal(w.traces.length, 0);
});

test("older themes gain snow defaults and winter presets round trip independently of rain",()=>{
  assert.deepEqual(normalize({rain:shower(2).rain}).snow,original.snow);
  for(let i=0;i<6;i++){
    const snapshot={...original,...shower(2),snow:snowfall(i)};
    assert.deepEqual(normalize(JSON.parse(JSON.stringify(snapshot))),snapshot);
  }
  assert.equal(normalize({snow:{shape:"unknown",count:1e9}}).snow.count,800);
});

test("old layouts keep their waveform and all seek modes survive preset round trips",()=>{
  assert.equal(normalize({}).timeline.style,"wave");
  for(const style of ["cat","slider","wave"]){
    const timeline={...original.timeline,style,animate:false};
    assert.deepEqual(normalize(JSON.parse(JSON.stringify({timeline}))).timeline,timeline);
  }
  assert.equal(normalize({timeline:{style:"invalid"}}).timeline.style,"wave");
});

test("lyric motion presets retain layout, per-effect tuning and the classic option",()=>{
  const edited=normalize({lyrics:{size:39,wrap:false,align:"right",speed:125}});
  assert.equal(edited.lyrics.animation,"smooth");
  for(const name of effects){
    const changed={...edited,...lyricEffect(edited,name)};
    assert.equal(changed.lyrics.size,39);
    assert.equal(changed.lyrics.wrap,false);
    assert.equal(changed.lyrics.align,"right");
    assert.equal(normalize(JSON.parse(JSON.stringify(changed))).lyrics.animation,name);
    assert.equal(lyricEffect(changed,"smooth").lyrics.speed,125);
  }
});
test("letter timing preserves graphemes, spaces, background vocals and exact word onsets",()=>{
  const o=original.lyrics;
  const line={t:4,text:"я\u0301 👩‍🚀",words:[{text:"я\u0301 ",t:4,end:4.7},{text:"👩‍🚀",t:5,end:5.2,bg:true}]};
  const glyphs=letters(line,6,o);
  assert.deepEqual(glyphs.map(g=>g.text),["я\u0301"," ","👩‍🚀"]);
  assert.equal(glyphs[2]?.at,5);
  assert.equal(glyphs[2]?.bg,true);
  assert.ok(glyphs[2]!.span<=.201);
  const approx=letters({text:"Пример",t:1},2,o);
  assert.ok(approx[0]!.at<approx[5]!.at);
  assert.ok(approx[5]!.at+approx[5]!.span<=2);
});
test("fast and overlapping lines have bounded travel, easing never overshoots",()=>{
  assert.equal(travelTime(original.lyrics,-.1),0);
  assert.ok(travelTime(original.lyrics,.33)<330);
  assert.equal(travelTime({...original.lyrics,animation:"off"},3),0);
  let last=0;
  for(let i=0;i<=100;i++){
    const current=easeInOut(i/100,90);
    assert.ok(current>=last&&current<=1);
    last=current;
  }
  assert.equal(last,1);
});
