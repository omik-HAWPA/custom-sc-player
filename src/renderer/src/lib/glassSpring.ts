/** Exact damped spring step. Positions are in CSS pixels and time is in seconds.
 * The same trajectory is sampled at 60, 120 and 144 Hz, even after a dropped frame. */
export function spring(value = 0) {
  return { value, velocity: 0 };
}
export type Spring = ReturnType<typeof spring>;

export function advance(axis: Spring, goal: number, dt: number, decay = 22, frequency = 21) {
  const offset = axis.value - goal;
  const speed = axis.velocity;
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

/** The state belongs to the lens, not to the current target. Retargeting keeps velocity. */
export function dynamics(o: {travel:string;pace:number;duration:number;inertia:number;ease:number;elasticity:number;damping:number}, speed:number) {
  const [rate,ring,flex] = ({
    classic:[22,21,0.65], smooth:[23,0.01,0.12], fluid:[19,7,1],
    elastic:[17,23,1.35], spring:[16,16,0.6], morph:[24,4,1.4]
  } as Record<string,number[]>)[o.travel] ?? [22,1,0];
  const clock = 320/o.duration * o.pace/(62+o.ease*.76) * (1+speed*.22)/(0.73+o.inertia*.006);
  return {decay: rate!*(.69+.005*o.damping),frequency:Math.max(.01,ring!*o.elasticity/46),flex:flex!,clock};
}
