import {useLayoutEffect} from 'react';
import type {RefObject} from 'react';
/** Align the cards themselves (not the booster selector) with the visible board. */
export function useBoardAlignedPlayers(root:RefObject<HTMLElement|null>,enabled:boolean){
 function align(){
  const layout=root.current?.querySelector<HTMLElement>('.game-layout');
  const workspace=layout?.querySelector<HTMLElement>('.board-workspace');
  const players=layout?.querySelector<HTMLElement>('.players');
  const strip=players?.querySelector<HTMLElement>('.player-strip');
  const board=workspace?.querySelector<HTMLElement>('.board-surface > [role="tabpanel"]:not([hidden])');
  if(!layout||!workspace||!players||!strip||!board)return;
  const offset=window.matchMedia('(max-width:760px)').matches?0:
   board.getBoundingClientRect().top-workspace.getBoundingClientRect().top-(strip.getBoundingClientRect().top-players.getBoundingClientRect().top);
  layout.style.setProperty('--board-player-offset',`${offset}px`);
 }
 useLayoutEffect(()=>{if(enabled)align();});
 useLayoutEffect(()=>{
  if(!enabled||!root.current)return;
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(align);
  for(const selector of ['.board-tabs','.stable-controls','.players','.board-workspace']){
   const element=root.current.querySelector(selector);if(element)observer?.observe(element);
  }
  window.addEventListener('resize',align);align();
  return()=>{observer?.disconnect();window.removeEventListener('resize',align);};
 },[enabled,root]);
}
