import type {Values} from "@/design/model";

// Grid sampled from the supplied 34×20 reference, indexed so the transparent
// outline, tail, feet and face remain pixel-aligned at every display scale.
const ink=["#080609","#999999","#ffcd8d","#ff99ee","#ff47ad","#fff","#ff9999"];
const pastry=[
"...XXXXXXXXXXXXXXXXX..",
"..XBBBBBBBBBBBBBBBBBX.",
".XBBPPPPPPPPPPPPPPPBBX",
".XBPPPPPPPDPPDPPPPPPBX",
".XBPPDPPPPPPPPPPPPPPBX",
".XBPPPPPPPPPPPPPPDPPBX",
".XBPPPPPPPPPPPPPPPPPBX",
".XBPPPPPPDPPPPPPPPPPBX",
".XBPPPPPPPPPPPPPPPPPBX",
".XBPPPDPPPPPPPPPPPPPBX",
".XBPPPPPPPDPPPPPPPPPBX",
".XBPDPPPPPPPPPPDPPPPBX",
".XBPPPPPPPPPPPPPPPPPBX",
".XBPPPPPDPPPPPPPPPPPBX",
".XBPPDPPPPPPPPPPPPPPBX",
".XBBPPPPPPPPPPPPPPPBBX",
"..XBBBBBBBBBBBBBBBBBX.",
"...XXXXXXXXXXXXXXXXX.."
];
const head=[
 ".XX.........XX..",
 ".XGX.......XGGX.",
 ".XGGX.....XGGGX.",
 ".XGGGXXXXXGGGGX.",
 ".XGGGGGGGGGGGGX.",
 "XGGGGGGGGGGGGGGX",
 "XGGGWXGGGGGWXGGX",
 "XGGGXXGGGXGXXGGX",
 "XCCGGGGGGGGGGCCX",
 "XCCGGXGGXGGXGCCX",
 ".XGGGXXXXXXXGGX.",
 "..XGGGGGGGGGGX..",
 "...XXXXXXXXXX..."
];
const tails=[
 ["XXXX....","XGGXX...","XXGGXX..",".XGGGXXX","..XXGGGX","...XXXGX","......XX"],
 ["........",".XX.....","XGGXXXXX","XXGGGGGX","..XXXXXX"],
 [".....XXX","...XXGGX",".XXGGGXX","XGGGXX..","XXXX...."]
];
const frames=new Map<number,HTMLCanvasElement>();
function sprite(frame:number){
 const cached=frames.get(frame);
 if(cached)return cached;
 const tile=document.createElement("canvas");
 tile.width=34;tile.height=20;
 const ctx=tile.getContext("2d")!;
 function grid(rows:string[],x:number,y:number){
   rows.forEach((s,j)=>Array.from(s).forEach((px,i)=>{
     if(px===".")return;
     ctx.fillStyle=ink["XGBPDWC".indexOf(px)]!;
     ctx.fillRect(x+i,y+j,1,1);
   }));
 }
 const step=[0,1,2,2,1,0][frame]!;
 grid(tails[step]!,0,[6,8,10][step]!);
 const swing=[0,1,1,0,-1,-1][frame]!;
 for(const [i,x] of [4,10,21,26].entries()) {
   const d=(i%2===0?swing:-swing);
   grid([".XXX.","XGGGX","XGGGX","XXXX."],x+d,16-(i%2===0&&d===0?1:0));
 }
 grid(pastry,6,0);grid(head,18,5);
 frames.set(frame,tile);
 return tile;
}
const colors=[[255,6,4],[255,144,0],[255,247,0],[64,245,0],[0,182,242],[91,42,255]];

export function drawSeek(ctx:CanvasRenderingContext2D,w:number,h:number,x:number,dpr:number,glow:string,opt:Values["timeline"],clock:number){
 if(opt.style!=="cat"){
  const radius=Math.min(2*dpr,h/2),mid=h/2;
  for(const [width,color] of [[w,"#c1c8da73"],[x,glow]] as const)if(width>0){
    ctx.beginPath();ctx.roundRect(0,mid-radius,width,2*radius,radius);ctx.fillStyle=color;ctx.fill();
  }
  const r=Math.min(w/2,h/2,5*dpr);
  ctx.beginPath();ctx.arc(Math.max(r,Math.min(w-r,x)),mid,r,0,Math.PI*2);ctx.fillStyle="#fff";ctx.fill();
  return;
 }
 const beat=Math.floor(clock*opt.speed/11000)%6;
 const waves=Math.floor(clock*opt.waves/7500);
 const height=Math.min(Math.round(opt.size*dpr),Math.floor(w*20/34),h);
 const width=Math.min(w,Math.round(height*34/20));
 const left=Math.round((w-width)*x/w);
 const dy=Math.round(height*.055*opt.bob/100*[0,1,1,0,-1,-1][beat]!);
 const top=Math.max(0,Math.min(h-height,Math.round((h-height)/2)+dy));
 const sw=Math.max(2,Math.round(height*3/20));
 const end=left+Math.round(7.5*width/34);
 if(opt.trail&&x>0){
   const band=Math.min(h-2* Math.ceil(height*.05),Math.round(height*.53*opt.thickness/100));
   ctx.globalAlpha=opt.opacity/100;
   for(let k=0;k<6;k++){
     ctx.fillStyle="rgb("+colors[k]!.map(c=>Math.min(255,Math.round(c*opt.brightness/100))).join(",")+")";
     const a=Math.round(band*k/6),b=Math.round(band*(k+1)/6);
     for(let i=0;i<end;i+=sw){
       const wave=[0,-1,0,1][(Math.round(i/sw)+waves)%4]!;
       const y=Math.round((h-band)/2+wave*height*.045);
       ctx.fillRect(i,y+a,Math.min(sw,end-i),b-a);
     }
   }
   ctx.globalAlpha=1;
 }else if(!opt.trail&&x>0){
   ctx.fillStyle=glow;ctx.beginPath();ctx.roundRect(0,Math.round((h-5*dpr)/2),x,5*dpr,4*dpr);ctx.fill();
 }
 ctx.imageSmoothingEnabled=false;
 ctx.drawImage(sprite(beat),left,top,width,height);
}
