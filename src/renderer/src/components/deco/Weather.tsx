import { rainfall } from "@/design/WetGlass";
import { useDesign, quality } from "@/design/store";
import { bound, type Values } from "@/design/model";
import { useEffect, useRef, useMemo } from "react";
import { getActivity, subscribeActivity } from "@/lib/activity";
import { useSettings } from "@/state/settings";

// Draw a soft flake or a tapered streak just once. Reuse it at different depths.
function makeSprite(rain: boolean, color: string, crystal=false) {
  const tile = document.createElement("canvas");
  tile.width = rain ? 16 : 32;
  tile.height = rain ? 64 : 32;
  const ctx = tile.getContext("2d")!;
  if (rain) {
    const tail = ctx.createLinearGradient(0, 0, 0, 64);
    tail.addColorStop(0, color.slice(0, 7) + "00");
    tail.addColorStop(0.85, color);
    tail.addColorStop(1, color.slice(0, 7) + "00");
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(16, 60);
    ctx.lineTo(0, 60);
    ctx.fill();
  } else if(crystal){
    ctx.translate(16,16);
    ctx.strokeStyle=color;
    ctx.lineWidth=1.55;
    ctx.lineCap="round";
    ctx.beginPath();
    for(let i=0;i<6;i++){
      ctx.moveTo(0,0);ctx.lineTo(0,-14);
      ctx.moveTo(-3.6,-11);ctx.lineTo(0,-7);ctx.lineTo(3.6,-11);
      ctx.moveTo(-2.2,-5.5);ctx.lineTo(0,-3);ctx.lineTo(2.2,-5.5);
      ctx.rotate(Math.PI/3);
    }
    ctx.stroke();
  } else {
    const glow = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    glow.addColorStop(0,color);
    glow.addColorStop(.24,color);
    glow.addColorStop(1,color.slice(0,7)+"00");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 32, 32);
  }
  return tile;
}

// Showers use a monotonic clock. The timer never acts on the audio queue.
function cycle(s: Omit<Values["weather"],"sync"|"dry">) {
  const gap = () => s.interval * 60000 * (s.randomStart ? 0.2 + Math.random() * 1.6 : 1);
  const duration = () => s.minutes * 60000 * (s.randomLength ? 0.4 + Math.random() * 1.2 : 1);
  let start = performance.now() + (s.randomStart ? gap() : 0),
    len = duration();
  return (now: number) => {
    const age = now - start,
      left = s.schedule === "infinite" ? Infinity : len - age;
    if (age < 0) return 0;
    if (left <= 0) {
      if (s.schedule === "timer") return -1;
      start = now + gap();
      len = duration();
      return 0;
    }
    const ramp = bound(Math.min(age / Math.max(1, s.in * 1000), left / Math.max(1, s.out * 1000)), 0, 1);
    return ramp * (1 + s.variation * 0.004 * (Math.sin(age * 0.00038) + Math.cos(age * 0.00114)));
  };
}

function particle(width: number, height: number, rain: boolean) {
  const depth = Math.random() ** 1.65;
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    depth,
    phase: Math.random() * 2 * Math.PI,
    speed: (rain ? 345 + 520 * depth : 25 + 58 * depth) * (0.85 + Math.random() * 0.3),
    size: rain ? 13 + depth * 22 : 3 + depth * 7,
    alpha: (rain ? 0.32 : 0.47) * (0.65 + Math.random() * 0.85),
    sway: 0.6 + Math.random() * 0.8,
  };
}

