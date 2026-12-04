import {ACTION_USED_IMAGE} from './token-assets.ts';
/** Paint bounds of the 182×149 PNG, excluding its asymmetric transparent margins. */
export function ActionCover({id,x,y,width,height,className}:{id:string;x?:number;y?:number;width?:number;height?:number;className?:string}){
 return <svg data-action-cover={id} className={className} x={x} y={y} width={width} height={height} viewBox="27 13 125 118" preserveAspectRatio="none" pointerEvents="none" role="img" aria-label="행동 사용 완료">
  <image href={ACTION_USED_IMAGE} width={182} height={149}/>
 </svg>;
}
