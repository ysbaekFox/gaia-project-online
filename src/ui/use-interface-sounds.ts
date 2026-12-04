import {useEffect} from 'react';
import {playSound,unlockSound} from './sound.ts';
/** Delegation covers mouse and keyboard activation, including portals and SVG controls. */
export function useInterfaceSounds(){
 useEffect(()=>{
  const unlock=()=>unlockSound();
  const click=(event:MouseEvent)=>{
   const target=event.target instanceof Element?event.target.closest('button,[role="button"],[role="tab"],summary,.hex'):null;
   if(!target||target.matches(':disabled,[aria-disabled="true"],[data-sound="off"]'))return;
   const label=target.getAttribute('aria-label')??target.textContent??'';
   playSound(/취소|되돌|이전|닫기|로비로/.test(label)?'cancel':'select');
  };
  const change=(event:Event)=>{if(event.target instanceof Element&&event.target.matches('select,input[type="checkbox"],input[type="radio"]'))playSound('select');};
  const alerts=new WeakMap<Element,string>();
  const observer=new MutationObserver(()=>{
   document.querySelectorAll('[role="alert"]').forEach(node=>{const message=node.textContent??'';if(message&&alerts.get(node)!==message)playSound('error');alerts.set(node,message);});
  });
  document.querySelectorAll('[role="alert"]').forEach(node=>alerts.set(node,node.textContent??''));
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  document.addEventListener('pointerdown',unlock);document.addEventListener('keydown',unlock);
  document.addEventListener('click',click,true);document.addEventListener('change',change);
  return()=>{observer.disconnect();document.removeEventListener('pointerdown',unlock);document.removeEventListener('keydown',unlock);document.removeEventListener('click',click,true);document.removeEventListener('change',change);};
 },[]);
}
