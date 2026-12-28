import type {Track} from "./types";

export type Identity = Pick<Track,"title"|"artist"|"durationMs"|"id"|"artworkUrl"|"isrc"|"origin"|"credit">;
export type Scope="upload"|"duplicates"|"versions"|"artist";
export type Block = Identity & {scope: Scope; added: number};
export const service=(t:Identity)=>t.origin || (t.id>=9000000000000000?"Локальный файл":"SoundCloud");
const abc="абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
const latin="a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch - y - e yu ya".split(" ");
export function norm(s:string) {
  return s.toLowerCase().replace(/[а-яё]/g,c=>latin[abc.indexOf(c)]??c).normalize("NFKD")
    .replace(/\p{M}/gu,"").replace(/[^\p{L}\d]+/gu," ").trim();
}
export const credits=(t:Identity)=>{
  const split=t.title.split(/\s+[—–-]\s+/);
  const prefixed=split.length>1 && !!clean(split[1]!);
  const a=prefixed ? split[0]! : t.credit || t.artist;
  const title=prefixed ? split.slice(1).join(" - ") : t.title;
  return {artist:a.trim(), title:title.trim()};
};
export function clean(s:string) {
  return s.replace(/[[(][^\])]*(?:slowed|reverb|sped[\s-]*up|nightcore|remix|edit|extended|boosted|official|lyrics?|feat\.?|ft\.?|prod\.?|version|video|audio)[^\])]*[\])]/gi," ")
    .replace(/\b(?:feat|ft|prod)\.?\s+.*$/i," ")
    .replace(/\b(?:ultra\s+slowed|slowed(?:\s*(?:\+|&|and)?\s*reverb)?|reverb|sped[\s-]*up|nightcore|remix|edit|extended|bass\s*boosted|official(?:\s+music)?\s+(?:audio|video)|lyrics?)\b/gi," ")
    .replace(/[^\p{L}\p{N}' ]+/gu," ").replace(/\s+/g," ").trim();
}
export function signature(t:Identity) {
  const c=credits(t);
  const artist=norm(c.artist.replace(/\s+(?:feat\.?|ft\.?)\s+.*/i,""));
  const version=norm(c.title.replace(/\b(?:official(?: music)? (?:audio|video)|lyrics?|hd|hq)\b/gi,""));
  const base=norm(clean(c.title));
  const isrc=(t.isrc??"").replace(/-/g,"").toUpperCase();
  return {artist,version,base,isrc:/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)?isrc:""};
}
export function blockIndex(list:Block[]){
  const ids=new Map<string,Block>(), artists=new Map<string,Block>(), songs=new Map<string,Block[]>(), codes=new Map<string,Block>();
  for(const entry of list){
    const c=signature(entry);
    ids.set(service(entry)+":"+entry.id,entry);
    if(entry.scope==="upload")continue;
    if(entry.scope==="artist"){if(c.artist)artists.set(c.artist,entry);continue}
    if(c.isrc)codes.set(c.isrc,entry);
    if(!c.artist || !c.base || /^(unknown|neizvestnyy ispolnitel|various artists)$/.test(c.artist))continue;
    const k=c.artist+"|"+c.base;
    const bucket=songs.get(k)??[];
    bucket.push(entry);songs.set(k,bucket);
  }
  const memo=new WeakMap<Identity,Block|null>();
  return (t:Identity):Block|null=>{
    if(!list.length)return null;
    if(memo.has(t))return memo.get(t)??null;
    const c=signature(t);
    const match=ids.get(service(t)+":"+t.id)??artists.get(c.artist)??codes.get(c.isrc)??
      songs.get(c.artist+"|"+c.base)?.find(b=> b.scope==="versions" ||
        (c.version===signature(b).version && t.durationMs>0 && b.durationMs>0 && Math.abs(t.durationMs-b.durationMs)<=2500))??null;
    memo.set(t,match);return match;
  };
}

export const weights={strength:85,genre:75,mood:90,bpm:58,energy:92,key:28,tempoGap:16,energyGap:20,random:20,diversity:60,flow:78,memory:4,
 history:true,likes:true,skips:true,recent:true,analysis:true,avoidDisliked:true};
