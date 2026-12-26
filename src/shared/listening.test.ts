import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "./types";
import { completed, ListenCounter, monthDate, monthNumber, periods, periodStart, ranking } from "./listening.ts";

test("a skip, a pause and forward/backward seeks never grant listening time", () => {
  const counter = new ListenCounter();
  assert.equal(counter.sample(0, 180, 0), false);
  assert.equal(counter.sample(12, 180, 12000), false);
  assert.equal(counter.sample(112, 180, 12100), false);
  counter.interrupt();
  assert.equal(counter.sample(138, 180, 60000), false);
  assert.equal(counter.sample(2, 180, 60500), false);
  assert.equal(counter.sample(19, 180, 77500), false);
  assert.equal(counter.sample(20, 180, 78500), true);
  assert.equal(counter.sample(60, 180, 118500), false);
});

test("short tracks qualify at half, paused playback resumes and each repeat gets a new count", () => {
  const counter = new ListenCounter();
  for (let play = 0; play < 2; play++) {
    counter.reset();
    counter.sample(0, 18, 0);
    assert.equal(counter.sample(4, 18, 4000), false);
    counter.interrupt();
    counter.sample(4, 18, 70000);
    assert.equal(counter.sample(9, 18, 75000), true);
    assert.equal(counter.sample(17, 18, 83000), false);
  }
  counter.reset();
  counter.sample(22, 0, 0);
  assert.equal(counter.sample(51, 0, 29000), false);
  assert.equal(counter.sample(52, 0, 30000), true);
});

test("calendar reports close in local time, including leap day and all four New Year reports", () => {
  const jan = monthNumber(new Date(2024, 0, 1));
  assert.equal(monthNumber(new Date(2024, 1, 29, 23, 59)), jan + 1);
  assert.equal(monthDate(jan + 12).getFullYear(), 2025);
  assert.equal(periodStart(jan + 10, 3), jan + 9);
  assert.equal(periodStart(jan + 11, 6), jan + 6);
  assert.deepEqual(completed([jan + 11], jan + 11, 0), []);
  assert.deepEqual(completed([jan + 11], jan + 12, 0), [1, 3, 6, 12].map(span => ({ span, start: jan + 12 - span })));
  assert.deepEqual(completed([jan + 11], jan + 12, jan + 12), []);
});

test("archives skip empty periods and catch up once after the app was closed", () => {
  const jan = 2026 * 12;
  assert.deepEqual(periods([jan, jan + 1, jan + 7], jan + 9, 3), [jan + 9, jan + 6, jan]);
  assert.deepEqual(completed([jan + 1], jan + 7, jan + 2), [{ span: 3, start: jan }, { span: 6, start: jan }]);
  assert.deepEqual(completed([], jan + 12, 0), []);
});

test("top ten aggregates each ID across months, counts ties consistently and preserves local tracks", () => {
  const track = (id: number, title = "same") => ({ id, title } as Track);
  const local = 9_000_000_000_000_032;
  const rows = Array.from({ length: 12 }, (_, i) => ({ track: track(i + 1), plays: 4 }));
  const r = ranking([...rows, { track: track(local), plays: 3 }, { track: track(local, "latest"), plays: 3 }]);
  assert.equal(r.total, 54);
  assert.equal(r.unique, 13);
  assert.deepEqual(r.top.map(x => x.track.id), [local, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(r.top[0]?.track.title, "latest");
  assert.equal(rows[0]?.plays, 4);
});
