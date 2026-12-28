import test from "node:test";
import assert from "node:assert/strict";
import {order,describe,weights,blockIndex,presets,signature,type Block,type Context,type Scope} from "./taste.ts";

const t={artist:"Маяк",title:"Огни",durationMs:120000,id:111,artworkUrl:null};
function block(scope:Scope):Block{return {...t,scope,added:123,origin:"SoundCloud"}}
test("a dislike survives serialization, respects upload identity and strict duplicates",()=>{
 const single=blockIndex([block("upload")]);
 assert.ok(single(t));
 assert.equal(single({...t,origin:"Другой сервис"}),null);
 assert.equal(single({...t,id:12}),null);
 const match=blockIndex(JSON.parse(JSON.stringify([block("duplicates")])));
 assert.ok(match({...t,artist:"Mayak",title:"Ogni (Official Video)",origin:"Apple Music",id:12,durationMs:122000}));
 assert.ok(match({...t,artist:"Uploader",title:"Маяк - Огни",id:14}));
 assert.equal(match({...t,artist:"Другой",id:13}),null);
 assert.equal(match({...t,id:13,durationMs:133000}),null);
 assert.equal(match({...t,id:13,title:"Огни (Remix)"}),null);
 assert.equal(match({...t,id:13,durationMs:0}),null);
 assert.equal(match({...t,id:13,title:"Огни города"}),null);
});
test("ISRC, version and artist rules act independently",()=>{
 const coded=blockIndex([{...block("duplicates"),isrc:"US-ABC-22-00011"}]);
 const other={...t,id:14,artist:"Свет",title:"Искры"};
 assert.ok(coded({...other,isrc:"usabc2200011"}));
 assert.equal(coded({...other,isrc:"usabc2200012"}),null);
 const versions=blockIndex([block("versions")]);
 for(const title of ["Огни [slowed + reverb]","Огни - Sped Up","Огни (Nightcore Remix)","Огни (Extended Edit)"]){
   assert.ok(versions({...t,id:12,durationMs:158000,title}),title);
 }
 assert.equal(versions({...other,title:t.title}),null);
 const artist=blockIndex([block("artist")]);
 assert.ok(artist({...t,id:15,title:"Искры"}));
 assert.equal(artist(other),null);
 assert.equal(signature({...t,title:"Огни - slowed"}).artist,"mayak");
});
const song=(id:number,genre:string)=>({id,genre,title:"Track "+id,artist:"Artist "+id});
const sample=["Ambient","Chill","Lo-Fi","Atmospheric Phonk","Phonk","Aggressive Phonk"].map((g,i)=>song(i,g));
const ctx:Context={w:weights,mode:"balanced",liked:[],recent:[],skipped:{},audio:{},avoided:[]};
test("smart shuffle builds a gradient in both directions and keeps every candidate",()=>{
 for(const profile of Object.keys(presets)){
   const pool=sample.slice(1).reverse();
   const sequence=order(pool,[sample[0]!],{...ctx,w:{...weights,...presets[profile]},mode:profile},()=>.5).map(i=>pool[i]!.id);
   assert.deepEqual(sequence,[1,2,3,4,5],profile);
 }
 assert.equal(order(sample.slice(0,-1),[sample[5]!],ctx)[0],4);
 const large=Array.from({length:800},(_,i)=>song(i,""));
 const ids=order(large,[sample[1]!],ctx);
 assert.equal(ids.length,800);
 assert.equal(new Set(ids).size,800);
});
test("audio, tempo, recent history and skip feedback affect the order",()=>{
 const prev=song(9,"Techno"),pool=[song(1,"Techno"),song(2,"Techno")];
 const rank=(changes:Partial<Context>)=>order(pool,[prev],{...ctx,...changes},()=>0)[0];
 assert.equal(rank({recent:[1]}),1);
 assert.equal(rank({liked:[2]}),1);
 assert.equal(rank({skipped:{1:4}}),1);
 const quiet={energy:.2,bass:.2,loud:.2,edge:.3,bpm:89};
 assert.equal(rank({audio:{9:quiet,1:{energy:.99,bass:.8,edge:.94,loud:.99,bpm:170},2:quiet}}),1);
 assert.equal(order([{...pool[0]!,artist:prev.artist},pool[1]!],[prev],ctx,()=>0)[0],1);
 assert.equal(describe({...prev,key:"F#"}).key,6);
 assert.ok(Number.isFinite(describe(song(12,"")).energy));
});