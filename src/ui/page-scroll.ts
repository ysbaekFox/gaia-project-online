export interface HorizontalScroller {
 overflowX:string;
 scrollLeft:number;
 scrollWidth:number;
 clientWidth:number;
}
export interface PanGesture {deltaX:number;deltaY:number;shiftKey:boolean;ctrlKey:boolean}
/** A sideways gesture belongs to an inner scroller, never to the whole page.
 * Do not intercept vertical wheel input or trackpad pinch zoom. */
export function preventPagePan(gesture:PanGesture,ancestors:readonly HorizontalScroller[]):boolean{
 if(gesture.ctrlKey)return false;
 const x=gesture.deltaX||(gesture.shiftKey?gesture.deltaY:0);
 if(!x||(!gesture.shiftKey&&Math.abs(x)<=Math.abs(gesture.deltaY)))return false;
 return !ancestors.some(box=>{
  if(!['auto','scroll'].includes(box.overflowX))return false;
  const max=box.scrollWidth-box.clientWidth;
  return max>1&&(x>0?box.scrollLeft<max-1:box.scrollLeft>1);
 });
}
