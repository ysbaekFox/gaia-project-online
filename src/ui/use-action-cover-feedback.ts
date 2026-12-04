import {useEffect,useRef} from 'react';
import type {RefObject} from 'react';
import type {GameState} from '../game/setup.ts';
/** Covers are rendered from the displayed draft, so animate on that same transition. */
export function useActionCoverFeedback(game:GameState|null,root:RefObject<HTMLElement|null>){
 const previous=useRef(game);
 const cleanup=useRef(()=>{});
 useEffect(()=>{
  const before=previous.current;previous.current=game;
  if(!before||!game||!root.current||document.hidden||JSON.stringify(before.map)!==JSON.stringify(game.map))return;
  const ids=game.main.used.filter(id=>!before.main.used.includes(id));
  if(!ids.length)return;
  cleanup.current();
  const marked:Element[]=[],animations:Animation[]=[];
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function animate(selector:string,frames:Keyframe[]){
   root.current!.querySelectorAll(selector).forEach(node=>{
    marked.push(node);node.setAttribute('data-feedback-active','true');
    if(!reduce&&typeof node.animate==='function')animations.push(node.animate(frames,{duration:1650,easing:'ease-in-out'}));
   });
  }
  for(const id of ids){
   animate(`[data-technology-action="${CSS.escape(id)}"] .owned-technology-image`,[
    {filter:'brightness(1)',transform:'scale(1)'},
    {filter:'brightness(1.8) drop-shadow(0 0 7px #ffe3a0)',transform:'scale(1.12)',offset:.2},
    {filter:'brightness(1.4) drop-shadow(0 0 4px #ffe3a0)',transform:'scale(1.05)',offset:.55},
    {filter:'brightness(1)',transform:'scale(1)'}
   ]);
   // Individual translate preserves the booster's existing centering transform.
   animate(`[data-action-cover="${CSS.escape(id)}"]`,[
    {opacity:0,translate:'0 -18px',filter:'brightness(1.6)'},
    {opacity:1,translate:'0 2px',filter:'brightness(1.25)',offset:.35},
    {opacity:1,translate:'0 0',filter:'brightness(1)',offset:.5},
    {opacity:1,translate:'0 0',filter:'brightness(1)'}
   ]);
  }
  const clear=()=>{animations.forEach(a=>a.cancel());marked.forEach(node=>node.removeAttribute('data-feedback-active'));};
  const timer=setTimeout(clear,1650);cleanup.current=()=>{clearTimeout(timer);clear();};
 },[game,root]);
 useEffect(()=>()=>cleanup.current(),[]);
}
