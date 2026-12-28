import {app,net} from "electron";
import {join} from "node:path";
import {JsonFile} from "./store/json-file";
import type {Lyrics, LyricRequest, Provider,SourceInfo,SourceOptions,SyncedLine} from "@shared/types";
import {clean,norm} from "../shared/taste";

export const providers:Provider[]=["community","betterlyrics","unison","lrclib","paxsenix","deezer","netease","qq","kugou"];
const restricted=providers.slice(5);
const status:SourceInfo["status"]={};
type Options=SourceOptions & {secret?:string; client?:string};
let store:JsonFile<Options>|undefined;
const prefs=()=>store??=new JsonFile<Options>(join(app.getPath("userData"),"lyric-sources.json"),{automatic:true,order:providers,off:restricted,only:"auto"});
type Vault={seal:(s:string)=>string;open:(s:string)=>string};
let vault:Vault|undefined;
export function credentials(v:Vault){vault=v}
function read(secret:string|undefined){
  try{return secret?vault?.open(secret):undefined}catch{return undefined}
}
export const betterKey=()=>read(prefs().get().secret)||process.env.SC_BETTERLYRICS_KEY;
const authorized=()=>read(prefs().get().client)||process.env.SC_LYRICS_APPROVED_UA;
export const canUse=(p:Provider)=>!restricted.includes(p)||!!authorized();
export function options(change?:SourceOptions,key?:string,client?:string):SourceInfo{
  const file=prefs();
  if(change){
    const unique=(list:Provider[])=>Array.from(new Set(list.filter(p=>providers.includes(p))));
    const save=(value?:string)=>{
      if(!value?.trim())return "";
      if(!vault||value.length>512||/[^\x20-\x7e]/.test(value))throw Error("Некорректный ключ");
      return vault.seal(value.trim());
    };
    file.patch({automatic:change.automatic!==false,order:unique([...change.order,...providers]),off:unique(change.off),only:change.only!=="auto"&&providers.includes(change.only)?change.only:"auto",
      ...(key!==undefined?{secret:save(key)}:{}),...(client!==undefined?{client:save(client)}:{})});
    if(key!==undefined)delete status.betterlyrics;
    if(client!==undefined)for(const p of restricted)delete status[p];
    file.flush();
  }
  const {order,off,only,automatic}=file.get();
  const state={...status};
  for(const id of restricted)if(!canUse(id))state[id]="Нужно одобрение Paxsenix";
  return {automatic,order,off,only,status:state,hasKey:!!betterKey(),approved:!!authorized()};
}
export function report(id:Provider,code:number){
  status[id]=code===401?"Нужен ключ для этого запроса":code===403?"Доступ ограничен":code===429?"Лимит запросов":
  code===503?"Сервис занят":code===404||code===422?"Нет совпадения":code>=200&&code<300?"На связи":"Нет ответа";
}

type Song={artist:string;title:string;album:string;durationMs:number};
export type Result={lyric:Lyrics;album:string;durationMs:number};
const artists=(s:string)=>s.split(/\s*(?:,|&|;|\bfeat\.?|\bft\.?|\bfeaturing\b|\s+x\s+)\s*/i).map(norm).filter(Boolean);
const version=(s:string)=>s.match(/\b(?:slowed|sped[\s-]*up|nightcore|remix|edit|extended)\b/i)?.[0].toLowerCase().replace(/[\s-]/g,"")||"";
const base=(s:string)=>norm(clean(s));
export function compare(q:LyricRequest,v:{title:string;artist:string}[],song:Song){
  let match=0;
  let same=false;
  for(const want of v){
    const artist=artists(want.artist).some(a=>artists(song.artist).includes(a));
    const exact=norm(want.title)===norm(song.title);
    const title=!!base(want.title)&&base(want.title)===base(song.title);
    const related=title||exact;
    same ||= related&&artist;
    const value=(exact?48:title?44:0)+(artist?32:0);
    match=Math.max(match,value);
  }
  const diff=song.durationMs&&q.durationMs?Math.abs(song.durationMs-q.durationMs):Infinity;
  const album=!!q.album&&norm(q.album)===norm(song.album);
  const target=version(q.title), from=version(song.title);
  const scale=song.durationMs?q.durationMs/song.durationMs:0;
  const speed=!from&&!/\b(?:remix|edit|extended)\b/i.test(q.title)&&
    (target==="slowed"&&scale>1.025&&scale<=1.35||["spedup","nightcore"].includes(target)&&scale>=.74&&scale<.975);
  const score=Math.min(100,match+(album?4:0)+(diff<1200?20:diff<4000?16:speed?11:0));
  return {score,same,scale:speed?scale:1,plain:!speed&&(target!==from||diff>4000&&diff!==Infinity)};
}
export function adjust(lyric:Lyrics,fit:ReturnType<typeof compare>):Lyrics{
  if(!lyric.synced?.length)return lyric;
  if(fit.plain)return {...lyric,synced:null,plain:lyric.plain||lyric.synced.map(l=>l.text).join("\n")};
  const {scale}=fit;
  if(scale===1)return lyric;
  return {...lyric,fitted:{scale,shift:0},synced:lyric.synced.map(l=>({...l,t:l.t*scale,
    ...(l.words?{words:l.words.map(w=>({...w,t:w.t*scale,end:w.end*scale}))}:{})}))};
}

