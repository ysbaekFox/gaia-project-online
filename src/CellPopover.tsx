import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { positionPopover } from './ui/popover-position.ts';

export function CellPopover({anchor,title,onClose,children,dialogLabel='선택한 칸',closeLabel='칸 정보 닫기'}:{anchor:SVGGraphicsElement|HTMLElement;title:string;onClose:(restoreFocus?:boolean)=>void;children:ReactNode;dialogLabel?:string;closeLabel?:string}) {
  const panel=useRef<HTMLElement>(null),close=useRef<HTMLButtonElement>(null);
  const [position,setPosition]=useState<{left:number;top:number;side:string}|null>(null);
  const [narrow,setNarrow]=useState(()=>window.matchMedia('(max-width: 760px)').matches);
  useLayoutEffect(()=>{
    const update=()=>{
      const mobile=window.matchMedia('(max-width: 760px)').matches;setNarrow(mobile);
      if(panel.current)setPosition(positionPopover(anchor.getBoundingClientRect(),panel.current.getBoundingClientRect(),{width:document.documentElement.clientWidth,height:window.innerHeight}));
    };
    update();
    const observer=new ResizeObserver(update);observer.observe(panel.current!);if('ownerSVGElement' in anchor&&anchor.ownerSVGElement)observer.observe(anchor.ownerSVGElement);
    window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
    return()=>{observer.disconnect();window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);};
  },[anchor]);
  useEffect(()=>{close.current?.focus({preventScroll:true});},[anchor]);
  useEffect(()=>{
    const outside=(e:PointerEvent)=>{
      const target=e.target as Element;
      if(panel.current?.contains(target)||target.closest?.('.hex,[data-technology-id]'))return;
      onClose();
    };
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose(true);}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[onClose]);
  return createPortal(<section ref={panel} role="dialog" aria-modal="false" aria-label={dialogLabel} className={`cell-popover ${narrow?'bottom-sheet':''}`} data-side={narrow?'bottom':position?.side} style={narrow?undefined:{left:position?.left??0,top:position?.top??0,visibility:position?'visible':'hidden'}}>
    <div className="popover-heading"><h2>{title}</h2><button ref={close} type="button" className="icon-button" aria-label={closeLabel} onClick={()=>onClose(true)}>×</button></div>
    {children}
  </section>,document.body);
}
