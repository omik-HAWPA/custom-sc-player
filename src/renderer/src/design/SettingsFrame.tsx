import {memo,useEffect,useLayoutEffect,useRef,useState,type ReactNode,type PointerEvent as ReactPointerEvent} from "react";
import {useSettings} from "@/state/settings";
import {useT} from "@/i18n";
import {apply,snapshot,useDesign,useStudio} from "./store";
import {bound} from "./model";
import {schema} from "./schema";
import type {Exhibit} from "./Stage";
import "./settingsFrame.css";

function capture(){
 const {prefs}=useSettings.getState();
 return {view:snapshot(""),look:prefs.look};
}
type Shot=ReturnType<typeof capture>;
function restore(p:Shot){
 apply({...p.view,visual:{...p.view.visual,look:p.look}});
}
// Keep wallpaper paths strictly in memory, out of the portable preset format.
class Timeline {
 past:Shot[]=[];future:Shot[]=[];busy=false;last=0;control:Element|null=null;now:Shot;
 constructor(start:Shot){this.now=start}
 replay(shot:Shot){
   this.busy=true;
   try{restore(shot);this.now=capture();this.last=-1000}finally{this.busy=false}
 }
}
function useHistory(){
 const [initial]=useState(capture);
 const [history]=useState(()=>new Timeline(initial));
 const [,render]=useState(0);
 useEffect(()=>{
   let raf=0;
   const update=()=>{
     if(history.busy)return;
     const next=capture(),prev=history.now;
     if(prev.view.design===next.view.design&&prev.look===next.look&&JSON.stringify(prev.view.visual)===JSON.stringify(next.view.visual))return;
     const now=performance.now(),control=document.activeElement;
     if(history.control!==control||now-history.last>450||!history.past.length){
       history.past.push(prev);
       if(history.past.length>60)history.past.shift();
     }
     history.last=now;history.control=control;history.now=next;history.future.length=0;
     if(!raf)raf=requestAnimationFrame(()=>{raf=0;render(i=>i+1)});
   };
   const end=()=>{history.last=-1000};
   const a=useDesign.subscribe((s,p)=>{if(s.design!==p.design)update()});
   const b=useSettings.subscribe((s,p)=>{if(s.prefs!==p.prefs)update()});
   document.addEventListener("pointerdown",end,true);
   return ()=>{a();b();cancelAnimationFrame(raf);document.removeEventListener("pointerdown",end,true)};
 },[history]);
 function travel(redo=false){
   const {past,future,now}=history;
   const shot=(redo?future:past).pop();
   if(!shot)return;
   (redo?past:future).push(now);
   history.replay(shot)
   render(i=>i+1);
 }
 useEffect(()=>{
   const key=(e:KeyboardEvent)=>{
     if(!e.ctrlKey||e.altKey||!["KeyZ","KeyY"].includes(e.code))return;
     if(e.target instanceof HTMLElement&&e.target.matches("input:not([type=range],[type=color]),textarea,[contenteditable=true]"))return;
     e.preventDefault();e.stopPropagation();travel(e.code==="KeyY"||e.shiftKey);
   };
   window.addEventListener("keydown",key,true);
   return ()=>window.removeEventListener("keydown",key,true);
 });
 return {history,initial,travel};
}
function picture(i:number){
 if(i===0||i===5)return "";
 const stops=[["",""],["#ffe9c3","#dbeafb"],["#283653","#08091a"],["#07101b","#fff6da"],["#eb7249","#326fdf"]][i]!;
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="880" height="1000"><defs><linearGradient id="l" x2="1" y2=".8"><stop stop-color="'+stops[0]+'"/><stop offset="1" stop-color="'+stops[1]+'"/></linearGradient><pattern id="c" width="100" height="100" patternUnits="userSpaceOnUse" patternTransform="rotate(42)"><rect width="100" height="100" fill="#13192e"/><rect width="50" height="100" fill="#ffefdb"/></pattern></defs><rect width="880" height="1000" fill="url(#'+(i===3?"c":"l")+')"/><circle cx="610" cy="370" r="290" fill="'+(i===4?"#f095c1":"#fbf8fb")+'" opacity="'+(i===4?.5:.13)+'"/><path d="M0 820Q420 800 520 520T900 0" fill="none" stroke="'+(i===4?"#ffbb7d":"#799dd7")+'" opacity=".65" stroke-width="85"/></svg>';
 return "data:image/svg+xml,"+encodeURIComponent(svg);
}
const scenes=["glass","player","full","lyrics","rain","snow","drops","background","spectrum","visualizer"];
const follow:Record<string,string>={timeline:"player",mini:"player",light:"glass",weather:"rain",physics:"drops",bg:"background"};
const Frame=memo(function Frame({packet,title}:{packet:Exhibit;title:string}){
 const ref=useRef<HTMLIFrameElement>(null);
 const [ready,setReady]=useState(false);
 const scene=packet.scene;
 useLayoutEffect(()=>{
   const frame=ref.current!,parent=frame.parentElement!;
   const size=()=>{
     const big=["player","full","spectrum","visualizer"].includes(scene);
     const zoom=Math.min(1,parent.clientWidth/(big?1000:scene==="lyrics"?590:350),parent.clientHeight/(big?650:470))||1;
     frame.style.width=parent.clientWidth/zoom+"px";
     frame.style.height=(big?Math.min(parent.clientHeight/zoom,1040):parent.clientHeight/zoom)+"px";
     frame.style.transform="translateY(-50%) scale("+zoom+")";
     frame.style.transformOrigin="left center";
   };
   const ro=new ResizeObserver(size);
   ro.observe(parent);size();
   return ()=>ro.disconnect();
 },[scene]);
 useLayoutEffect(()=>{
   const loaded=(e:MessageEvent)=>{if(e.source===ref.current?.contentWindow&&e.data==="sc-exhibit-ready")setReady(true)};
   window.addEventListener("message",loaded);
   return ()=>window.removeEventListener("message",loaded);
 },[]);
 useEffect(()=>{
   if(ready)ref.current?.contentWindow?.postMessage({type:"sc-exhibit",packet},"*");
 },[packet,ready]);
 return <iframe ref={ref} title={title} src="?sc-preview" className="lab-frame"/>;
});

