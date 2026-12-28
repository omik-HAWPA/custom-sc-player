import type {Track} from "@shared/types";
import {useTaste,dislike,useBlocked,saveTaste} from "@/state/taste";
import {player} from "@/state/player";
import {useT} from "@/i18n";
import Icon from "@/components/ui/Icon";

export function Dislike({track}:{track:Track}) {
 const t=useT(), active=useBlocked(track),title=active?t.unblockSong:t.dislikeSong;
 return <button className="sc-dislike" type="button" aria-pressed={!!active} title={title} aria-label={title+" · "+track.title}
  onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();dislike(track)}}>
   <Icon name="dislike" size={16}/>
 </button>
}
export function Mix({disabled=false}:{disabled?:boolean}){
 const t=useT(), mode=useTaste(s=>s.mode);
 const label=mode==="smart"?t.smartShuffle:mode==="random"?t.normalShuffle:t.noShuffle;
 return <button className={"sc-mix "+mode} data-mix={mode} type="button" title={label} aria-label={label} disabled={disabled}
   aria-pressed={mode!=="off"} onClick={()=>player.toggleShuffle()}>
   <Icon name="shuffle" size={16}/>{mode==="smart"&&<svg className="smart-spark" viewBox="0 0 18 18" aria-hidden="true"><path fill="currentColor" d="M6 0 7.7 5 13 7 7.7 8.6 6 14 4.4 8.6 0 7 4.4 5ZM14 9 15 12 18 13 15 14 14 17 13 14 10 13 13 12Z"/></svg>}
 </button>
}
export function DislikeNotice(){
 const undo=useTaste(s=>s.undo),error=useTaste(s=>s.error),t=useT();
 if(!undo&&!error)return null;
 return <div role="status" className="s-pop taste-toast"><span>{error||t.dislikeNotice}</span>
 <button type="button" className="s-btn" onClick={()=>error?useTaste.setState({error:""}):saveTaste({list:useTaste.getState().list.filter(v=>v!==undo)})}>{error?t.close:t.tasteUndo}</button></div>
}
