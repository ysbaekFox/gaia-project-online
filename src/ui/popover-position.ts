export interface Rect {left:number;top:number;width:number;height:number}
/** Fixed-position coordinates in CSS pixels; independent of SVG scaling and map rotation. */
export function positionPopover(anchor:Rect,panel:{width:number;height:number},viewport:{width:number;height:number}) {
  const margin=12,gap=12;
  const width=Math.min(panel.width,Math.max(0,viewport.width-margin*2));
  const height=Math.min(panel.height,Math.max(0,viewport.height-margin*2));
  const right=anchor.left+anchor.width+gap,left=anchor.left-gap-width;
  const side=right+width<=viewport.width-margin?'right':left>=margin?'left':'clamped';
  const desired=side==='right'?right:side==='left'?left:anchor.left+anchor.width/2-width/2;
  const x=Math.max(margin,Math.min(desired,viewport.width-margin-width));
  const y=Math.max(margin,Math.min(anchor.top+anchor.height/2-height/2,viewport.height-margin-height));
  return {left:x,top:y,side};
}