export type Weights=typeof weights;
export const presets:Record<string,Partial<Weights>>={
 balanced:{},vibe:{mood:100,genre:95,energy:96,strength:99,random:7,flow:90},smooth:{flow:100,tempoGap:8,energyGap:10,bpm:85,random:6,memory:6,strength:98},
 energy:{energy:100,bpm:95,energyGap:9,tempoGap:10,genre:38,flow:50},chill:{energy:96,mood:100,energyGap:15,random:16},
 discovery:{genre:46,diversity:100,random:52,likes:false,recent:true,flow:61}
};
export type Analysis={energy:number;bass:number;loud:number;edge:number;bpm?:number;key?:number};
export type Song=Pick<Track,"id"|"artist"|"title"|"genre"|"tags"|"bpm"|"key">;
export type Context={w:Weights;mode:string;liked:number[];recent:number[];skipped:Record<number,number>;audio:Record<number,Analysis>;avoided:string[]};
const clip=(x:number)=>Math.max(0,Math.min(1,x));
export function describe(t:Song,a?:Analysis) {
 const s=norm([t.genre,t.title,...t.tags??[]].join(" "));
 const calm=/ambient|atmospher|dream|chill|soft|calm|lo ?fi|spokoyn|relax|peaceful/.test(s);
 const dark=/dark|sad|melanch|lonely|grust|depress|gloom/.test(s);
 const hard=/hardcore|aggress|brutal|rage|metal|hardstyle|hard phonk|agress|violent|scream/.test(s);
 const phonk=/phonk|fonk/.test(s);
 const genre=phonk?"phonk":/ambient|dreamcore/.test(s)?"ambient":/lo ?fi|chill/.test(s)?"chill":
  /house|techno|electro|edm|trance|synth|drum and bass/.test(s)?"edm":/rap|hip hop|trap/.test(s)?"hiphop":norm(t.genre??"");
 const bpm=Number(t.bpm)||Number(s.match(/\b(\d{2,3})\s*bpm/)?.[1])||a?.bpm||0;
 const est=hard?.96:calm && phonk?.44:/drift/.test(s)?.82:phonk?.65:/ambient/.test(s)?.1:/lo ?fi/.test(s)?.33:calm?.22:dark?.32:genre==="edm"?.67:.5;
 const energy=clip(est*.76+(bpm?clip((bpm-55)/145):est)*.24+(/slowed/.test(s)?-.13:/sped up|nightcore/.test(s)?.14:0));
 const valence=dark?.08:/happy|bright|party|uplift/.test(s)?.94:calm?.56:hard?.25:.5;
 const note=t.key?.trim().toUpperCase().match(/^([A-G])([#B]?)/);
 const key=note?("C D EF G A B".indexOf(note[1]!)+(note[2]==="#"?1:note[2]==="B"?-1:0)+12)%12:a?.key;
 return {id:t.id,artist:norm(t.artist),genre,energy:a?.energy!=null?energy*.52+a.energy*.48:energy,bpm,key,valence,
  bass:a?.bass??(/bass|phonk|trap/.test(s)?.78:.38),edge:a?.edge??(hard?.95:calm?.14:energy),loud:a?.loud??energy,
  vocal:/instrumental|no vocal|ambient/.test(s)?0:/vocal|rap|song|lyrics/.test(s)?1:.5,
  tags:new Set((t.tags??[]).map(norm))};
}
type Profile=ReturnType<typeof describe>;
function distance(a:Profile,b:Profile,w:Weights){
 const diff=Math.abs(a.energy-b.energy), tempo=a.bpm&&b.bpm?Math.abs(a.bpm-b.bpm):0;
 const related=(g:string)=>["ambient","chill"].includes(g)?1:["phonk","edm","hiphop"].includes(g)?2:0;
 const same=a.genre&&a.genre===b.genre;
 const genre=same?0:!a.genre||!b.genre?.35:related(a.genre) && related(a.genre)===related(b.genre)?.36:.88;
 const key=a.key===undefined||b.key===undefined?0:Math.min(Math.abs(a.key-b.key),12-Math.abs(a.key-b.key))/6;
 let overlap=0; for(const tag of a.tags)if(b.tags.has(tag))overlap++;
 const mood=Math.abs(a.valence-b.valence)+.47*Math.abs(a.edge-b.edge)+.17*Math.abs(a.vocal-b.vocal);
 return w.energy*(diff*2.7+Math.max(0,diff-w.energyGap/100)*4+.36*Math.abs(a.loud-b.loud)+.35*Math.abs(a.bass-b.bass))+
  w.mood*mood+w.bpm*(tempo/80+Math.max(0,tempo-w.tempoGap)/45)+w.key*key*.55+
  w.genre*genre*(1-Math.min(.6,overlap*.2))*.63+w.flow*genre*diff;
}
/** Recalculate a moving window, with a randomized choice among near matches. */
export function order(songs:Song[],previous:Song[],ctx:Context,rng=Math.random){
 const {w}=ctx,liked=new Set(ctx.liked),recent=new Map(ctx.recent.map((id,i)=>[id,i])),avoid=new Set(ctx.avoided);
 const profile=(s:Song)=>describe(s,ctx.audio[s.id]);
 const pool=songs.map((s,i)=>({...profile(s),i})), history=previous.slice(-w.memory).map(profile);
 const out:number[]=[];
 // A bounded lookahead is refilled after each song. Preserve the remaining list.
 while(pool.length && out.length<36){
   let best=Infinity,index=0;
   for(let j=0;j<pool.length;j++){
    const p=pool[j]!;
    let sum=0,total=0;
    for(let i=0;i<history.length;i++){
      const h=history[history.length-1-i]!,weight=i===0?1:.32/(i+1);
      total+=weight;sum+=weight*(distance(h,p,w)+(p.artist && h.artist===p.artist?w.diversity*1.25:0)+(h.id===p.id?500:0));
    }
    const age=recent.get(p.id);
    const score=(sum/Math.max(1,total)+(ctx.mode==="chill"?p.energy*105:0))*w.strength/100+
      (w.history&&age!==undefined?Math.max(0,44-age):0)+(w.recent&&age!==undefined&&age<12?2000:0)+
      (w.skips?Math.min(120,(ctx.skipped[p.id]||0)*22):0)-(w.likes&&liked.has(p.id)?16:0)+
      (w.avoidDisliked&&avoid.has(p.artist)?48:0)+rng()*(w.random*1.6+100-w.strength);
    if(score<best){best=score;index=j}
   }
   const next=pool.splice(index,1)[0]!;out.push(next.i);history.push(next);if(history.length>w.memory)history.shift();
 }
 return out.concat(pool.map(p=>p.i));
}
