import {HEX_RADIUS,IMAGE_WIDTH,IMAGE_HEIGHT} from './hex.ts';
import type {TileKind} from './catalog.ts';
/** Align each original PNG with its local axial cells; Deep Space's origin is the left hex. */
export function tileImageBox(kind:TileKind) {
  if(kind==='Main')return {x:-IMAGE_WIDTH/2,y:-IMAGE_HEIGHT/2,width:IMAGE_WIDTH,height:IMAGE_HEIGHT};
  if(kind==='DeepSpace')return {x:-HEX_RADIUS,y:-IMAGE_HEIGHT/5,width:3.5*HEX_RADIUS,height:IMAGE_HEIGHT/2.5};
  return {x:-HEX_RADIUS,y:-IMAGE_HEIGHT/10,width:2*HEX_RADIUS,height:IMAGE_HEIGHT/5};
}
