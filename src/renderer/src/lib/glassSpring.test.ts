import test from "node:test";
import assert from "node:assert/strict";
import { advance, spring, stretch } from "./glassSpring.ts";

test("inertia, slight overshoot and precise rest without a permanent frame loop", () => {
  const pos = spring();
  assert.ok(advance(pos, 40, 0.016));
  assert.ok(pos.value > 0 && pos.value < 12 && pos.velocity > 0);
  advance(pos, 40, 0.134);
  assert.ok(pos.value > 40 && pos.value < 42);
  assert.equal(advance(pos, 40, 0.55), false);
  assert.deepEqual(pos, spring(40));
});

test("distance travelled is independent of frame rate", () => {
  const simulate = (fps: number) => {
    const x = spring(10);
    for (let i = 0; i < fps / 12; i++) advance(x, 100, 1 / fps);
    return x.value;
  };
  assert.ok(Math.abs(simulate(60) - simulate(144)) < 1e-8);
});

test("reversing course preserves velocity, then recovers after a long frame", () => {
  const x = spring();
  advance(x, 52, 0.03);
  const old = x.value;
  advance(x, 0, 0.004);
  assert.ok(x.value > old);
  assert.equal(advance(x, 0, 2), false);
  assert.deepEqual(x, spring());
});

test("deformation follows movement, conserves area and stops at rest", () => {
  const horizontal = stretch(-1000, 0);
  const vertical = stretch(0, 1000);
  assert.ok(horizontal.x > 1 && horizontal.y < 1);
  assert.ok(vertical.y > 1 && vertical.x < 1);
  assert.ok(Math.abs(vertical.x * vertical.y - 1) < 1e-9);
  assert.deepEqual(stretch(0, 0), { x: 1, y: 1 });
});
