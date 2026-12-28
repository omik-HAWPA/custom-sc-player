import { useDesign } from "@/design/store";
import { surfaces, original } from "@/design/model";
import { advance, spring, dynamics } from "./glassSpring";

const selectors = surfaces.join(",");
const rows = "[data-caption], [role=row], .s-qi, .s-pin, .home-pick, .catalog-track";
const controls = [
  "button",
  "a[href]",
  "summary",
  "select",
  "input:not([type=hidden])",
  "textarea",
  "[role=button]",
  "[role=tab]",
  "[role=option]",
  "[role=menuitem]",
  "[role=radio]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=slider]",
  ".settings-line",
  ".settings-card > div",
].join(", ");
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** One visual layer for the window. It never captures the pointer or triggers selection. */
export function initGlassHover() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.documentElement;
  // Keep the clipping boundary still while the reflection moves inside it.
  const boundary = document.createElement("span");
  boundary.className = "glass-boundary";
  boundary.ariaHidden = "true";
  const lens = document.createElement("span");
  boundary.append(lens);
  lens.className = "glass-drop";
  lens.ariaHidden = "true";
  const x = spring(),
    y = spring(),
    width = spring(),
    height = spring();
  let options = original.light, material="classic";
  let group: Element | null=null, clipW=0, clipH=0, turn=0, aimTurn=0;
  let sx=50, sy=50, tx=50, ty=50, stretch=0, speed=0, lastInput=0, pressed=false;
  const groups=".studio-mini,.s-playlist-card,.window-actions,.lab-toolbar,.lab-tools,.s-side,.track-pane,.s-fullq,.s-queue,.s-pop,[role=menu],.float-card,.catalog-card,.s-seg,.s-player,.s-dock,.settings-card,.s-hist,.home-picks,.preview-nav,.studio-group,.s-tb,.s-opts,.queue-window,.s-window-controls";
  const snap=()=>reduced.matches || options.travel==="static";
  const fade=()=>!snap() && options.travel==="fade";
  useDesign.subscribe((s, p) => {
    if(s.design.perf!==p.design.perf)return hide();
    if(active && lastPointer && (s.design.glass!==p.design.glass||s.design.light!==p.design.light||s.design.areas!==p.design.areas))follow(lastPointer);
  });
  let lastPointer:PointerEvent|null=null, refreshTimer=0;
  let active: Element | null = null;
  let next: Element | null = null;
  let pointerX = 0,
    pointerY = 0;
  let gx = 0,
    gy = 0,
    gw = 0,
    gh = 0;
  let previous = 0,
    frame = 0,
    timeout = 0;
  let dirty = false, boundX = 0, boundY = 0, trackingPress = false;

  function hide() {
    clearTimeout(timeout);
    clearTimeout(refreshTimer);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(inputFrame);
    pending = null;
    inputFrame = 0;
    frame = timeout = previous = 0;
    trackingPress = false;
    active = next = group = null;
    speed=stretch=lastInput=0; pressed=false;
    lens.style.opacity = "";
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
    if(el===active && !volume && !trackingPress && !pressed && gx===rect.x+rect.width/2 && gy===rect.y+rect.height/2 && el.matches(".s-nav,.s-pin,[role=row],.s-qi,.catalog-track") && lens.dataset.material===material && !snap()){
      tx=options.dynamic?clamp(dx/rect.width,.06,.94)*100:50;
      ty=options.dynamic?dy/rect.height*100:0;
      lens.style.setProperty("--flare",String(options.glint?options.power*options.opacity/2470:0));
      return;
    }
    const wide = !volume && (rect.width > 130 || rect.height > 64);
    const radius = volume ? "" : getComputedStyle(el).borderRadius;
    const bounded = !volume && (el.matches(rows) || (radius !== "0px" && (wide || el.matches(selectors))));
    const drift = reduced.matches || bounded ? 0 : 1;
    const icon = el.matches(".s-player button") && rect.width <= 38;
    gw = volume ? 23 : icon && !bounded ? Math.max(rect.width, rect.height) : rect.width;
    gh = volume ? 23 : rect.height;
    gx = rect.x + (volume ? dx : rect.width / 2 + drift * (dx / rect.width - 0.5) * (wide ? 3 : 7));
    gy = rect.y + rect.height / 2 + drift * (dy / rect.height - 0.5) * 5;
    if (origin) {
      gx -= origin.x + host.clientLeft - host.scrollLeft;
      gy -= origin.y + host.clientTop - host.scrollTop;
    }
    const region=el.closest<HTMLElement>(groups) ?? el.parentElement ?? host;
    const inset=el.matches("[role=row],.s-qi,.catalog-track,.s-pin,.s-nav,[role=menuitem]") ? 1.5 : 0;
    const offsetX=origin ? origin.x+host.clientLeft-host.scrollLeft : 0;
    const offsetY=origin ? origin.y+host.clientTop-host.scrollTop : 0;
    const fence=region.getBoundingClientRect();
    let left=Math.max(fence.left,0), right=Math.min(fence.right,innerWidth);
    let top=Math.max(fence.top,0), bottom=Math.min(fence.bottom,innerHeight);
    // Intersect the actual scrollports, including nested, partially visible queues.
    for(let n=el.parentElement; n && n!==document.body; n=n.parentElement) {
      const css=getComputedStyle(n);
      if(!/(auto|scroll|clip|hidden)/.test(css.overflowY+css.overflowX))continue;
      const r=n.getBoundingClientRect();
      if(css.overflowY!=="visible"){top=Math.max(top,r.top+n.clientTop);bottom=Math.min(bottom,r.top+n.clientTop+n.clientHeight)}
      if(css.overflowX!=="visible"){left=Math.max(left,r.left+n.clientLeft);right=Math.min(right,r.left+n.clientLeft+n.clientWidth)}
    }
    const boundedGroup=bounded || !!el.closest(groups);
    boundX=boundedGroup ? left-offsetX : -offsetX;
    boundY=boundedGroup ? top-offsetY : -offsetY;
    clipW=boundedGroup ? right-left : innerWidth;
    clipH=boundedGroup ? bottom-top : innerHeight;
    if(clipW<=0||clipH<=0)return hide();
    gw=Math.max(1,gw-inset*2);gh=Math.max(1,gh-inset*2);
    aimTurn=Math.min(gh/2,gw/2,volume?12:el.matches(".s-playlist-card")?parseFloat(radius):parseFloat(radius)||14);
    const jump=!active || boundary.parentElement!==host || group!==region;
    const changed=active!==el;
    if(jump || snap() || fade()){
      Object.assign(x, spring(gx));Object.assign(y, spring(gy));
      Object.assign(width,spring(gw));Object.assign(height,spring(gh));
      turn=aimTurn; stretch=0;
    }
    if(boundary.parentElement!==host)host.append(boundary);
    group=region;
    const round=boundedGroup?Math.min(parseFloat(getComputedStyle(region).borderRadius)||0,clipW/2,clipH/2):0;
    const corner=(a:number,b:number)=>Math.max(0,round-Math.max(a,b))+"px";
    Object.assign(boundary.style,{position:local?"absolute":"fixed",left:boundX+"px",top:boundY+"px",
      width:clipW+"px",height:clipH+"px",borderRadius:[corner(left-fence.left,top-fence.top),corner(fence.right-right,top-fence.top),corner(fence.right-right,fence.bottom-bottom),corner(left-fence.left,fence.bottom-bottom)].join(" ")});
    boundary.classList.add("bounded");
    lens.style.transitionDuration=snap()?"0ms":Math.min(450,options.duration*.42)+"ms";
    if(changed) {
      lens.getAnimations().forEach(a=>a.cancel());
      if(fade()) lens.animate([{opacity:0},{opacity:0.82}],{duration:options.duration*100/options.pace,easing:"ease-out"});
    }
    tx = !options.dynamic || snap()?50:volume?34:clamp(dx/rect.width,.06,.94)*100;
    ty = !options.dynamic || snap()?0:dy/rect.height*100;
    if(jump || snap()){sx=tx;sy=ty}
    lens.dataset.material=material;
    lens.style.setProperty("--flare",String(options.glint?options.power*options.opacity/2470:0));
    lens.classList.toggle("wide", wide);
    lens.classList.toggle("line-lens",el.matches("[role=row],.s-pin,.s-qi,.catalog-track,.np-line"));
    lens.classList.toggle("panel-size", wide && rect.height > 70);
    lens.classList.toggle("disabled", el.matches(":disabled"));
    lens.classList.add("visible");
    active = el;
  }

  function draw(now: number) {
    frame = 0;
    if (!next?.isConnected || root.dataset.skin !== "glass") return hide();
    if (dirty || trackingPress) {
      dirty = false;
      aim(next);
    }
    if  (!active) return;
    const dt=previous?clamp((now-previous)/1000,0,.16):1/90;
    const {clock,decay,frequency,flex}=dynamics(options,speed);
    const step=dt*clock;
    const movingX=advance(x,gx,step,decay,frequency), movingY=advance(y,gy,step,decay,frequency);
    const shapeStep=step*options.recovery/100*(options.travel==="morph"?.6:1);
    const resizingW=advance(width,gw,shapeStep,decay,frequency*.5), resizingH=advance(height,gh,shapeStep,decay,frequency*.5);
    const relax=1-Math.exp(-shapeStep*22);
    const shine=snap()?1:1-Math.exp(-dt*options.speed/(1.4+.064*options.smooth));
    sx+=(tx-sx)*shine;sy+=(ty-sy)*shine;
    lens.style.setProperty("--shine",sx.toFixed(2)+"%");
    lens.style.setProperty("--gleam",sy.toFixed(2)+"%");
    speed*=Math.exp(-dt*10);
    const velocity=(Math.abs(x.velocity)-Math.abs(y.velocity))/680;
    const force=options.flow?Math.tanh(velocity)*(1+speed*.45)*flex*(material==="fluid"?1.25:1):0;
    stretch+=(force-stretch)*relax;
    const pressure=pressed && options.press && !snap()?0.975:1;
    const strain=clamp(stretch*options.stretch*.0028,-.22,.22);
    const w=clamp(width.value*pressure+clamp(width.value*strain,-10,10),1,clipW);
    const h=clamp(height.value*pressure-clamp(height.value*strain,-12,12),1,clipH);
    turn+=(aimTurn-turn)*relax;
    const edge=clamp(Math.abs(stretch)*options.deformation*.006,0,.54);
    const leading=Math.min(h/2,w/2,turn*(1+edge)),trailing=Math.max(0,turn*(1-edge));
    const forward=y.velocity>0 || (Math.abs(x.velocity)>Math.abs(y.velocity)&&x.velocity>0);
    const a=forward?trailing:leading,b=forward?leading:trailing;
    lens.style.borderRadius=(Math.abs(x.velocity)>Math.abs(y.velocity)?[a,b,b,a]:[a,a,b,b]).map(n=>n.toFixed(1)+"px").join(" ");
    const bend=Math.min(1,Math.hypot(x.velocity,y.velocity)/1100)*options.bending/100;
    const warp=bend>.015?document.querySelector("#drop-bend feDisplacementMap"):null;
    lens.classList.toggle("in-motion",!!warp && bend>.015);
    if(warp && bend>.015) warp.setAttribute("scale",(bend*7).toFixed(1));
    lens.style.width=w+"px";lens.style.height=h+"px";
    const px=clamp(x.value-w/2-boundX,0,clipW-w);
    const py=y.value-h/2-boundY;
    lens.style.transform="translate3d("+px+"px,"+py+"px,0)";
    if (trackingPress || movingX || movingY || resizingW || resizingH || Math.abs(turn-aimTurn)>.08 || Math.abs(stretch)>.003 || Math.abs(sx-tx)+Math.abs(sy-ty)>.25) {
      previous = now;
      frame = requestAnimationFrame(draw);
    } else previous = 0;
  }

  let pending: PointerEvent | null = null;
  let inputFrame = 0;
  const follow = (event: PointerEvent) => {
    if(root.dataset.skin !== "glass" || !event.isPrimary) return;
    if (event.button === 2 || (event.buttons & 2)) {
      pending = null;
      lastPointer = null;
      return hide();
    }
    lastPointer=event;
    pending = event;
    if(!inputFrame) inputFrame=requestAnimationFrame(now=>{
      inputFrame = 0;
      const event = pending;
      pending = null;
      if(event) update(event,now);
    });
  };
  const update = (event: Pick<PointerEvent,"target"|"clientX"|"clientY"|"isPrimary"|"buttons">, now:number) => {
    if (root.dataset.skin !== "glass" || !event.isPrimary || !(event.target instanceof Element)) return;
    if(event.target.closest("[data-seek-style=cat]"))return hide();
    const d = useDesign.getState().design;
    if (d.perf.off || d.perf.save) return hide();
    if(event.target.closest(".lab-grip,.lab-handle,.lab-bar,.lab-eye,.lab-corner"))return hide();
    const row = event.target.closest(rows);
    const node = row ?? event.target.closest(selectors);
    const pane = node ? (d.areas[surfaces.findIndex((s) => node.matches(s)) + 1] ?? d) : d;
    options=pane.light;
    material=pane.glass.enabled?pane.glass.material:"classic";
    if (!options.motion || !options.hover || !options.strength) return hide();
    lens.style.opacity = options.strength === 100 ? "" : String(options.strength / 120);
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
    const target = row ?? event.target.closest(controls);
    if (!target) {
      // Bridge narrow gaps between buttons while crossing the bar.
      if (next && !timeout) timeout = window.setTimeout(hide, 75);
      return;
    }
    clearTimeout(timeout);
    timeout = 0;
    const dist=Math.hypot(pointerX-event.clientX,pointerY-event.clientY);
    speed=lastInput?Math.min(1.5,dist/Math.max(8,now-lastInput)*options.velocity/160):0;
    lastInput=now;
    pressed=!!event.buttons;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (next !== target) trackingPress = false;
    next = target;
    dirty = true;
    if (!frame) draw(now);
  };
  // A press scales the actual button. Follow that transition even if the pointer stays still.
  const press = (event: TransitionEvent) => {
    if (event.propertyName !== "scale" || !next || event.target !== next) return;
    trackingPress = event.type === "transitionrun";
    dirty = true;
    if (!frame) frame = requestAnimationFrame(draw);
  };
  document.addEventListener("transitionrun", press, true);
  document.addEventListener("transitionend", press, true);
  document.addEventListener("transitioncancel", press, true);
  document.addEventListener("pointerdown", follow, {passive:true,capture:true});
  document.addEventListener("pointerup", follow, {passive:true,capture:true});
  document.addEventListener("pointermove", follow, { passive: true, capture: true });
  document.addEventListener("pointerover", follow, { passive: true, capture: true });
  document.documentElement.addEventListener("pointerleave", hide);
  document.addEventListener("pointercancel", hide);
  document.addEventListener("dragstart", hide, true);
  // A virtual row can move under a stationary cursor. Re-hit-test after the scroll
  // settles, without synthesising input events for the rest of the application.
  document.addEventListener("scroll", e=>{
    if(!lastPointer || root.dataset.skin!=="glass")return;
    if(e.target instanceof Element && !e.target.contains(lastPointer.target as Node))return;
    const clientX=lastPointer.clientX,clientY=lastPointer.clientY;
    hide();
    refreshTimer=window.setTimeout(()=>{
      if(!lastPointer || lastPointer.clientX!==clientX || lastPointer.clientY!==clientY)return;
      const target=document.elementFromPoint(clientX,clientY);
      if(!target?.matches(":hover"))return;
      update({target,clientX,clientY,isPrimary:true,buttons:0},performance.now());
    },76);
  },true);
  document.addEventListener("keydown", hide, true);
  document.addEventListener("beforetoggle", hide, true);
  window.addEventListener("blur", hide);
  window.addEventListener("resize", hide);
  reduced.addEventListener("change", hide);
  new MutationObserver(hide).observe(root, { attributes: true, attributeFilter: ["data-skin"] });
}
