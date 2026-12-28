import {useState} from "react";
import {service,credits,type Scope,type Weights} from "@shared/taste";
import {saveTaste,useTaste,selectPreset,readBlocks} from "@/state/taste";
import {player} from "@/state/player";
import {ask} from "@/state/dialog";
import {Toggle} from "./Controls";
import {dateLocale,useT} from "@/i18n";
import {artwork} from "@shared/types";


const item=(name:string,value:boolean,set:(b:boolean)=>void)=><div key={name} className="preference"><span>{name}</span><Toggle label={name} on={value} onChange={set}/></div>;

export function SmartSettings(){
 const t=useT();
 const {mode,preset,w,audio}=useTaste();
 const {modes,labels}=useT().musicTools;
 return <section className="settings-card taste-card">
   <h2>{t.musicTools.smartTitle}</h2>
   <p>{t.musicTools.intro}</p>
   {item(t.musicTools.smartOn,mode==="smart",b=>player.toggleShuffle(b?"smart":"off"))}
   <div className="taste-tools">{Object.entries(modes).map(([id,name])=><button type="button" key={id} className="s-btn" aria-pressed={preset===id} onClick={()=>selectPreset(id)}>{name}</button>)}</div>
   {(Object.keys(labels) as (keyof Weights)[]).map(k=>{
     const v=w[k],label=labels[k],set=(value:boolean|number)=>saveTaste({w:{...w,[k]:value},preset:"custom"});
     return typeof v==="boolean"?item(label,v,set):<label className="preference" key={k}>
      <span>{label}</span><input aria-label={label} type="range" min={k==="memory"?1:0} max={k==="memory"?10:100} value={v} onChange={e=>set(+e.currentTarget.value)}/>
      <output>{v}{k==="memory"||k==="tempoGap"?"":"%"}</output></label>
   })}
   <div className="preference"><span>{t.musicTools.cacheCount} · {Object.keys(audio).length}</span><button className="s-btn" onClick={()=>saveTaste({audio:{}})}>{t.musicTools.clearAnalysis}</button></div>
 </section>
}

export function Blacklist(){
 const {list,flags}=useTaste(),t=useT();
 const choices=Object.entries(t.musicTools.scopes).map(([v,n])=><option key={v} value={v}>{n}</option>);
 const [query,search]=useState(""),[artist,byArtist]=useState(""),[source,bySource]=useState(""),[asc,sort]=useState(false),[note,message]=useState("");
 const items=list.filter(b=>(!source||service(b)===source)&&(!artist||credits(b).artist===artist)&&[b.title,b.artist,credits(b).artist].join(" ").toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>(a.added-b.added)*(asc?1:-1));
 const option=(id:keyof typeof flags,label:string)=>item(label,!!flags[id],v=>saveTaste({flags:{...flags,[id]:v}}));
 const exportList=()=>{
   const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({format:"sc.blocks.1",tracks:list},null,2)],{type:"application/json"}));
   a.download="SC-Player-Blacklist.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
 };
 const add=async(file:File)=>{
   try{
    if(file.size>5000000)throw Error();
    const data=JSON.parse(await file.text());
    const rows=readBlocks(Array.isArray(data)?data:data.tracks);
    const all=new Map(list.map(b=>[service(b)+":"+b.id,b]));
    for(const b of rows)all.set(service(b)+":"+b.id,b);
    if(all.size>6000)throw Error();
    saveTaste({list:Array.from(all.values())});message(t.musicTools.loaded+rows.length);
   }catch{message(t.musicTools.invalid)}
 };
 return <section className="settings-card taste-card"><h2>{t.blacklistTitle} · {list.length}</h2>
   <p>{t.musicTools.blockHint}</p>
   <label className="preference"><span>{t.musicTools.newRules}</span><select value={flags.scope} onChange={e=>saveTaste({flags:{...flags,scope:e.target.value as Scope}})}>{choices}</select></label>
   {option("skip",t.musicTools.skip)}
   {option("hideFeed",t.musicTools.recommendations)}
   {option("hideLists",t.musicTools.lists)}
   {option("dim",t.musicTools.fade)}
   {option("toast",t.musicTools.notify)}
   <div className="taste-tools">
    <input type="search" value={query} placeholder={t.musicTools.filter} onChange={e=>search(e.target.value)}/>
    <select aria-label={t.musicTools.artist} value={artist} onChange={e=>byArtist(e.target.value)}><option value="">{t.musicTools.allArtists}</option>{Array.from(new Set(list.map(b=>credits(b).artist))).sort().map(v=><option key={v}>{v}</option>)}</select>
    <select aria-label={t.musicTools.service} value={source} onChange={e=>bySource(e.target.value)}><option value="">{t.musicTools.allServices}</option>{Array.from(new Set(list.map(service))).map(v=><option key={v}>{v}</option>)}</select>
    <button className="s-btn" onClick={()=>sort(!asc)}>{asc?t.musicTools.old:t.musicTools.fresh}</button>
   </div>
   {items.length===0&&<p>{list.length?t.musicTools.nothing:t.musicTools.first}</p>}
   {items.map(b=><div className="block-track" key={service(b)+b.id}><span className="block-art">{b.artworkUrl&&<img loading="lazy" src={artwork(b.artworkUrl,"large")??undefined} alt=""/>}</span>
    <div><strong>{b.title}</strong><p>{b.artist} · {service(b)} · {new Date(b.added).toLocaleDateString(dateLocale())}</p></div>
    <select aria-label={t.musicTools.scope+b.title} value={b.scope} onChange={e=>saveTaste({list:list.map(v=>v===b?{...v,scope:e.target.value as Scope}:v)})}>{choices}</select>
    <button className="s-btn" onClick={()=>saveTaste({list:list.filter(v=>v!==b)})}>{t.musicTools.remove}</button>
   </div>)}
   <div className="taste-tools">
     <button className="s-btn" onClick={exportList}>{t.musicTools.export}</button>
     <label className="s-btn cursor-pointer">{t.musicTools.import}<input type="file" hidden accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)void add(f);e.target.value=""}}/></label>
     <button className="s-btn" disabled={!list.length} onClick={async()=>{if(await ask(t.musicTools.confirm,t.musicTools.clear,true)){saveTaste({list:[]});search("");byArtist("");bySource("");message("")}}}>{t.musicTools.clearList}</button>
   </div><p role="status">{note}</p>
 </section>
}