function enhanced(raw:string){
  const time=(m:RegExpMatchArray)=>Number(m[1])*60+Number(m[2]);
  const lines:SyncedLine[]=[];
  for(const line of raw.split(/\r?\n/)){
    const start=line.match(/^\[(\d+):(\d+(?:\.\d+)?)\]/);
    if(!start)continue;
    const content=line.slice(start[0].length);
    const tags=[...content.matchAll(/<(\d+):(\d+(?:\.\d+)?)>/g)];
    const text=content.replace(/<[^>]+>/g,"").trim();
    if(!text)continue;
    const words=tags.map((tag,i)=>({text:content.slice(tag.index+tag[0].length,tags[i+1]?.index),
      t:time(tag),end:tags[i+1]?time(tags[i+1]!):time(tag)+.5})).filter(w=>w.text.trim());
    lines.push({text,t:time(start),...(words.length?{words}:{})});
  }
  return lines;
}
type Entry={id?:string|number;trackId?:number;songName?:string;trackName?:string;name?:string;artistName?:string;albumName?:string;collectionName?:string;duration?:number;durationInMillis?:number;trackTimeMillis?:number};
const meta=(r:Entry):Song=>{
  const ms=Number(r.trackTimeMillis||r.durationInMillis||r.duration||0);
  return {title:String(r.songName||r.trackName||r.name||""),artist:String(r.artistName||""),album:String(r.albumName||r.collectionName||""),durationMs:ms>0&&ms<5000?ms*1000:ms};
};
type Reply={track?:Entry;elrc?:string;lrc?:string;plain?:string};
export async function remote(p:Provider,text:string,signal:AbortSignal,manual:boolean){
  if(!canUse(p))return [];
  const root="https://lyrics.paxsenix.org/"+(p==="paxsenix"?"apple-music":p);
  const fetchJson=async<T>(url:string):Promise<T|null>=>{
    const client=restricted.includes(p)?authorized():undefined;
    const response=await net.fetch(url,{headers:{Accept:"application/json","User-Agent":client||"CustomSCPlayer/"+app.getVersion()},redirect:"error",signal});
    report(p,response.status);
    if(!response.ok||Number(response.headers.get("content-length"))>1500000)return null;
    return await response.json() as T;
  };
  const term=encodeURIComponent(text.slice(0,200));
  const rows=p==="deezer"?[{}]:p==="paxsenix"?
    (await fetchJson<{results:Entry[]}>("https://itunes.apple.com/search?entity=song&limit=5&term="+term))?.results:
    await fetchJson<Entry[]>(root+"/search?q="+term);
  const results:Result[]=[];
  if(Array.isArray(rows))for(const item of rows.slice(0,manual?3:2) as Entry[]){
    const id=item.trackId||item.id;
    if(!id&&p!=="deezer")continue;
    const response=await fetchJson<Reply>(root+"/lyrics?"+(id?"id="+encodeURIComponent(id):"q="+term));
    if(!response){if(status[p]!=="Нет совпадения")break;continue}
    const info=meta({...item,...response.track});
    if(!info.title||!info.artist)continue;
    const timed=enhanced(response.elrc||response.lrc||"");
    const plain=response.plain?.trim()||timed.map(l=>l.text).join("\n");
    if(!plain||plain.length>70000)continue;
    results.push({...info,lyric:{artist:info.artist,title:info.title,id:Number.isSafeInteger(Number(id))?Number(id):0,source:p,
      plain,synced:timed.length?timed:null,instrumental:false}});
  }
  return results;
}