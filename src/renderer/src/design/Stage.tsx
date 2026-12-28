import "@/styles/exhibit.css";
import {memo, useEffect, useMemo, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {QueryClientProvider} from "@tanstack/react-query";
import {queryClient} from "@/api/queries";
import {PREFS_DEFAULTS, type Prefs} from "@shared/ipc";
import {type Track} from "@shared/types";
import {initLook} from "@/lib/look";
import {initActivity} from "@/lib/activity";
import {initGlassHover} from "@/lib/glassHover";
import {demoTime} from "@/lib/stage";
import {useSettings} from "@/state/settings";
import {useUi} from "@/state/ui";
import {usePlayer,usePosition} from "@/state/player";
import {useT} from "@/i18n";
import SvgDefs from "@/components/deco/SvgDefs";
import LivingBackdrop from "@/components/deco/LivingBackdrop";
import Weather from "@/components/deco/Weather";
import Icon from "@/components/ui/Icon";
import Waveform from "@/components/player/Waveform";
import {BottomSpectrum} from "@/components/player/Spectrum";
import {Words,StudioBody,useResting} from "@/components/player/NowPlaying";
import StudioPlayerBar from "@/components/studio/PlayerBar";
import {MiniPlayer, Scene} from "./Deck";
import WetGlass from "./WetGlass";
import Glass from "./Glass";
import {useDesign,type Saved} from "./store";

export interface Exhibit {
  view:Saved; scene:string; demo:boolean; image:string; start:number;
  look:Prefs["look"];language:Prefs["language"]; saver:boolean;area:number;
}
const sampleArt='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480"><defs><linearGradient id="a" x2="0.8" y2="1"><stop stop-color="#08152e"/><stop offset=".49" stop-color="#865d9c"/><stop offset=".75" stop-color="#f2b887"/><stop offset="1" stop-color="#27394a"/></linearGradient></defs><rect width="480" height="480" fill="url(#a)"/><circle cx="267" cy="248" r="85" fill="#ffdbaf"/><path d="M0 330L71 280 183 318 362 242 480 269V480H0" fill="#292443"/><path d="M0 265L90 305 201 377 373 308 480 290V480H0" fill="#12172d"/><path d="M0 418L265 345 480 375V480H0" fill="#090d1c"/></svg>');
const track:Track={id:-1,title:"",artist:"SC Player",user:{id:-1,username:"SC Player",permalinkUrl:""},durationMs:15000,artworkUrl:sampleArt,permalinkUrl:"",waveformUrl:null,playability:"ok"};

