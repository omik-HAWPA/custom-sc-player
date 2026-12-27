import test from "node:test";
import assert from "node:assert/strict";
import { normalize, original, recipe, panePreset, shower, snowfall, parts, layout, type Field } from "./model.ts";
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
