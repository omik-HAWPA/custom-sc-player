import type { MouseEvent } from "react";
import { useSettings } from "@/state/settings";

/** Use the system click count. Native keyboard activations have detail zero.
 * Never replay a second click or let an embedded action activate its row. */
export function songClick(play:()=>void){
  return (event:MouseEvent<HTMLElement>)=>{
    const action=event.target instanceof Element?event.target.closest('button,a,input,select,[role="button"],[role="menuitem"]'):null;
    if(event.defaultPrevented||event.button!==0||action&&action!==event.currentTarget&&event.currentTarget.contains(action))return;
    if(event.detail===0||event.detail===(useSettings.getState().prefs.doubleClickTrack?2:1))play();
  };
}
