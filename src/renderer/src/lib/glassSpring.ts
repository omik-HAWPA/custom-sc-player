/** Exact damped spring step. Positions are in CSS pixels and time is in seconds.
 * The same trajectory is sampled at 60, 120 and 144 Hz, even after a dropped frame. */
export function spring(value = 0) {
  return { value, velocity: 0 };
}
export type Spring = ReturnType<typeof spring>;

export function advance(axis: Spring, goal: number, dt: number) {
  const offset = axis.value - goal;
  const speed = axis.velocity;
  const decay = 22;
  const frequency = 21;
  const cos = Math.cos(frequency * dt);
  const sin = Math.sin(frequency * dt) / frequency;
  const falloff = Math.exp(-decay * dt);
  axis.value = goal + falloff * (offset * cos + (speed + decay * offset) * sin);
  axis.velocity = falloff * (speed * cos - (decay * speed + (decay ** 2 + frequency ** 2) * offset) * sin);
  if (Math.abs(axis.value - goal) < 0.05 && Math.abs(axis.velocity) < 1) {
    axis.value = goal;
    axis.velocity = 0;
    return false;
  }
  return true;
}

/** Stretch along the direction of travel, squeezing the other axis to keep the drop's area. */
export function stretch(vx: number, vy: number) {
  const ratio = 1 + 0.29 * Math.tanh((Math.abs(vx) - Math.abs(vy)) / 850);
  return { x: ratio, y: 1 / ratio };
}
