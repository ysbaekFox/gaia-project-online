import {useId} from 'react';
import {TOKEN_IMAGES,TOKEN_VIEWBOX,TOKEN_IMAGE_SIZE} from './token-assets.ts';
/** Use the painted bounds, preserving the original PNG and its shading. */
export function TokenSprite({kind,color,x,y,width,height}:{kind:keyof typeof TOKEN_IMAGES;color:string;x:number;y:number;width:number;height:number}){
 const id=`token-${useId().replace(/[^a-zA-Z0-9_-]/g,'')}`;
 const [r,g,b]=[1,3,5].map(start=>parseInt(color.slice(start,start+2),16)/255);
 // The blue Gaiaformer and yellow shuttle carry shading in different channels.
 const tint=kind==='gaiaformer'
  ?`0 0 ${r*1.5} 0 0 0 0 ${g*1.5} 0 0 0 0 ${b*1.5} 0 0 0 0 0 1 0`
  :`${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 0 0 0 0 1 0`;
 return <svg x={x} y={y} width={width} height={height} viewBox={TOKEN_VIEWBOX[kind]} overflow="visible" pointerEvents="none" data-token-sprite={kind} data-token-color={color}>
  <defs><filter id={id} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
   <feColorMatrix in="SourceGraphic" type="matrix" values={tint} result="tinted"/>
   <feMorphology in="SourceAlpha" operator="dilate" radius={kind==='gaiaformer'?0.8:3} result="edge"/>
   <feFlood floodColor="#edf4ff" result="outline"/><feComposite in="outline" in2="edge" operator="in" result="border"/>
   <feMerge><feMergeNode in="border"/><feMergeNode in="tinted"/></feMerge>
  </filter></defs>
  <image href={TOKEN_IMAGES[kind]} {...TOKEN_IMAGE_SIZE[kind]} filter={`url(#${id})`}/>
 </svg>;
}
