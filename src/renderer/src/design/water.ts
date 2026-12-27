import { bound, type Values } from "./model.ts";

export type Bead = {
  x: number;
  y: number;
  r: number;
  v: number;
  age: number;
  seed: number;
  rest: boolean;
  wait: number;
  ttl: number;
  stretch: number;
};
type Trace = { x: number; y: number; endX: number; endY: number; w: number; life: number; left: number };
const rand = Math.random;
/** A collision conserves cross-sectional area and blends the two velocities by mass. */
export function combine(a: Bead, b: Bead) {
  const area = a.r * a.r + b.r * b.r,
    k = (b.r * b.r) / area;
  a.x += (b.x - a.x) * k;
  a.y += (b.y - a.y) * k;
  a.v += (b.v - a.v) * k;
  a.r = Math.sqrt(area);
  a.stretch = 0.45;
  a.wait = 0;
  a.age = Math.min(a.age, b.age);
  a.rest = a.rest && b.rest;
  b.r = 0;
}
/** Use spatial buckets so distant beads are never tested against one another. */
export class Water {
  beads: Bead[] = [];
  traces: Trace[] = [];
  credit = 0;
  step(dt: number, w: number, h: number, d: Values["drops"], p: Values["physics"], amount: number) {
    const target = Math.min(d.limit, Math.round(((d.count * d.density) / 100) * amount));
    const lo = Math.min(d.min, d.max),
      hi = Math.max(d.min, d.max);
    let still = 0,
      moving = 0;
    const pool = this.beads;
    const lower = Math.min(p.min, p.max),
      upper = Math.max(p.min, p.max);
    const newBead = (x: number, y: number, r: number, rest: boolean): Bead => ({
      x,
      y,
      r,
      v: 0,
      age: 0,
      seed: rand() * 8,
      rest,
      wait: rand() * p.delay * 2,
      ttl: p.life * (0.65 + 0.7 * rand()),
      stretch: 0,
    });
    const cell = Math.ceil(hi * 4),
      cols = Math.ceil(w / cell) + 4,
      grid = new Map<number, Bead[]>();
    const trails = this.traces;
    const dx = Math.tan((p.angle * Math.PI) / 180);
    let write = 0;
    for (const t of trails) {
      t.left -= dt;
      if (t.left > 0 && p.trails) trails[write++] = t;
    }
    trails.length = write;
    const end = pool.length;
    for (let i = 0; i < end; i++) {
      const b = pool[i]!;
      b.age += dt;
      b.r -= dt * p.evap * 0.0008;
      if (b.r < 0.35 || b.age > b.ttl || b.y > h + b.r || b.x < -b.r || b.x > w + b.r) {
        b.r = 0;
        continue;
      }
      const r = b.r;
      b.stretch *= Math.exp(-dt * 5);
      if (!b.rest && b.age >= b.wait) {
        const gravity = p.gravity / 75,
          friction = p.viscosity / 100;
        const force = gravity * p.accel * (r / hi) ** 2;
        b.v = bound((b.v + force * dt) / (1 + dt * friction * 1.6), lower * gravity, upper);
        const vy = ((dt * p.speed) / 100) * b.v,
          vx = vy * (dx + (Math.sin(b.y * 0.048 + b.seed) * p.drift) / 160);
        const x = b.x,
          y = b.y;
        b.x += vx;
        b.y += vy;
        if (p.trails && vy > 0.04 && p.length > 0 && trails.length < 2200) {
          const life = Math.min(p.fade, (p.length * dt) / vy);
          trails.push({ x, y, endX: b.x, endY: b.y, w: (r * p.width) / 100, life, left: life });
          if (rand() < vy * p.residue * 0.0008 && pool.length < target) pool.push(newBead(x + rand() * 2 - 1, y, Math.max(0.7, r * 0.18), true));
        }
      }
      const key = Math.floor(b.x / cell) + cols * Math.floor(b.y / cell);
      if (p.merge > 0) {
        for (let cy = -1; cy <= 1; cy++)
          for (let cx = -1; cx <= 1; cx++) {
            const list = grid.get(key + cx + cy * cols);
            if (!list) continue;
            for (const a of list) {
              if (!a.r || (a.x - b.x) ** 2 + (a.y - b.y) ** 2 > (a.r + b.r) ** 2 * 0.9) continue;
              if ((a.seed * 33 + b.seed * 71) % 100 >= p.merge) continue;
              combine(b, a);
              if (b.r > hi * 0.62 && d.moving) b.rest = false;
            }
          }
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(b);
      }
    }
    write = 0;
    for (const b of pool) {
      if (!b.r) continue;
      if (write >= target || (b.rest ? still >= d.still : moving >= d.moving)) {
        b.ttl = Math.min(b.ttl, b.age + 0.8);
      }
      if (write >= d.limit) break;
      if (b.rest) still++;
      else moving++;
      pool[write++] = b;
    }
    pool.length = write;
    this.credit = Math.min(32, this.credit + dt * d.rate * Math.max(0.2, amount));
    while (this.credit >= 1 && pool.length < target && (still < d.still || moving < d.moving)) {
      this.credit--;
      const small = rand() * 100 < d.small;
      const rest = moving >= d.moving || (still < d.still && small);
      const r = lo + (hi - lo) * (small ? 0.43 * rand() ** 2 : 0.43 + 0.57 * rand());
      pool.push(newBead(rand() * w, rand() * h, r, rest));
      if (rest) still++;
      else moving++;
    }
    if (pool.length >= target) this.credit = 0;
  }
}
