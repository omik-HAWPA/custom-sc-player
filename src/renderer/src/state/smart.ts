import type {Track} from "@shared/types";
import {norm,order,type Context} from "@shared/taste";
import {analyser} from "@/audio/engine";
import {saveTaste,useTaste} from "./taste";
import {useSettings} from "./settings";
import {useLikes} from "./likes";

let worker:Worker|undefined,serial=0;
export function arrange(pool:Track[],prior:Track[],commit:(ordered:Track[])=>void){
 const {w,preset,skips,list,audio}=useTaste.getState();
 const liked=useLikes.getState().ids;
 const context:Context={w,mode:preset,recent:useSettings.getState().history.map(t=>t.id),
 liked:[],skipped:{},audio:{},avoided:w.avoidDisliked?list.map(t=>norm(t.artist)):[]};
 const song=({id,title,artist,tags,bpm,key,genre}:Track)=>{
   if(liked.has(id))context.liked.push(id);
   if(skips[id])context.skipped[id]=skips[id]!;
   if(audio[id])context.audio[id]=audio[id]!;
   return {id,title,artist,tags,bpm,key,genre};
 };
 const request={id:++serial,context,pool:pool.slice(0,700).map(song),recent:prior.slice(-w.memory).map(song)};
 const apply=(indexes:number[])=>commit([...indexes.map(i=>pool[i]!),...pool.slice(indexes.length)]);
 const fallback=()=>window.setTimeout(()=>apply(order(request.pool,request.recent,context)),0);
 try{
  worker??=new Worker(new URL("./order.worker.ts",import.meta.url),{type:"module"});
  worker.onmessage=({data})=>{if(data.id===request.id)apply(data.order)};
  worker.onerror=()=>{worker?.terminate();worker=undefined;fallback()};
  worker.postMessage(request);
 }catch{fallback()}
}

// Bounded sampling of the existing analyser. Only scalar descriptors are kept, never audio.
let timer=0,active=0;
export function observe(track:Track|undefined,running:boolean) {
 if(active===track?.id && running && timer && useTaste.getState().w.analysis)return;
 window.clearInterval(timer);timer=0;active=0;
 const {audio,w}=useTaste.getState();
 if(!running||!track||!w.analysis||audio[track.id])return;
 active=track.id;
 const node=analyser(), bins=new Uint8Array(node.frequencyBinCount),signal=new Float32Array(node.fftSize);
 const envelope:number[]=[],pitches=Array<number>(12).fill(0);
 let bass=0,edge=0,loud=0,calls=0;
 timer=window.setInterval(()=>{
  if(++calls>700){clearInterval(timer);timer=0;return}
  node.getByteFrequencyData(bins);node.getFloatTimeDomainData(signal);
  let all=0,low=0,high=0,power=0;
  for(let i=1;i<bins.length;i++){
    const freq=i*node.context.sampleRate/node.fftSize,amp=(bins[i]!/255)**3;
    all+=amp;
    if(freq<230)low+=amp;
    if(freq>3200)high+=amp;
    if(freq>220&&freq<2300){const pitch=(Math.round(12*Math.log2(freq/440))+69)%12;pitches[pitch]=pitches[pitch]!+amp}
  }
  if(!all)return;
  for(const v of signal)power+=v*v;
  bass+=low/all;edge+=high/all;
  loud+=Math.min(1,Math.sqrt(power/signal.length)*5);
  envelope.push(low);
  const n=envelope.length;if(n<360)return;
  clearInterval(timer); timer=0;
  const avg=envelope.reduce((a,b)=>a+b)/n;
  let best=0,bpm=0;
  for(let lag=7;lag<=20;lag++){
   let x=0,y=0,z=0;
   for(let i=lag;i<n;i++){const a=envelope[i]!-avg,b=envelope[i-lag]!-avg;x+=a*b;y+=a*a;z+=b*b}
   const r=x/Math.max(.00001,Math.sqrt(y*z));
   if(r>best){best=r;bpm=Math.round(1200/lag)}
  }
  const metrics={bass:Math.min(1,bass/n*4),edge:Math.min(1,edge/n*3),loud:loud/n,energy:Math.min(1,(loud*.63+edge*.65+bass*.7)/n),
   bpm:best>.34?bpm:undefined,key:pitches.indexOf(Math.max(...pitches))};
  const cache=Object.entries(useTaste.getState().audio).slice(-1800);
  saveTaste({audio:{...Object.fromEntries(cache),[track.id]:metrics}});
 },50);
}
