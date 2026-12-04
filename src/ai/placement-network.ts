/** Marginal value of another starting foothold. This is a placement prior, not
 * free resources, guaranteed future colonies, or a mandatory spread rule. */
import {applyInitialPlacement,currentStep,type GameState} from '../game/setup.ts';
import type {Axial} from '../map/hex.ts';import {key} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';import {getCells} from '../map/state.ts';
import {navigationRange} from '../game/terraforming.ts';import {ownsTech} from '../game/effects.ts';
import {effectivePlanet} from '../game/build-mine.ts';
import {initialPlacementEvaluation} from './placement.ts';
import {expansionRoutes,type ExpansionRoute} from './expansion-opportunities.ts';
import {placementContestRisk} from './placement-contests.ts';
import {anticipatedPlacementNeighbors} from './placement-responses.ts';
import {setupBoosterChoice,setupBoosterDelta} from './setup-booster-planning.ts';
/** Non-recursive comparison used for both our site and an opponent's reply. */
function placementBase(s:GameState,id:string,position:Axial,after?:GameState){
 const old=initialPlacementEvaluation(s,id,position),p=s.players.find(p=>p.id===id)!,own=s.structures.filter(x=>x.ownerId===id);
 const independent=own.length>0;
 const step=currentStep(s)!;
 const next=after??applyInitialPlacement(s,{type:'place-initial-structure',ownerId:id,stepIndex:s.placement.index,structureType:step.structureType,position});
 const contest=placementContestRisk(s,id,position,next);
 const empty={neighborhood:0,newFleetAccess:0,newExpansion:0,overlap:0,contestedExpansion:contest.penalty};
 if(!independent)return {...old,score:old.score-old.possibleNeighbors.length*1.5+contest.penalty,independent,network:empty,contest,planets:[] as {position:Axial;kind:string;steps:number;gain:number;requirements:string[]}[],ships:[] as {ship:string;beforeQic:number;afterQic:number}[]};
 const r=navigationRange(p.research.navigation)+(ownsTech(s,id,'lf-range')?1:0),origins=own.map(x=>x.position);
 const slots=Math.max(0,(s.map.playerCount===2?2:3)-s.main.explored[id].length);
 const ships=getCells(s.map).filter(c=>s.map.rulesMode==='lost-fleet'&&!(p.factionId==='taklons'&&p.power.brainstone===null)&&c.kind==='Interspace'&&['rebellion','twilight','eclipse','tfmars'].includes(c.sectorId)&&!s.main.explored[id].includes(c.sectorId)).map(c=>{
  const before=Math.min(...origins.map(x=>distance(x,c))),d=Math.min(before,distance(position,c));
  return {ship:c.sectorId,beforeQic:Math.max(0,Math.ceil((before-r)/2)),afterQic:Math.max(0,Math.ceil((d-r)/2))};
 });
 const access=(side:'beforeQic'|'afterQic')=>ships.map(x=>{
  const priority=x.ship==='rebellion'?14:x.ship==='twilight'?12:10,qic=x[side];
  return priority/(1+1.5*qic+Math.max(0,qic-p.resources.qic)*.5);
 }).sort((a,b)=>b-a).slice(0,slots).reduce((a,b)=>a+b,0);
 // Portfolio delta: moving near the fourth ship does not add a fourth shuttle.
 const newFleetAccess=Math.max(0,access('afterQic')-access('beforeQic'));
 const best=(state:GameState)=>{const map=new Map<string,ExpansionRoute>();for(const route of expansionRoutes(state,id)){
  const k=key(route.position);if(k===key(position))continue;
  if(!map.has(k)||map.get(k)!.value<route.value)map.set(k,route);
 }return map;};
 const before=best(s),newRoutes=best(next);
 // One planet = one opportunity, even with direct/free terraform/Gaia routes.
 // Only additional reach or a lower real quoted cost counts at the second start.
 const planets=[...newRoutes].map(([k,x])=>({position:x.position,planet:effectivePlanet(next,x.position),cost:x.cost,kind:x.kind,steps:x.steps,gain:Math.max(0,x.value-(before.get(k)?.value??0)),requirements:x.requirements})).filter(x=>x.gain>1e-9).sort((a,b)=>b.gain-a.gain).slice(0,Math.max(0,Math.min(6,next.players.find(x=>x.id===id)!.supply.mine)));
 const newExpansion=4*planets.reduce((v,x,i)=>v+x.gain*[1,.85,.7,.55,.4,.25][i],0);
 const previousBuildings=s.structures.filter(x=>x.ownerId!==id&&origins.some(o=>distance(o,x.position)<=2));
 const previousNeighbors=new Set(previousBuildings.map(x=>x.ownerId));
 const newBuildings=s.structures.filter(x=>x.ownerId!==id&&distance(position,x.position)<=2&&!previousBuildings.includes(x));
 const newNeighbors=new Set(newBuildings.map(x=>x.ownerId));
 // One enemy upgrade produces one charge opportunity even when both starting
 // mines cover it (base rules p17). Another building of the same opponent can
 // still open a distinct opportunity; do not deduplicate by player alone.
 // A second discounted upgrade saves another 3 credits IF built, but does not
 // unlock the first affordable opening again. Keep a smaller option value.
 const discountedUpgrade=old.tradingCredits===3?(previousBuildings.length?3:12):0;
 const neighborhood=discountedUpgrade+[...newNeighbors].reduce((v,x)=>v+(previousNeighbors.has(x)?2:6),0)+Math.min(newBuildings.length,3)*2;
 // Adjacency has an opportunity cost, not an unbounded distance penalty. Early
 // merged-federation benefits remain evaluated by the existing engine rollout.
 const overlap=Math.min(...origins.map(x=>distance(x,position)))===1?-4:0;
 const network={neighborhood,newFleetAccess,newExpansion,overlap,contestedExpansion:contest.penalty};
 return {...old,independent,network,contest,planets,ships,score:Object.values(network).reduce((a,b)=>a+b,0)};
}
export function networkPlacementEvaluation(s:GameState,id:string,position:Axial,after?:GameState){
 const step=currentStep(s)!;
 const next=after??applyInitialPlacement(s,{type:'place-initial-structure',ownerId:id,stepIndex:s.placement.index,structureType:step.structureType,position});
 const base=placementBase(s,id,position,next);
 const response=anticipatedPlacementNeighbors(s,id,position,next,(view,rival,cell,placed)=>placementBase(view,rival,cell,placed).score);
 const booster=setupBoosterChoice(next,id),boosterDelta=setupBoosterDelta(s,id,next);
 return {...base,response,booster,network:{...base.network,anticipatedNeighbors:response.score,boosterChoice:boosterDelta},score:base.score+response.score+boosterDelta};
}