function press(e:ReactPointerEvent<HTMLElement>,fn:(dx:number,dy:number)=>void){
 const target=e.currentTarget;
 e.preventDefault();
 target.setPointerCapture(e.pointerId);
 target.onpointermove=p=>fn(p.clientX-e.clientX,p.clientY-e.clientY);
 target.onlostpointercapture=()=>{target.onpointermove=null;target.onlostpointercapture=null};
}
function Live({initial,current,width,resize,expand,big,collapse,paused}:{paused:boolean;initial:Shot;current:Shot;width:number;resize:(n:number)=>void;expand:()=>void;big:boolean;collapse:()=>void}){
 const t=useT(),a=t.atelier;
 const section =useStudio(s=>s.scene),area=useStudio(s=>s.area),fullBg=useStudio(s=>s.fullBg);
 const language=useSettings(s=>s.prefs.language),saver=useSettings(s=>s.prefs.memorySaver);
 const [locked,lock]=useState(""),[demo,auto]=useState(false),[mode,choose]=useState("after"),[peek,hold]=useState(false),[split,divide]=useState(50);
 const [bg,back]=useState(0),[image,load]=useState(""),[preset,compare]=useState(""),[start]=useState(Date.now);
 const presets=useDesign(s=>s.presets),legacy=useDesign(s=>s.legacy);
 const file=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>{if(image)URL.revokeObjectURL(image)},[image]);
 const chosen=section==="weather"&&current.view.visual.weather==="snow"?"snow":section==="bg"&&fullBg?"full":follow[section]??section;
 const scene=locked||(scenes.includes(chosen)?chosen:"glass");
 const style=current.view.design.lyrics.position;
 const stageScene=scene==="lyrics"&&style!=="auto"?"full":scene;
 const old=preset==="legacy"?legacy:presets.find((_,i)=>preset==="saved"+i);
 const material=schema.glass.material.options.includes(preset)?preset:null;
 const prior=old?{view:old,look:initial.look}:material?current:initial;
 const show=(shot:Shot,before:boolean)=>{
    let view=shot.view;
    if(before&&material){
      const d=current.view.design;
      view={...current.view,visual:{...current.view.visual,skin:"glass"},design:{...d,glass:{...d.glass,enabled:true,material},areas:{}}};
    }
    return <Frame title={before?a.before:a.after} packet={{view,scene:stageScene,demo,image:bg===5?image:picture(bg),start,language,saver,look:shot.look,area:section==="glass"||section==="light"?area:0}}/>;
 };
 const status=peek?"before":mode;
 return <aside className={"lab-preview"+(big?" is-big":"")} style={{width:big?"100%":width+"%"}} data-keys-own>
   {!big&&<div className="lab-handle" title={a.previewSize} onPointerDown={e=>{const w=e.currentTarget.parentElement!.parentElement!.clientWidth;press(e,dx=>resize(bound(width-dx/w*100,26,68)))}}/>}
   <div className="lab-tools">
     <strong>{a.live}</strong>
     <button title={a.livePin} aria-pressed={!!locked} onClick={()=>lock(locked?"":scene)}><svg width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" fill="none"><path d="M6 2h8v2l-2 1v4l2 2H4l2-2V5L5 4V2zM9 11v4"/></svg></button>
     <button title={big?a.shrink:a.enlarge} onClick={expand}>{big?"↙":"↗"}</button>
     <button title={a.shrink} onClick={collapse}>−</button>
   </div>
   <div className="lab-tools">
     <select value={scene} aria-label={a.live} onChange={e=>lock(e.target.value)}>
       <option value="">{a.autoScene}</option>
       {a.liveScenes.split(",").map((n,i)=><option key={i} value={scenes[i]}>{n}</option>)}
     </select>
     <select value={bg} aria-label={a.liveBg} onChange={e=>{const n=+e.target.value;if(n===5)file.current?.click();else back(n)}}>
       {a.backgrounds.split(",").map((n,i)=><option key={i} value={i}>{n}</option>)}
     </select>
     {bg===5&&<button title={a.liveBg} onClick={()=>file.current?.click()}>…</button>}
     <input type="file" hidden ref={file} accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{const f=e.target.files?.[0];if(f&&/^image\/(png|jpeg|webp|gif)$/.test(f.type)){load(URL.createObjectURL(f));back(5)}e.target.value=""}}/>
   </div>
   <div className="lab-window">
     {!paused&&status!=="before"&&show(current,false)}
     {!paused&&status!=="after"&&<div className="lab-cut" style={{clipPath:status==="split"?"inset(0 "+(100-split)+"% 0 0)":""}}>{show(prior,true)}</div>}
     {status==="split"&&<div title={a.splitter} className="lab-bar" style={{left:split+"%"}} onPointerDown={e=>{const w=e.currentTarget.parentElement!.clientWidth;press(e,dx=>divide(bound(split+dx/w*100,3,97)))}}><span>↔</span></div>}
   </div>
   <div className="lab-tools lab-tabs">
    <button aria-pressed={status==="before"} title={a.hold} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);e.currentTarget.dataset.start=String(Date.now());hold(true)}} onLostPointerCapture={()=>hold(false)} onClick={e=>{if(!e.detail||Date.now()-Number(e.currentTarget.dataset.start)<260)choose("before")}}>{a.before}</button>
    <button aria-pressed={status==="after"} onClick={()=>choose("after")}>{a.after}</button>
    <button aria-pressed={status==="split"} onClick={()=>choose("split")}>{a.compare}</button>
   </div>
   <div className="lab-tools">
    <select value={preset} aria-label={a.chooseGlass} title={a.chooseGlass} onChange={e=>{compare(e.target.value);choose("split")}}>
     <option value="">{a.before} · {a.live}</option>
     {schema.glass.material.options.map((k,i)=><option key={k} value={k}>{a["glass.material*"].split(",")[i]}</option>)}
     {legacy&&<option value="legacy">Original Legacy</option>}
     {presets.map((p,i)=><option key={i} value={"saved"+i}>{p.name}</option>)}
    </select>
    {scene==="glass"&&<button aria-pressed={demo} onClick={()=>auto(!demo)}>{a.demo}</button>}
   </div>
 </aside>
}
const base={x:0,y:0,w:1,h:1};
/** The settings scroller stays mounted while the window moves, resizes or fades. */
export function SettingsFrame({children,look}:{children:ReactNode;look:boolean}){
 const {history,initial,travel}=useHistory(),a=useT().atelier;
 const [size,place]=useState(base),[width,resize]=useState(39),[big,grow]=useState(false),[closed,close]=useState(false),[hidden,hide]=useState(false);
 const visible=look&&!closed;
 const root=useRef<HTMLDivElement>(null);
 useEffect(()=>{
    const back=(e:KeyboardEvent)=>{if(e.key==="Escape"){hide(false);grow(false)}};
    const blur=()=>hide(false);
    window.addEventListener("keydown",back);window.addEventListener("blur",blur);
    return ()=>{window.removeEventListener("keydown",back);window.removeEventListener("blur",blur)};
 },[]);
 const drag=(e:ReactPointerEvent<HTMLElement>,fit=false)=>{
   const p=root.current!.parentElement!,w=p.clientWidth,h=p.clientHeight;
   if(w<630&&visible&&!fit)return;
   const a=size.w===1&&!fit?.82:size.w,b=size.h===1&&!fit?.86:size.h;
   const right=size.x>0&&size.x+size.w>=.999;
   press(e,(dx,dy)=>{
    if(!fit)place({x:bound(size.x+dx/w,0,1-a),y:bound(size.y+dy/h,0,1-b),w:a,h:b});
    else{
      const width=bound(a+(right?-dx:dx)/w,Math.min(1,(visible?630:390)/w),right?1:1-size.x);
      place({...size,x:right?1-width:size.x,w:width,h:bound(b+dy/h,Math.min(1,370/h),1-size.y)});
    }
   });
 };
 const rect=big&&visible?base:size;
 return <div ref={root} className={"lab-settings"+(hidden?" peeking":"")+(visible?" is-open":look?" is-closed":"")} style={{left:rect.x*100+"%",top:rect.y*100+"%",width:rect.w*100+"%",height:rect.h*100+"%"}}>
    <div className="lab-tools lab-toolbar">
      <button title={a.peek} aria-pressed={hidden} className="lab-eye" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);e.currentTarget.dataset.start=String(Date.now());e.currentTarget.dataset.toggled=String(hidden);hide(true)}} onPointerUp={e=>{if(Date.now()-Number(e.currentTarget.dataset.start)>230||e.currentTarget.dataset.toggled==="true")hide(false)}} onClick={e=>{if(!e.detail)hide(!hidden)}} onPointerCancel={()=>hide(false)}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M1 10Q10-3 19 10Q10 23 1 10Z"/><circle cx="10" cy="10" r="3"/></svg>
      </button>
      {look&&<><button title={a.undo+" · Ctrl+Z"} disabled={!history.past.length} onClick={()=>travel()}>↶</button>
      <button title={a.redo+" · Ctrl+Y"} disabled={!history.future.length} onClick={()=>travel(true)}>↷</button>
      <button title={a.revert} onClick={()=>restore(initial)}>↺</button></>}
      <div className="lab-grip" title={a.sizePanel} onPointerDown={e=>drag(e)} onDoubleClick={()=>place(base)}><span/></div>
      <button title={a.dockL} onClick={()=>place({...base,w:.84})}>⇤</button>
      <button title={a.dockR} onClick={()=>place({...base,w:.84,x:.16})}>⇥</button>
      <button title={a.resizePanel} onClick={()=>place(base)}>⛶</button>
      {look&&closed&&<button onClick={()=>close(false)}>{a.live}</button>}
    </div>
    <div className="lab-body">
      <div className="lab-fields">{children}</div>
      {look&&<Live paused={hidden||closed} initial={initial} current={history.now} width={width} resize={resize} big={big} expand={()=>grow(!big)} collapse={()=>{close(true);grow(false)}}/>}
    </div>
    <div className={"lab-corner"+(size.x>0&&size.x+size.w>=.999?" left":"")} title={a.resizePanel} onPointerDown={e=>drag(e,true)}/>
 </div>
}