const DemoMenu=memo(function DemoMenu({demo,area}:{demo:boolean;area:number}){
  const t=useT(),[selected,pick]=useState(0),[on,toggle]=useState(true),[play,setPlay]=useState(false);
  const nav=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!demo || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const run=()=>{
      const el=nav.current;
      if(!el||document.hidden||el.matches(":hover"))return;
      const phase=Date.now()/850, v=(1-Math.cos(phase))*1.49;
      const b=el.querySelectorAll("button")[Math.round(v)]!;
      const r=b.getBoundingClientRect();
      b.dispatchEvent(new PointerEvent("pointermove",{isPrimary:true,bubbles:true,clientX:r.x+r.width*(.5+.32*Math.sin(phase*1.6)),clientY:r.y+r.height*(.5+v-Math.round(v))}));
    };
    const timer=setInterval(run,55);
    return ()=>clearInterval(timer);
  },[demo]);
  const icons=["home","search","brush","list"] as const;
  const panel=({2:"s-player",3:"mini-glass",4:"s-tb",6:"track-pane",7:"s-card",8:"settings-card",9:"s-pop",10:"float-card",11:"s-dock"} as Record<number,string>)[area]??"s-player";
  return <div className="lab-sample">
    <div className="s-search"><Icon name="search" size={16}/><input placeholder={t.search} aria-label={t.search}/></div>
    <nav ref={nav} className="preview-nav s-side s-glass">
      {[t.home,t.search,t.workshop,t.playlists].map((s,i)=><button key={i} onClick={()=>pick(i)} className={"s-nav"+(selected===i?" on":"")} aria-current={selected===i?"page":undefined}><Icon name={icons[i]!} size={17}/>{s}</button>)}
    </nav>
    <div className={"lab-card s-glass "+panel}><img alt="" src={sampleArt}/><div className="min-w-0 flex-1"><strong className="block truncate">{t.atelier.demoTrack}</strong><span>SC Player</span></div>
      <button className="s-ib" onClick={()=>setPlay(!play)} aria-label={play?t.pause:t.play}><Icon name={play?"pause":"play"} size={16}/></button>
    </div>
    <div className="lab-bottom"><button className="s-btn" onClick={()=>setPlay(!play)}>{play?t.pause:t.play}</button>
      <button className="lab-switch" role="switch" aria-label={t.atelier.live} aria-checked={on} onClick={()=>toggle(!on)}><span className={"s-sw"+(on?" on":"")}/></button>
    </div>
  </div>
});
function Player({data}:{data:Track}){
 const mini=useDesign(s=>s.design.mini.mode);
 return <div className="lab-player">
   <div className="relative flex min-h-0 flex-1">
    <div className="flex flex-1 min-w-0 items-center justify-center">
      <div className="lab-art"><img alt="" src={sampleArt}/><strong>{data.title}</strong><Waveform track={data} height={48} big/></div>
    </div>
    {mini!=="classic"&&<MiniPlayer/>}
   </div>
   {(mini==="classic"||mini==="combined")&&<StudioPlayerBar/>}
 </div>
}
function Full({data,scene}:{data:Track;scene:string}){
 const f=useDesign(s=>s.design.full),l=useDesign(s=>s.design.lyrics);
 const spec=useSettings(s=>s.prefs.spectrum),off=useDesign(s=>s.design.perf.off);
 const viz=scene==="visualizer"||scene==="spectrum";
 const custom=!viz&&(f.mode!=="classic"||l.position!=="auto"||!f.wave||!f.volume||!f.info||!f.cover||f.auto);
 const band=!off&&!(custom&&f.mode==="custom")&&(spec.place==="bottom"||spec.place==="both");
 const bottom=band?spec.height+72:56;
 const resting=useResting(useSettings(s=>s.prefs.restingPlayer)&&viz);
 if(scene==="lyrics"&&l.position==="auto")return <div className="now-playing absolute inset-0 flex p-6"><Words track={data}/></div>;
 return <section className={"now-playing absolute inset-0"+(resting?" resting":"")}>
   {custom?<Scene track={data} words={<Words track={data}/>} bottom={bottom}/>:<StudioBody track={data} sound={data} right={!viz} scale={viz?1.08:1} bottom={bottom}>
     <div className="flex min-h-0 w-full max-w-[640px]"><Words track={data}/></div>
   </StudioBody>}
   {band&&<BottomSpectrum look={spec}/>}
 </section>
}
function ExhibitView({scene,demo,image,start,area}:Exhibit){
 const t=useT();
 const data=useMemo(()=>({...track,title:t.atelier.demoTrack}),[t]);
 const drops=useDesign(s=>s.design.drops);
 const playing=["player","full","lyrics","visualizer","spectrum"].includes(scene);
 useEffect(()=>{
   usePlayer.setState({queue:[data],index:0,duration:15,status:playing?"playing":"paused"});
   if(!playing)return;
   const tick=()=>{if(!document.hidden){demoTime.seconds=((Date.now()-start)/1000+3.1)%15;usePosition.setState({position:demoTime.seconds})}};
   tick();const id=setInterval(tick,42);
   return ()=>clearInterval(id);
 },[data,playing,start]);
 return <><SvgDefs/><Glass/><LivingBackdrop sample={image}/>
   {(scene==="glass"||scene==="drops"&&drops.layer==="glass")&&<DemoMenu demo={demo} area={area}/>}
   {playing&&<div className="absolute inset-0 z-10" inert>{scene==="player"?<Player data={data}/>:<Full data={data} scene={scene}/>}</div>}
   {["snow","rain","drops","background"].includes(scene)&&<><Weather/><WetGlass/></>}
 </>
}
// Preserve unchanged group references across structured-clone boundaries.
function reuse<T extends object>(before:T,next:T) {
 for(const k of Object.keys(next) as (keyof T)[])if(JSON.stringify(before[k])===JSON.stringify(next[k]))next[k]=before[k];
 return next;
}
/** Only visual values enter this document. It never boots the audio or account services. */
export function mountPreview(){
 const root=createRoot(document.getElementById("root")!);
 initActivity();initLook();initGlassHover();
 window.addEventListener("message",e=>{
  if(e.source!==window.parent||e.data?.type!=="sc-exhibit")return;
  const packet=e.data.packet as Exhibit;
  const {view,scene,look,language,saver}=packet;
  const prefs={...PREFS_DEFAULTS,...view.visual,language,memorySaver:saver,look:{...look,...view.visual.look}};
  if(scene==="snow"||scene==="rain")prefs.weather=scene;
  if(scene==="drops") {
    if(view.design.weather.sync)prefs.weather="rain";
    if(!view.design.drops.enabled)prefs.weather="off";
  }
  if(!["rain","snow","drops","background"].includes(scene))prefs.weather="off";
  useSettings.setState({prefs:reuse(useSettings.getState().prefs,prefs)});
  useUi.setState({fullOpen:scene==="drops"&&view.design.drops.layer==="full"||["full","lyrics","spectrum","visualizer"].includes(scene)});
  useDesign.setState({design:reuse(useDesign.getState().design,view.design)});
  root.render(<QueryClientProvider client={queryClient}><ExhibitView {...packet}/></QueryClientProvider>);
 });
 window.parent.postMessage("sc-exhibit-ready","*");
}
