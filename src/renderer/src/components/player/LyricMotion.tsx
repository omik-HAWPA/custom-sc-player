import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SyncedLine } from "@shared/types";
import { currentTime } from "@/audio/engine";
import { lyricEffect } from "@/design/model";
import { clamp, easeInOut, effects, flowing, letters, type Options } from "@/design/lyricMotion";
import { schema } from "@/design/schema";
import { change, useDesign } from "@/design/store";
import { getActivity, subscribeActivity } from "@/lib/activity";
import { usePlayer, usePosition } from "@/state/player";
import { useT } from "@/i18n";
import "./lyric-motion.css";

export function selectEffect(id: string) {
  change(lyricEffect(useDesign.getState().design,id));
}

export function EffectSelect() {
  const a=useT().atelier;
  const id=useDesign(s=>s.design.lyrics.animation);
  const names=a["lyrics.animation*"].split(",");
  return <label className="ly-quick">
    <svg viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" fill="none" strokeLinecap="round" aria-hidden="true">
      <path d="M1 7v2m3-5v8m4-10v12m4-9v6m3-4v2"/>
    </svg>
    <select value={id} title={a.lyricPresets} aria-label={a.lyricPresets} onChange={e=>selectEffect(e.target.value)}>
      {schema.lyrics.animation.options.map((k,i)=><option key={k} value={k}>{names[i]}</option>)}
    </select>
    <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg>
  </label>;
}

/** Mount only for the current line. Sample the audio clock instead of running
 * independent timed animations that drift after a pause, rate change or seek. */
export function LetterLine({line,next,options,preview=false}:{
  line:SyncedLine;next:number;options:Options;preview?:boolean;
}){
  const host=useRef<HTMLSpanElement>(null);
  const pieces=useMemo(()=>letters(line,next,options),[line,next,options]);
  const perf=useDesign(s=>s.design.perf);
  useLayoutEffect(()=>{
    const el=host.current;
    if(!el)return;
    const elements=Array.from(el.children) as HTMLElement[];
    const cache = new Int16Array(elements.length).fill(-1);
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");
    const strength=options.strength/100;
    const id=options.animation;
    const start=performance.now();
    let frame=0,last=-Infinity,finished=false;
    const lastLetter=pieces.reduce((last,p)=>Math.max(last,p.at+p.span),0);
    const paint=(ms:number)=>{
      const time=preview?(ms-start)/1000:currentTime()+.055;
      const instant=perf.off||reduced.matches||!options.duration||id==="off";
      if(!instant&&time<next&&time>lastLetter&&finished)return true;
      finished=time>lastLetter;
      for(let i=0;i<elements.length;i++){
        const part=pieces[i]!;
        const element=elements[i]!;
        const progress=instant?1:clamp((time-part.at)/part.span);
        const step=Math.round(progress*255);
        if(step===cache[i])continue;
        cache[i]=step;
        const p=easeInOut(progress,options.ease);
        const arc=Math.sin(p*Math.PI)*strength;
        element.style.opacity=String(1-(1-p)*strength*.76);
        if(id==="wave")element.style.top=(-.19*arc).toFixed(3)+"em";
        if(id==="glow"){
          element.style.color=arc>.01?"color-mix(in srgb,var(--accent,#c5ceff) "+Math.round(arc*82)+"%,currentColor)":"";
          element.style.textShadow=arc>.01?"0 0 "+(arc*.55).toFixed(2)+"em currentColor":"";
        }
        if(id==="mist")element.style.filter=p<1?"blur("+((1-p)*strength*2.7).toFixed(2)+"px)":"none";
      }
      return time<next && !instant;
    };
    const draw=(ms:number)=>{
      const interval=getActivity()==="blurred"?66:Math.max(perf.save?50:0,1000/(Number(perf.fps)||144)-1);
      if(ms-last>=interval){
        last=ms;
        if(!paint(ms))return;
      }
      frame=requestAnimationFrame(draw);
    };
    const sync=()=>{
      cancelAnimationFrame(frame);
      if(getActivity()==="hidden")return;
      finished=false;
      last=performance.now();
      if(paint(last)&&(preview||usePlayer.getState().status==="playing"))frame=requestAnimationFrame(draw);
    };
    const off=subscribeActivity(sync);
    const pause=usePlayer.subscribe((s,p)=>{if(!preview&&s.status!==p.status)sync()});
    const seek=usePosition.subscribe(()=>{if(!preview&&usePlayer.getState().status!=="playing")sync()});
    reduced.addEventListener("change",sync);
    sync();
    return ()=>{off();pause();seek();cancelAnimationFrame(frame);reduced.removeEventListener("change",sync)};
  },[pieces,options,preview,next,perf]);
  return <span ref={host} className="ly-letters" data-effect={options.animation}>
    {pieces.map((p,i)=><span key={i} className={p.bg?"ly-back":undefined}>{p.text}</span>)}
  </span>;
}

export function LyricPresets(){
  const a=useT().atelier;
  const lyrics=useDesign(s=>s.design.lyrics);
  const [replay,setReplay]=useState(0);
  const id=lyrics.animation;
  const sample=useMemo(()=>({t:0,text:a.lyricSample}),[a.lyricSample]);
  const names=a["lyrics.animation*"].split(",");
  const hint=a.lyricPresetHints.split("|")[effects.findIndex(v=>v===id)];
  return <div className="ly-presets">
    <div className="studio-chips" role="group" aria-label={a.lyricPresets}>
      {effects.map(key=><button type="button" className="s-btn" key={key} aria-pressed={key===id}
        onClick={()=>{if(key!==id)selectEffect(key);setReplay(n=>n+1)}}>
        {names[schema.lyrics.animation.options.indexOf(key)]}
      </button>)}
    </div>
    <button className="ly-demo" type="button" title={a.lyricPreview} aria-label={a.lyricPreview} onClick={()=>setReplay(n=>n+1)}>
      <span className="ly-demo-line" key={id+replay}>
        {flowing(id)?<LetterLine line={sample} next={3} options={lyrics} preview/>:
          <span className={id==="off"?"":"ly-demo-normal"}>{sample.text}</span>}
      </span>
      <svg viewBox="0 0 24 24" fill="none" width="16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5v6h6M3 11a9 9 0 1 1 1 6"/></svg>
    </button>
    {hint&&<p>{hint}</p>}
  </div>;
}