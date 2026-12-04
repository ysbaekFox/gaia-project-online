/** Soft opening risk, not an opponent policy or a claim on future planets. */
import type {GameState} from '../game/setup.ts';
import type {Axial} from '../map/hex.ts';
import {key} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
import {expansionRoutes,type ExpansionRoute} from './expansion-opportunities.ts';

function bestRoutes(routes:ExpansionRoute[]){
 const best=new Map<string,ExpansionRoute>();
 for(const route of routes){const k=key(route.position);if(!best.has(k)||best.get(k)!.value<route.value)best.set(k,route);}
 return best;
}
const rivalsCache=new WeakMap<GameState,Map<string,Map<string,ExpansionRoute>>>();
function rivalRoutes(s:GameState){
 let cached=rivalsCache.get(s);if(cached)return cached;
 cached=new Map();rivalsCache.set(s,cached);
 for(const p of s.players){
  // Reserve the pieces still needed for starting placement. A hypothetical
  // starting mine elsewhere is not an established navigation origin.
  const remaining=s.placement.status==='placing'?s.placement.steps.slice(s.placement.index).filter(x=>x.ownerId===p.id&&x.structureType==='mine').length:0;
  if(p.supply.mine<=remaining)continue;
  cached.set(p.id,bestRoutes(expansionRoutes(s,p.id).filter(r=>r.funded&&r.delay===0&&r.kind!=='gaia-project'&&r.kind!=='instant-gaia')));
 }
 return cached;
}
export interface PlacementContest {
 position:Axial;rivalId:string;rivalActsFirst:boolean;ownSteps:number;rivalSteps:number;
 rivalCost:ExpansionRoute['cost'];source?:string;pressure:number;remainingValue:number;dependence:number;loss:number;
}
export function placementContestRisk(s:GameState,id:string,position:Axial,next:GameState){
 const p=s.players.find(x=>x.id===id)!;
 const threats:PlacementContest[]=[];
 // Lantids can still build a shared mine after a rival settles the planet.
 if(p.factionId==='lantids')return {penalty:0,threats};
 const oldOrigins=s.structures.filter(x=>x.ownerId===id).map(x=>x.position);
 const local=[...bestRoutes(expansionRoutes(next,id)).values()].filter(r=>
  key(r.position)!==key(position)&&distance(position,r.position)<=3&&
  !s.structures.some(x=>key(x.position)===key(r.position))&&
  oldOrigins.every(o=>distance(position,r.position)<distance(o,r.position)));
 // First-round action order rotates from firstPlayerId; reverse/special-faction
 // starting placement order must never determine who wins an opening race.
 const first=s.playerOrder.indexOf(s.firstPlayerId);
 const order=[...s.playerOrder.slice(first),...s.playerOrder.slice(0,first)];
 const ownIndex=order.indexOf(id);
 for(const own of local){
  const alternatives=local.filter(x=>key(x.position)!==key(own.position)).sort((a,b)=>b.value-a.value).slice(0,3);
  const remainingValue=alternatives.reduce((n,x,i)=>n+x.value*[1,.6,.3][i],0);
  const dependence=own.value/(own.value+remainingValue);
  for(const [rivalId,routes] of rivalRoutes(s)){
   if(rivalId===id)continue;
   const rival=routes.get(key(own.position));if(!rival)continue;
   const rivalActsFirst=order.indexOf(rivalId)<ownIndex;
   // Expensive reach/terraforming is less credible competition. Actual quoted
   // cost includes free terraforming and faction exceptions, not colour alone.
   const c=rival.cost;
   const friction=.45*(c.qic??0)+.12*Math.max(0,(c.ore??0)-1)+.04*Math.max(0,(c.credits??0)-2)+.08*(c.power??0)+.25*(c.gaiaformers??0);
   const pressure=(rivalActsFirst?.75:.25)/(1+friction);
   const loss=4*own.value*pressure*(1+2*dependence*dependence);
   threats.push({position:own.position,rivalId,rivalActsFirst,ownSteps:own.steps,rivalSteps:rival.steps,rivalCost:c,source:rival.source,pressure,remainingValue,dependence,loss});
  }
 }
 threats.sort((a,b)=>b.loss-a.loss);
 // A single credible lost exit, not every rival simultaneously taking every
 // target or reusing one public action/resource budget many times.
 return {penalty:-(threats[0]?.loss??0),threats};
}
