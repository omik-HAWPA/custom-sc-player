import {tr as translate} from "@/i18n";
import {useMemo} from "react";
import {create} from "zustand";
import {blockIndex,weights,service,presets,type Analysis,type Block,type Identity,type Weights,type Scope} from "@shared/taste";
import type {Track} from "@shared/types";

const flags={skip:true,hideFeed:true,hideLists:false,dim:true,scope:"duplicates" as Scope,toast:true};
type Saved={list:Block[]; flags:typeof flags; mode:"off"|"random"|"smart";preset:string;w:Weights;audio:Record<number,Analysis>;skips:Record<number,number>};
const key="sc.taste.1";
const defaults:Saved={list:[],flags,mode:"off",preset:"balanced",w:weights,audio:{},skips:{}};
export function readBlocks(rows:unknown){
  if(!Array.isArray(rows)||rows.length>6000)throw Error("Некорректный список");
  const result:Block[]=[];
  for(const raw of rows){
    if (!raw || typeof raw!=="object")throw Error("Формат");
    const {title,artist,id,durationMs,origin,artworkUrl,added,isrc,scope,credit}=raw;
    if(!Number.isSafeInteger(id)||id<1||typeof title!=="string"||!title||typeof artist!=="string"||!Number.isFinite(durationMs)||durationMs<0||
       !Number.isSafeInteger(added)||added<1||added>8640000000000000||!["upload","versions","duplicates","artist"].includes(scope))throw Error("Формат");
    result.push({title:title.slice(0,500),artist:artist.slice(0,240),id,durationMs,added,scope,
     origin:typeof origin==="string"?origin.slice(0,60):undefined,isrc:typeof isrc==="string"?isrc.slice(0,24):undefined,
     credit:typeof credit==="string"?credit.slice(0,200):undefined,
     artworkUrl:typeof artworkUrl==="string"&&/^(https:\/\/([a-z0-9-]+\.)*sndcdn\.com\/|sclocal:\/\/)/i.test(artworkUrl)?artworkUrl.slice(0,1024):null});
  }
  return result;
}
function restore():Saved {
 try{
  const v=JSON.parse(localStorage.getItem(key)??"null");
  if(v)return {...defaults,...v,flags:{...flags,...v.flags},list:readBlocks(v.list),w:{...weights,...v.w}};
 }catch{ /* Ignore incomplete snapshots. */ }
 return defaults;
}
const init=restore();
type State=Saved & {match: ReturnType<typeof blockIndex>; undo:Block|null; error:string};
export const useTaste=create<State>(()=>({...init,match:blockIndex(init.list),undo:null,error:""}));
export const blocked=(t:Identity)=>useTaste.getState().match(t);
export const useBlocked=(t?:Identity)=>useTaste(s=>t?s.match(t):null);
export function saveTaste(patch:Partial<Saved>,undo:Block|null=null){
 const {list,flags,w,mode,preset,audio,skips}=useTaste.getState();
 const saved={list,flags,w,mode,preset,audio,skips,...patch};
 try{localStorage.setItem(key,JSON.stringify(saved))}
 catch{
   saved.audio={};saved.skips={};
   try{localStorage.setItem(key,JSON.stringify(saved))}
   catch{useTaste.setState({error:translate.musicTools.disk});return}
 }
 useTaste.setState({...saved,...(patch.list?{match:blockIndex(saved.list),undo}:{}),error:""});
 if(undo)window.setTimeout(()=>{if(useTaste.getState().undo===undo)useTaste.setState({undo:null})},6500);
}
export function unblock(t:Identity) {
 const {list}=useTaste.getState();
 saveTaste({list:list.filter(b=>!blockIndex([b])(t))});
}
export function dislike(t:Track,scope=useTaste.getState().flags.scope){
 if(blocked(t))return unblock(t);
 const {flags,list}=useTaste.getState();
 if(list.length>=6000){useTaste.setState({error:translate.musicTools.full});return}
 const {title,artist,id,durationMs,artworkUrl,isrc,credit}=t;
 const b={title,artist,id,durationMs,artworkUrl,isrc,credit,origin:service(t),scope,added:Date.now()};
 saveTaste({list:[b,...list]},flags.toast?b:null);
}
export function selectPreset(name:string){
 saveTaste({preset:name,...(name==="custom"?{}:{w:{...weights,...presets[name]}})});
}
export function skipped(id:number){
 const old=useTaste.getState().skips;
 saveTaste({skips:{...old,[id]:Math.min(20,(old[id]??0)+1)}});
}
export function useList(tracks:Track[],kind:"feed"|"list"|"other"){
 const match=useTaste(s=>s.match), flags=useTaste(s=>s.flags);
 const hide=(kind==="feed"&&flags.hideFeed)||(kind==="list"&&flags.hideLists);
 return useMemo(()=>hide?tracks.filter(t=>!match(t)):tracks,[hide,match,tracks]);
}
