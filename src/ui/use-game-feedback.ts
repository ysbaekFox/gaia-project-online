import {useEffect,useRef,useState} from 'react';
import type {RefObject} from 'react';
import type {GameState} from '../game/setup.ts';
import {gameFeedback} from './game-feedback.ts';
import {playSound,soundEnabled as savedSoundEnabled,unlockSound,stopSound} from './sound.ts';
export function useGameFeedback(game:GameState|null,root:RefObject<HTMLElement|null>,localPlayer?:string){
 const previous=useRef(game),cleanup=useRef<()=>void>(()=>{});
 const [soundEnabled,setSoundEnabled]=useState(savedSoundEnabled);
 function toggleSound(){
  const enabled=!soundEnabled;setSoundEnabled(enabled);try{localStorage.setItem('gaia:sound',enabled?'on':'off');}catch{}
  if(enabled){unlockSound();}else stopSound();
 }
 useEffect(()=>{
  if(!soundEnabled)return;
  const enable=()=>unlockSound();document.addEventListener('pointerdown',enable);document.addEventListener('keydown',enable);
  return()=>{document.removeEventListener('pointerdown',enable);document.removeEventListener('keydown',enable);};
 },[soundEnabled]);
 useEffect(()=>{
  const feedback=gameFeedback(previous.current,game);previous.current=game;
  if(!feedback||document.hidden||!root.current)return;
  cleanup.current();const animations:Animation[]=[],marked:Element[]=[];
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function flash(selector:string,frames:Keyframe[],delta?:number){
   root.current!.querySelectorAll(selector).forEach(node=>{
    node.setAttribute('data-feedback-active','true');marked.push(node);
    if(delta!==undefined)node.setAttribute('data-feedback-delta',`${delta>0?'+':''}${delta}`);
    if(!reduce&&typeof node.animate==='function'){try{animations.push(node.animate(frames,{duration:1650,easing:'ease-in-out'}));}catch{/* Keep the static highlight on older browsers. */}}
   });
  }
  const glow=[{filter:'brightness(1)'},{filter:'brightness(1.7)',offset:.25},{filter:'brightness(1.7)',offset:.6},{filter:'brightness(1)'}];
  if(feedback.turnPlayer)flash(`[data-player="${feedback.turnPlayer}"]`,[{boxShadow:'0 0 0 0 transparent'},{boxShadow:'0 0 0 4px #c4f6e0, 0 0 26px #91dfb4',offset:.25},{boxShadow:'0 0 0 4px #c4f6e0, 0 0 26px #91dfb4',offset:.6},{boxShadow:'0 0 0 0 transparent'}]);
  for(const id of feedback.actors)flash(`[data-player="${id}"] .player-last-action`,glow);
  for(const change of feedback.resources)flash(change.resource==='vp'?`[data-player="${change.playerId}"] .player-vp`:`[data-player="${change.playerId}"] [data-resource="${change.resource}"] .resource-values b`,glow,change.delta);
  for(const change of feedback.power)flash(`[data-player="${change.playerId}"] [data-power-zone="${change.zone}"] b, [data-player="${change.playerId}"] [data-power-zone="${change.zone}"] .brainstone`,glow);
  for(const change of feedback.research)flash(`[data-research-player="${change.playerId}"][data-track="${change.track}"]`,glow);
  for(const pos of feedback.positions)flash(`.hex[data-q="${pos.q}"][data-r="${pos.r}"]`,[{fill:'#fff9bc',fillOpacity:.65,stroke:'#ffe89b',strokeWidth:'6px'},{fill:'#fff9bc',fillOpacity:.45,stroke:'#ffe89b',strokeWidth:'6px',offset:.55},{fill:'transparent',fillOpacity:0,stroke:'#ffe89b',strokeWidth:'2px'}]);
  if(soundEnabled)playSound(feedback.sound);
  const clear=()=>{animations.forEach(a=>a.cancel());marked.forEach(node=>{node.removeAttribute('data-feedback-active');node.removeAttribute('data-feedback-delta');});};
  const timer=setTimeout(clear,1650);cleanup.current=()=>{clearTimeout(timer);clear();};
 },[game,root,localPlayer,soundEnabled]);
 useEffect(()=>()=>{cleanup.current();},[]);
 return {soundEnabled,toggleSound};
}
