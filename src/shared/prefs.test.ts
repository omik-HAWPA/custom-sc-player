import assert from "node:assert/strict";
import { test } from "node:test";
import { withPrefDefaults, type Prefs } from "./ipc.ts";

const proxy = (p: Partial<Prefs["proxy"]>) => withPrefDefaults({ proxy: { mode: "system", url: "", username: "", ...p } }).proxy;

test("proxy: a new install starts on auto", () => {
  assert.equal(withPrefDefaults(undefined).proxy.mode, "auto");
});

test("proxy: the old default (system) moves to auto once", () => {
  assert.deepEqual(proxy({ mode: "system" }), { mode: "auto", url: "", username: "", v: 2 });
  // picked again after the move: stays
  assert.equal(proxy({ mode: "system", v: 2 }).mode, "system");
});

test("proxy: other choices stay as they were", () => {
  assert.equal(proxy({ mode: "custom", url: "socks5://127.0.0.1:1080" }).mode, "custom");
  assert.equal(proxy({ mode: "direct" }).mode, "direct");
  assert.equal(proxy({ mode: "builtin" }).mode, "builtin");
});

test("new installs start in Liquid Glass and keep an explicit Studio choice", () => {
  const fresh = withPrefDefaults(undefined);
  assert.equal(fresh.skin, "glass");
  assert.equal(withPrefDefaults({}).skin, "glass");
  assert.equal(withPrefDefaults({ skin: "studio" }).skin, "studio");
  const look = { ...fresh.look, bg: "file" as const, bgFileType: "image" as const, bgFile: "bg-123.jpg", panelBlur: 37 };
  const restored = withPrefDefaults({ look, skin: "glass" });
  assert.equal(restored.skin, "glass");
  assert.deepEqual(restored.look, look);
  assert.deepEqual(withPrefDefaults({ ...restored, skin: "studio" }).look, look);
  assert.equal(withPrefDefaults({ skin: "unknown" as Prefs["skin"] }).skin, "glass");
});

test("weather is optional and stays independent of the skin and wallpaper", () => {
  const fresh = withPrefDefaults(undefined);
  assert.equal(fresh.weather, "off");
  const look = { ...fresh.look, bg: "file" as const, bgFileType: "video" as const, bgFile: "bg-123.mp4" };
  for (const weather of ["snow", "rain", "off"] as const) {
    const restored = withPrefDefaults({ look, skin: "studio", weather, weatherDensity: 75 });
    assert.equal(restored.weather, weather);
    assert.equal(restored.weatherDensity, 75);
    assert.equal(restored.skin, "studio");
    assert.deepEqual(restored.look, look);
  }
});

test("unsupported effects and invalid densities fall back to safe defaults", () => {
  assert.equal(withPrefDefaults({ weather: "other" as Prefs["weather"] }).weather, "off");
  for (const weatherDensity of [0, NaN, 101]) assert.equal(withPrefDefaults({ weatherDensity }).weatherDensity, 50);
});
