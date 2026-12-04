import {useLayoutEffect,useRef} from 'react';
import type {ReactNode} from 'react';
import {controlScrollTarget} from './ui/control-scroll.ts';
/** Natural panel height; compensate both expansion and collapse before painting. */
export function StableControls({children}:{children:ReactNode}){
 const panel=useRef<HTMLDivElement>(null),previous=useRef<{bottom:number;width:number}|null>(null);
 function measure(){
  if(!panel.current)return;
  const box=panel.current.getBoundingClientRect();if(!box.width)return;
  const next={bottom:box.bottom+window.scrollY,width:box.width};
  if(previous.current){
   const top=controlScrollTarget(previous.current,next,window.scrollY,window.innerHeight);
   if(top!==window.scrollY)window.scrollTo({top,behavior:'instant'});
  }
  previous.current=next;
 }
 useLayoutEffect(()=>{measure();});
 useLayoutEffect(()=>{
  if(!panel.current||typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(measure);observer.observe(panel.current);return()=>observer.disconnect();
 },[]);
 return <div className="phase-controls stable-controls" ref={panel}><div className="stable-controls-content">{children}</div></div>;
}
