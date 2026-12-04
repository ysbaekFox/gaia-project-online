/** Coordinates measured against the 802×237 ship artwork; boxes follow printed octagons. */
export const FLEET_LAYOUT={
 rebellion:{federation:{x:517,y:114,width:74,height:91},actions:[{id:'rebellion-tech',cx:282,cy:145},{id:'rebellion-upgrade',cx:376,cy:145},{id:'rebellion-resources',cx:466,cy:145}]},
 eclipse:{federation:{x:522,y:132,width:74,height:91},actions:[{id:'eclipse-types',cx:323,cy:103},{id:'eclipse-research',cx:417,cy:103},{id:'eclipse-asteroid',cx:507,cy:103}]},
 tfmars:{federation:{x:523,y:137,width:76,height:93},actions:[{id:'tfmars-tech-vp',cx:304,cy:89},{id:'tfmars-gaia',cx:398,cy:89},{id:'tfmars-terraform',cx:488,cy:89}]},
 twilight:{federation:{x:460,y:145,width:74,height:91},actions:[{id:'twilight-rescore',cx:266,cy:126},{id:'twilight-upgrade',cx:359,cy:126},{id:'twilight-range',cx:449,cy:126}]},
} as const;
export function fleetActionPolygon(cx:number,cy:number){const x=cx-39,y=cy-36,w=78,h=72,cut=20;return [[x+cut,y],[x+w-cut,y],[x+w,y+cut],[x+w,y+h-cut],[x+w-cut,y+h],[x+cut,y+h],[x,y+h-cut],[x,y+cut]].map(p=>p.join(',')).join(' ');}
