import type { SyncedLine } from "@shared/types";
import type { Values } from "./model";

export type Options = Values["lyrics"];
export const effects = ["classic","smooth","wave","glow","mist","off"] as const;
export const flowing = (id: string) => id==="smooth" || id==="wave" || id==="glow" || id==="mist";
export const clamp = (x:number) => Math.min(1,Math.max(0,x));
export function easeInOut(k:number,ease:number){
  const u=clamp(k);
  return u+(u*u*(3-2*u)-u)*ease/100;
}

export function travelTime(opt:Options,interval:number){
  if(!opt.duration||opt.animation==="off")return 0;
  const factor=opt.animation==="mist"?1.5:opt.animation==="smooth"?1.32:1;
  return Math.max(0, Math.min(1250, opt.duration*100/opt.speed*factor, interval*720));
}

const segmenter = new Intl.Segmenter(undefined,{granularity:"grapheme"});
export type Letter = {text:string;at:number;span:number;bg?:boolean};

/** Source word timestamps are absolute. With line-only timing, distribute the
 * usable singing interval by grapheme count, leaving long instrumental gaps free. */
export function letters(line:SyncedLine, next:number, opt:Options):Letter[]{
  const timed=line.words?.length?line.words:null;
  const chunks=timed??[{text:line.text,t:line.t,end:next}];
  const out:Letter[]=[];
  for(const chunk of chunks){
    const text=chunk.text;
    // Keep cursive scripts joined and avoid thousands of elements for malformed input.
    const units=text.length>280||/[\u0600-\u08ff]/u.test(text)
      ? text.split(/(\s+)/).filter(Boolean)
      : Array.from(segmenter.segment(text),s=>s.segment);
    const count=Math.max(1,units.filter(g=>g.trim()).length);
    const interval=Math.max(.04,Math.min(next,chunk.end)-chunk.t);
    const window=timed?interval:Math.min(interval*.94,Math.max(1.2,count*.115));
    const span=Math.min(window,Math.max(.06,opt.duration/1000*100/opt.speed*(opt.animation==="mist"?1.5:1)));
    let pos=0;
    for(const g of units){
      const offset=pos/Math.max(1,count-1)*(window-span);
      out.push({text:g,at:chunk.t+offset,span,bg:chunk.bg});
      if(g.trim())pos++;
    }
  }
  return out;
}
