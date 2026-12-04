import {useEffect} from 'react';
import {preventPagePan} from './page-scroll.ts';
import type {HorizontalScroller} from './page-scroll.ts';
/** Root overflow rules do not consistently stop desktop trackpad overscroll. */
export function usePageScrollBoundary(){
 useEffect(()=>{
  function wheel(event:WheelEvent){
   if(!preventPagePan(event,[]))return;
   const ancestors:HorizontalScroller[]=[];
   let node=event.target instanceof Element?event.target:null;
   while(node&&node!==document.body&&node!==document.documentElement){
    if(node.scrollWidth>node.clientWidth+1){
     ancestors.push({overflowX:getComputedStyle(node).overflowX,scrollLeft:node.scrollLeft,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth});
    }
    node=node.parentElement;
   }
   if(preventPagePan(event,ancestors)&&event.cancelable)event.preventDefault();
  }
  document.addEventListener('wheel',wheel,{passive:false});
  return()=>document.removeEventListener('wheel',wheel);
 },[]);
}
