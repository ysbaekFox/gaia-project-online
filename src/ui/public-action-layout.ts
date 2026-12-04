export function publicActionBox(index:number){return index<7?{x:28+index*133,y:1420,width:128,height:200}:{x:965+(index-7)*177,y:1420,width:170,height:200};}

/** Printed octagon only; keep the cost strip above it visible. */
export function publicActionCover(index:number){
 const box=publicActionBox(index),width=index<7?108:138,height=index<7?104:118;
 return {x:box.x+(box.width-width)/2,y:index<7?1500:1490,width,height};
}
export const TERRAFORMING_REWARD_BOX={x:110,y:35,width:66,height:80};
