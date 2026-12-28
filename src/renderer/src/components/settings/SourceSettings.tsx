import {useT} from "@/i18n";
import {useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import type {SourceInfo,SourceOptions,Provider} from "@shared/types";
import {call} from "@/lib/sky";
import {Toggle} from "./Controls";

export const names:Record<Provider,string>={
  community:"Community",lrclib:"LRCLIB",unison:"Unison",betterlyrics:"Better Lyrics",
  paxsenix:"Paxsenix B",deezer:"Deezer",netease:"NetEase",qq:"QQ Music",kugou:"Kugou"
};
export function useSources(){
  return useQuery({queryKey:["lyric-options"],queryFn:()=>call("lyrics:options"),staleTime:0,retry:false});
}

export function SourceSettings(){
  const t=useT();
  const {data,error,refetch}=useSources();
  const client=useQueryClient();
  const drag=useRef<Provider|null>(null);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [key,setKey]=useState("");
  const [ua,setUa]=useState("");
  if(!data)return <p>{error?t.musicTools.readError:t.musicTools.loading}</p>;
  const {automatic,order,only,off,approved,hasKey,status}=data;
  const locked=(id:Provider)=>!approved&&["netease","qq","deezer","kugou"].includes(id);
  async function save(change?:Partial<SourceOptions>,token?:string,clientName?:string){
    if(busy)return;
    setBusy(true);
    try{
      if(change){
        const next=await call("lyrics:options",{automatic,order,only,off,...change},token,clientName);
        client.setQueryData<SourceInfo>(["lyric-options"],next);
        setNotice(t.musicTools.saved);
        if(token!==undefined)setKey("");
        if(clientName!==undefined)setUa("");
      }else{
        await call("lyrics:clear");
        setNotice(t.musicTools.cleared);
      }
      await client.resetQueries({queryKey:["lyrics"]});
    }catch{setNotice(t.musicTools.failed)}
    finally{setBusy(false)}
  }
  function move(id:Provider,to:number){
    if(to<0||to>=order.length||id===order[to])return;
    const updated=order.filter(v=>v!==id);
    updated.splice(to,0,id);
    void save({order:updated});
  }
  return <section className="settings-card taste-card">
    <h2>{t.musicTools.title}</h2>
    <p>{t.musicTools.info}</p>
    <div className="preference"><span>{t.musicTools.auto}</span>
      <Toggle label={t.musicTools.auto} on={automatic!==false} onChange={automatic=>void save({automatic})}/>
    </div>
    <label className="preference"><span>{t.musicTools.source}</span>
      <select value={only} disabled={busy||automatic===false} onChange={e=>void save({only:e.target.value as SourceOptions["only"]})}>
      <option value="auto">{t.musicTools.enabled}</option>
      {order.filter(id=>!off.includes(id)&&!locked(id)).map(id=><option key={id} value={id}>{id==="community"?t.musicTools.group:names[id]}</option>)}
      </select>
    </label>
    {order.map((id,i)=><div className="source-line" key={id} draggable={!busy} data-id={id}
      onDragStart={e=>{drag.current=id;e.dataTransfer.setData("text/plain",id)}}
      onDragOver={e=>e.preventDefault()} onDragEnd={()=>drag.current=null}
      onDrop={e=>{e.preventDefault();if(drag.current)move(drag.current,i);drag.current=null}}>
      <span aria-hidden="true" className="cursor-grab text-muted">⠿ {i+1}</span>
      <div><strong>{id==="community"?t.musicTools.group:names[id]}</strong><p>{t.musicTools.status[["Нужно одобрение Paxsenix","Нужен ключ для этого запроса","Доступ ограничен","Лимит запросов","Сервис занят","Нет совпадения","На связи","Нет ответа"].indexOf(status[id]??"")]||(off.includes(id)?t.musicTools.off:t.musicTools.waiting)}
      {id==="paxsenix"?" · Apple Music":locked(id)?"":" · "+(id==="betterlyrics"&&!hasKey?t.musicTools.cache:id==="community"?t.musicTools.community:id==="lrclib"||id==="unison"||id==="betterlyrics"?t.musicTools.direct:t.musicTools.via)}</p></div>
      <button type="button" className="s-btn" disabled={busy||!i} aria-label={t.musicTools.up+names[id]} onClick={()=>move(id,i-1)}>↑</button>
      <button type="button" className="s-btn" disabled={busy||i===order.length-1} aria-label={t.musicTools.down+names[id]} onClick={()=>move(id,i+1)}>↓</button>
      {locked(id)?<span className="text-xs text-muted">{t.musicTools.locked}</span>:<Toggle label={id==="community"?t.musicTools.group:names[id]} on={!off.includes(id)} onChange={on=>void save({off:on?off.filter(v=>v!==id):[...off,id],only:!on&&only===id?"auto":only})}/>}
    </div>)}
    <details className="mt-4"><summary className="cursor-pointer">{t.musicTools.access}</summary>
      <p>{t.musicTools.vault}</p>
      {([[t.musicTools.key,key,setKey,hasKey],[t.musicTools.approved,ua,setUa,approved]] as const).map(([label,value,set,stored],i)=>
        <div className="taste-tools" key={label}>
        <input aria-label={label} type="password" autoComplete="off" className="flex-1" placeholder={stored?label+t.musicTools.stored:label} value={value} onChange={e=>set(e.target.value)}/>
        <button type="button" className="s-btn" disabled={!value||busy} onClick={()=>void (i?save({},undefined,value):save({},value))}>{t.musicTools.save}</button>
        {stored&&<button type="button" className="s-btn" onClick={()=>void(i?save({only:"auto"},undefined,""):save({},""))}>{t.musicTools.delete}</button>}
        </div>)}
    </details>
    <div className="taste-tools">
      <button type="button" className="s-btn" disabled={busy} onClick={()=>void save()}>{t.musicTools.clearLyrics}</button>
      <button type="button" className="s-btn" onClick={()=>void refetch()}>{t.musicTools.refresh}</button>
      <span role="status">{notice}</span>
    </div>
  </section>
}