/** A transparent sheet above the player but below menus. No canvas is allocated with weather off. */
export default function Weather() {
  const perf = useDesign((s) => s.design.perf),
    weather = useDesign((s) => s.design.weather),
    rainLook = useDesign((s) => s.design.rain),
    snowLook = useDesign(s=>s.design.snow);
  const current = useSettings((s) => s.prefs.weather);
  const mode = perf.off ? "off" : current;
  const look = mode==="rain"?rainLook:snowLook;
  const {schedule,minutes,interval,randomStart,randomLength,in:rise,out,variation}=mode==="rain"?weather:snowLook;
  const timing=useMemo(()=>({schedule,minutes,interval,randomStart,randomLength,in:rise,out,variation}),
    [schedule,minutes,interval,randomStart,randomLength,rise,out,variation]);
  const lite = useSettings((s) => s.prefs.memorySaver || s.prefs.look.lite);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || mode === "off") return;
    const rain = mode === "rain";
    const storm = cycle(timing);
    let color = useDesign.getState().design[mode].color;
    let sprite = makeSprite(rain, color), crystal=makeSprite(false,color,true);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const particles: ReturnType<typeof particle>[] = [];
    let width = 0,
      height = 0,
      frame = 0,
      last = 0,
      time = 0;
    const resize = () => {
      const w = Math.max(1, innerWidth),
        h = Math.max(1, innerHeight);
      for (const p of particles) {
        p.x *= w / width;
        p.y *= h / height;
      }
      width = w;
      height = h;
      // Cap the buffer even on 4K monitors. Motion and density stay in CSS pixels.
      const scale = Math.min(devicePixelRatio * quality(perf), Math.sqrt((lite ? 800000 : 2100000) / (w * h)));
      canvas.width = Math.ceil(w * scale);
      canvas.height = Math.ceil(h * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const calm = reduced.matches;
      const fps = Math.min(Number(perf.fps) || 240, lite || calm || perf.save || getActivity() !== "active" ? 20 : 240);
      if (now - last < 1000 / fps - 1) return;
      const dt = Math.min(0.065, (now - last) / 1000) * (calm ? 0.35 : 1);
      last = now;
      time += dt;
      const density = useSettings.getState().prefs.weatherDensity / 50;
      const design = useDesign.getState().design;
      const r=design.rain, snow=design.snow, settings=rain?r:snow;
      const level = storm(now);
      if (level < 0) {
        useSettings.getState().setPref("weather", "off");
        return;
      }
      if (color !== settings.color) {
        color = settings.color;
        if(!rain)crystal=makeSprite(false,color,true);
        sprite = makeSprite(rain, color);
      }
      const intensity = level*settings.intensity/100;
      rainfall.level = rain ? intensity * density : 0;
      const count = Math.round(
        Math.min(1250, width * height * density * intensity * settings.count/1000000) * (lite || calm || perf.save ? 0.5 : 1),
      );
      while (particles.length < count) particles.push(particle(width, height, rain));
      const gustTime=time*snow.frequency/20;
      const wind=(snow.direction==="left"?-1:1)*(snow.wind+snow.gust*(.74*Math.sin(gustTime*.55)+.26*Math.cos(gustTime*1.3)));
      const lean=Math.tan(snow.angle*Math.PI/180);
      const lowSnow=Math.min(snow.min,snow.max),small=Math.min(snow.sizeMin,snow.sizeMax);
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < count; i++) {
        const p = particles[i]!;
        const sway = rain ? 0 : Math.sin(time * p.sway + p.phase);
        const z = (Math.floor(p.depth * settings.layers) + 0.5) / settings.layers;
        const depth = 1 + (z - 0.5) * settings.depth * 0.014;
        if(!rain)p.size=small+Math.abs(snow.sizeMax-snow.sizeMin)*bound(.5+(z-.5)*snow.depth/100,0,1);
        const low = Math.min(r.min, r.max);
        const speed = rain ? ((low + (Math.abs(r.max - r.min) * z * r.difference) / 100) * r.speed) / 100 : (lowSnow+Math.abs(snow.max-snow.min)*z*snow.difference/100)*snow.speed/100*(.85+.3*p.phase/(2*Math.PI));
        const vx = rain
          ? Math.tan((r.angle * Math.PI) / 180) * speed + r.wind * r.direction + Math.sin(time * r.frequency * 0.05) * r.gust
          : wind*(snow.volume?depth:1)+lean*speed+sway*(6+p.size)*snow.sway/100;
        p.y += speed * dt;
        p.x += vx * dt;
        if (p.y > height + p.size) {
          p.y = -p.size;
          p.x = Math.random() * width;
        }
        if (p.x < -p.size) p.x += width + 2 * p.size;
        if (p.x > width + p.size) p.x -= width + 2 * p.size;
        // Ease the effect near the transport and title bar so small controls stay legible.
        const edge = Math.min(1, Math.max(0, Math.min(p.y, height - p.y)) / 85);
        ctx.globalAlpha = p.alpha * (0.28 + 0.72 * edge) * (1 + 0.24 * sway);
        if (rain) {
          ctx.globalAlpha = bound(((ctx.globalAlpha * r.opacity) / 32) * (r.volume ? depth : 1), 0, 1);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(-Math.atan2(vx, speed));
          ctx.drawImage(sprite, 0, 0, r.width * depth, r.length * depth);
          ctx.restore();
        } else {
          ctx.globalAlpha=bound(ctx.globalAlpha*snow.opacity/47*(snow.volume?depth:1),0,1);
          const detailed=snow.shape==="crystal"||(snow.shape==="mixed"&&p.depth>.55&&i%3!==0);
          if(detailed){
            ctx.save();ctx.translate(p.x,p.y);
            ctx.rotate(p.phase+time*(i%2===0?1:-1)*snow.spin*.015*p.sway);
            ctx.drawImage(crystal,-p.size/2,-p.size/2,p.size,p.size);ctx.restore();
          }else ctx.drawImage(sprite,p.x-p.size/2,p.y-p.size/2,p.size,p.size);
        }
      }
    };

    const sync = () => {
      cancelAnimationFrame(frame);
      last = performance.now() - 60;
      if (getActivity() !== "hidden") frame = requestAnimationFrame(draw);
    };
    resize();
    sync();
    window.addEventListener("resize", resize);
    const unsubscribe = subscribeActivity(sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      unsubscribe();
      rainfall.level = 0;
    };
  }, [mode, lite, perf, timing]);

  return mode === "off" ? null : (
    <canvas
      ref={ref}
      style={{ zIndex:look.behind?1:11,filter:"brightness("+look.brightness+"%) blur("+look.blur+"px)" }}
      data-weather={mode}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[11] h-full w-full"
    />
  );
}
