/** Preserve a visible board edge when the controls above it change height. */
export function controlScrollTarget(previous:{bottom:number;width:number},next:{bottom:number;width:number},scrollY:number,viewportHeight:number){
 if(Math.abs(previous.width-next.width)>1||previous.bottom-scrollY>=viewportHeight)return scrollY;
 const delta=next.bottom-previous.bottom;
 return Math.abs(delta)<1?scrollY:Math.max(0,scrollY+delta);
}
