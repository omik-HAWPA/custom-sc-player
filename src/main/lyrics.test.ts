import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { LyricsCache, within } from "./lyrics-cache.ts";

// Run the actual provider pipeline without a browser process, the network or a real profile.
const dir = mkdtempSync(join(tmpdir(), "sc-lyrics-"));
const mock = {
  app: { getVersion: () => "test", getPath: () => dir },
  net: { fetch: async (_url: string, _init: RequestInit): Promise<Response> => new Response(null, { status: 404 }) },
};
Object.assign(globalThis, { lyricsMock: mock });
const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "electron") return { shortCircuit: true, url: "data:text/javascript,export const {app,net}=globalThis.lyricsMock" };
    if (specifier.startsWith("./") && !specifier.endsWith(".ts")) return next(specifier + ".ts", ctx);
    return next(specifier, ctx);
  },
});
const api = await import("./lyrics.ts");
hooks.deregister();
writeFileSync(join(dir, "lyrics-picks.json"), JSON.stringify({ byTrack: { "99": 7 } }));
after(() => {
  api.flushLyrics();
  rmSync(dir, { recursive: true, force: true });
});

const q = (trackId: number) => ({ trackId, artist: "Example", title: "Test", durationMs: 120000 });
const raw = { id: 7, artistName: "Example", trackName: "Test", duration: 120, syncedLyrics: "[00:02.03] Check", plainLyrics: "Check" };
const hit = { id: 7, source: "lrclib" as const, title: "Test", artist: "Example" };
const missing = () => new Response(null, { status: 404 });
const ttml = '<tt><body><p begin="00:02" end="00:04">Check</p></body></tt>';

test("manual searches retain provider identity even for overlapping numeric ids", async () => {
  mock.net.fetch = async (url) => url.includes("unison.") ? Response.json({ data: [{ id: 7, song: "Test", artist: "Example", duration: 120 }] }) : Response.json([raw]);
  const hits = await api.searchLyrics("Example Test");
  assert.deepEqual(hits.map((h) => [h.source, h.id]), [["unison", 7], ["lrclib", 7]]);
  mock.net.fetch = async (url) => url.endsWith("/lyrics/7") ? Response.json({ data: { lyrics: ttml } }) : missing();
  assert.equal((await api.pickLyrics(1, hits[0]!, false))?.source, "unison");
  api.forgetLyrics(1);
  assert.equal((await api.lyricsFor(q(1)))?.source, "unison");
});

test("automatic search handles Better Lyrics and cancellation of lower priority requests", async () => {
  let calls = 0;
  let cancelled = 0;
  mock.net.fetch = async (url, init) => {
    if (url.includes("api.betterlyrics")) {
      calls++;
      return Response.json({ ttml });
    }
    return new Promise((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => { cancelled++; reject(new Error("cancelled")); }, { once: true });
    });
  };
  const pair = await Promise.all([api.lyricsFor(q(2)), api.lyricsFor(q(2))]);
  assert.equal(pair[0]?.source, "betterlyrics");
  assert.equal(pair[0], pair[1]);
  assert.equal(calls, 1);
  assert.ok(cancelled > 0);
});

test("source failure falls back to Unison, then LRCLIB with parsed times", async () => {
  mock.net.fetch = async (url) => {
    if (url.includes("unison.") && url.includes("search")) return Response.json({ data: [{ id: 4, song: "Test", artist: "Example", duration: 120 }] });
    if (url.endsWith("/lyrics/4")) return Response.json({ data: { lyrics: ttml } });
    return missing();
  };
  assert.equal((await api.lyricsFor(q(3)))?.source, "unison");
  mock.net.fetch = async (url) => url.includes("lrclib.net/api/get") ? Response.json(raw) : missing();
  const result = await api.lyricsFor(q(4));
  assert.equal(result?.source, "lrclib");
  assert.equal(result?.synced?.[0]?.t, 2.03);
});

test("saved raw LRC survives offline edits and a missing manual match", async () => {
  const local = "[ar:Example]\n\n[00:02.150] Test\n[00:05] Second";
  api.setOwnLyrics(q(5), local);
  let count = 0;
  mock.net.fetch = async () => { count++; return missing(); };
  assert.equal((await api.lyricsFor(q(5)))?.original, local);
  assert.equal(await api.pickLyrics(5, hit, false), null);
  assert.equal(count, 0);
  assert.equal(await api.pickLyrics(5, hit, true), null);
  assert.equal(api.ownText(5), local);
});

test("an edit wins over a late manual pick and an automatic lookup", async () => {
  let ready!: () => void;
  const gate = new Promise<void>((resolve) => { ready = resolve; });
  mock.net.fetch = async () => { await gate; return Response.json(raw); };
  const pick = api.pickLyrics(6, hit, true);
  const automatic = api.lyricsFor(q(6));
  await Promise.resolve();
  api.setOwnLyrics(q(6), "Local");
  ready();
  assert.equal(await pick, null);
  assert.equal((await automatic)?.plain, "Local");
  assert.equal(api.ownText(6), "Local");
});

test("older numeric picks need only one request", async () => {
  const urls: string[] = [];
  mock.net.fetch = async (url) => { urls.push(url); return Response.json(raw); };
  assert.equal((await api.lyricsFor(q(99)))?.source, "lrclib");
  assert.deepEqual(urls, ["https://lrclib.net/api/get/7"]);
});

test("cache evicts the oldest result and retries failed requests", async () => {
  const cache = new LyricsCache();
  for (let i = 0; i <= 128; i++) cache.set(i, null);
  await assert.rejects(cache.load(0, async () => { throw new Error("offline"); }), /offline/);
  assert.equal(await cache.load(0, async () => null), null);
  assert.equal(await cache.load(128, async () => { throw new Error("unexpected lookup"); }), null);
});

test("a stalled community provider can be abandoned", async () => {
  const controller = new AbortController();
  const result = within(new Promise<never>(() => {}), controller.signal);
  controller.abort();
  assert.equal(await result, null);
});
