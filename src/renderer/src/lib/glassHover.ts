import { advance, spring, stretch } from "./glassSpring";

const rows = "[role=row], .s-qi, .s-pin, .home-pick";
const controls = [
  "button", "a[href]", "summary", "select", "input:not([type=hidden])", "textarea",
  "[role=button]", "[role=tab]", "[role=option]", "[role=menuitem]", "[role=radio]",
  "[role=switch]", "[role=checkbox]", "[role=slider]", ".settings-line", ".settings-card > div",
].join(", ");
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** One visual layer for the window. It never captures the pointer or triggers selection. */
export function initGlassHover() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.documentElement;
  const lens = document.createElement("span");
  lens.className = "glass-drop";
  lens.ariaHidden = "true";
  const x = spring(), y = spring(), width = spring(), height = spring();
  let active: Element | null = null;
  let next: Element | null = null;
  let pointerX = 0, pointerY = 0;
  let gx = 0, gy = 0, gw = 0, gh = 0;
  let previous = 0, frame = 0, timeout = 0;
  let dirty = false;

  function hide() {
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    frame = timeout = previous = 0;
    active = next = null;
    lens.classList.remove("visible");
  }

  // Read geometry at most once per frame, and only after pointer input.
  function aim(el: Element) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return hide();
    const host = el.closest<HTMLElement>(":popover-open, dialog[open]") ?? document.body;
    const local = host !== document.body;
    const origin = local ? host.getBoundingClientRect() : null;
    const dx = clamp(pointerX - rect.x, 0, rect.width);
    const dy = clamp(pointerY - rect.y, 0, rect.height);
    const volume = el.matches("input[type=range]");
    const wide = !volume && (rect.width > 130 || rect.height > 64);
    const drift = reduced.matches ? 0 : 1;
    const icon = el.matches(".s-player button") && rect.width <= 38;
    gw = volume ? 23 : icon ? Math.max(rect.width, rect.height) : rect.width;
    gh = volume ? 23 : rect.height;
    gx = rect.x + (volume ? dx : rect.width / 2 + drift * (dx / rect.width - 0.5) * (wide ? 3 : 7));
    gy = rect.y + rect.height / 2 + drift * (dy / rect.height - 0.5) * 5;
    if (origin) {
      gx -= origin.x + host.clientLeft - host.scrollLeft;
      gy -= origin.y + host.clientTop - host.scrollTop;
    }
    const jump = !active || lens.parentElement !== host || Math.hypot(gx - x.value, gy - y.value) > 250 ||
      Math.max(gw, width.value) > 3 * Math.min(gw, width.value);
    if (jump || reduced.matches) {
      const start = jump && !reduced.matches ? 0.8 : 1;
      Object.assign(x, spring(gx));
      Object.assign(y, spring(gy));
      Object.assign(width, spring(gw * start));
      Object.assign(height, spring(gh * start));
    }
    if (lens.parentElement !== host) host.append(lens);
    lens.style.position = local ? "absolute" : "fixed";
    lens.style.setProperty("--shine", (volume ? 34 : clamp(dx / rect.width, 0.06, 0.94) * 100) + "%");
    lens.style.setProperty("--gleam", (dy / rect.height * 100) + "%");
    lens.classList.toggle("wide", wide);
    lens.classList.toggle("panel-size", wide && rect.height > 70);
    lens.classList.toggle("disabled", el.matches(":disabled"));
    lens.classList.add("visible");
    active = el;
  }

  function draw(now: number) {
    frame = 0;
    if (!next?.isConnected || root.dataset.skin !== "glass") return hide();
    if (dirty) {
      dirty = false;
      aim(next);
    }
    if (!active) return;
    const dt = previous ? Math.max(0, now - previous) / 1000 : 1 / 120;
    const movingX = advance(x, gx, dt), movingY = advance(y, gy, dt);
    const resizingW = advance(width, gw, dt), resizingH = advance(height, gh, dt);
    const scale = stretch(x.velocity, y.velocity);
    const w = width.value, h = height.value;
    lens.style.width = w + "px";
    lens.style.height = h + "px";
    // On a full-width track row, keep the elastic edge within 8 px of the list.
    const scaleX = clamp(scale.x, 1 - 16 / w, 1 + 16 / w);
    lens.style.transform = `translate3d(${x.value - w / 2}px, ${y.value - h / 2}px, 0) scale(${scaleX}, ${scale.y})`;
    if (movingX || movingY || resizingW || resizingH) {
      previous = now;
      frame = requestAnimationFrame(draw);
    } else previous = 0;
  }

  const follow = (event: PointerEvent) => {
    if (root.dataset.skin !== "glass" || !event.isPrimary || !(event.target instanceof Element)) return;
    // The title bar is one stationary glass surface. Only move its reflection, so the
    // input, shortcut hint and source selector cannot compete for the spring. The
    // native source menu has its own surface and keeps normal button tracking.
    const bar = event.target.closest<HTMLElement>("[data-titlebar-search]");
    if (bar && !event.target.closest("[popover]")) {
      if (next) hide();
      if (!event.buttons && !reduced.matches && !root.classList.contains("lite")) {
        const rect = bar.getBoundingClientRect();
        const fraction = clamp((event.clientX - rect.left) / rect.width, 0, 1);
        bar.style.setProperty("--search-light", Math.round(fraction * 100) + "%");
      }
      return;
    }
    const target = event.target.closest(rows) ?? event.target.closest(controls);
    if (!target) {
      // Bridge narrow gaps between buttons while crossing the bar.
      if (next && !timeout) timeout = window.setTimeout(hide, 75);
      return;
    }
    clearTimeout(timeout);
    timeout = 0;
    pointerX = event.clientX;
    pointerY = event.clientY;
    next = target;
    dirty = true;
    if (!frame) frame = requestAnimationFrame(draw);
  };
  document.addEventListener("pointermove", follow, { passive: true, capture: true });
  document.addEventListener("pointerover", follow, { passive: true, capture: true });
  document.documentElement.addEventListener("pointerleave", hide);
  document.addEventListener("pointercancel", hide);
  document.addEventListener("dragstart", hide, true);
  document.addEventListener("scroll", hide, true);
  document.addEventListener("keydown", hide, true);
  document.addEventListener("beforetoggle", hide, true);
  window.addEventListener("blur", hide);
  window.addEventListener("resize", hide);
  reduced.addEventListener("change", hide);
  new MutationObserver(hide).observe(root, { attributes: true, attributeFilter: ["data-skin"] });
}
