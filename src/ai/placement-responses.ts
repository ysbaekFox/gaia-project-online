/** One bounded opponent reply per remaining player. This distribution is a
 * strategy estimate, not measured play probability or simulated intervening turns. */
import {applyInitialPlacement,legalInitialCells,type GameState} from '../game/setup.ts';
import type {Axial} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
export interface PlacementResponse {
 playerId:string;stepIndex:number;confidence:number;neighborProbability:number;
 newPower:number;discount:number;
 candidates:{position:Axial;score:number;probability:number;neighbor:boolean;covered:boolean}[];
}
type Evaluate=(s:GameState,id:string,position:Axial,after:GameState)=>number;
export function anticipatedPlacementNeighbors(s:GameState,id:string,position:Axial,next:GameState,evaluate:Evaluate){
 const replies:PlacementResponse[]=[];
 if(next.placement.status!=='placing')return {score:0,replies};
 const origins=s.structures.filter(x=>x.ownerId===id).map(x=>x.position);
 const enemies=s.structures.filter(x=>x.ownerId!==id);
 const currentNeighbor=enemies.some(x=>distance(position,x.position)<=2);
 const previousNeighbors=new Set(enemies.filter(x=>origins.some(o=>distance(o,x.position)<=2)).map(x=>x.ownerId));
 const seen=new Set([id]);
 for(let index=next.placement.index;index<next.placement.steps.length;index++){
  const step=next.placement.steps[index],rival=step.ownerId;
  if(seen.has(rival))continue;seen.add(rival);
  // A quote view for this player's NEXT placement only. No skipped placements,
  // income, shuttles, or resources are granted to either player.
  const view:GameState={...next,history:[],placement:{...next.placement,index}};
  const cells=legalInitialCells(view,rival);
  if(!cells.some(c=>distance(position,c)<=2))continue;
  const rows=cells.map(c=>{
   const pos={q:c.q,r:c.r};
   const placed=applyInitialPlacement(view,{type:'place-initial-structure',ownerId:rival,stepIndex:index,structureType:step.structureType,position:pos});
   return {position:pos,score:evaluate(view,rival,pos,placed),neighbor:distance(position,pos)<=2,covered:origins.some(o=>distance(o,pos)<=2)};
  });
  // Same geography scale as the root prior (.3 placement / 5 temperature).
  // Compare ALL legal alternatives, including distant attractive fleet sites.
  const logits=rows.map(x=>Math.max(-12,Math.min(24,x.score*.3/5))),max=Math.max(...logits);
  const weights=logits.map(x=>Math.exp(x-max)),total=weights.reduce((a,b)=>a+b,0);
  const candidates=rows.map((x,i)=>({...x,probability:weights[i]/total}));
  // Intervening placements can change incentives or occupy shared targets.
  const confidence=.8/(1+.1*(index-next.placement.index));
  const neighborProbability=candidates.filter(x=>x.neighbor).reduce((n,x)=>n+x.probability,0);
  const newPower=confidence*candidates.filter(x=>x.neighbor&&!x.covered).reduce((n,x)=>n+x.probability*(previousNeighbors.has(rival)?4:8),0);
  const discount=currentNeighbor?0:confidence*candidates.filter(x=>x.neighbor).reduce((n,x)=>n+x.probability*(previousNeighbors.size||x.covered?3:12),0);
  replies.push({playerId:rival,stepIndex:index,confidence,neighborProbability,newPower,discount,candidates});
 }
 // Distinct future enemy buildings can provide different charge events. A
 // trading discount is applied only once; use the strongest forecast rather
 // than assuming independent opponent choices and stacking their discounts.
 return {score:replies.reduce((n,x)=>n+x.newPower,0)+Math.max(0,...replies.map(x=>x.discount)),replies};
}
