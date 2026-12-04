import {applyInitialPlacement} from '../game/setup.ts';
import type {GameState} from '../game/setup.ts';
import type {Axial} from '../map/hex.ts';
import {key} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
import {getCells} from '../map/state.ts';
import {faction} from '../game/factions.ts';
import {navigationRange,terraformingSteps} from '../game/terraforming.ts';

/** Estimates opportunities, not guaranteed future passive power or future opponent placements. */
export function initialPlacementEvaluation(s:GameState,id:string,position:Axial){
 const p=s.players.find(p=>p.id===id)!,cells=getCells(s.map),own=s.structures.filter(x=>x.ownerId===id);
 const enemies=s.structures.filter(x=>x.ownerId!==id&&distance(x.position,position)<=2);
 const occupied=new Set(s.structures.map(x=>key(x.position))),home=faction(p.factionId).planet;
 const neighbors=new Set(enemies.map(x=>x.ownerId));
 const possibleNeighbors=s.players.filter(x=>x.id!==id&&!neighbors.has(x.id)&&cells.some(c=>!occupied.has(key(c))&&c.planet===faction(x.factionId).planet&&distance(c,position)<=2)).map(x=>x.id);
 // Hive places an institute, which cannot be upgraded to a trading station.
 // Nearby opponents still provide real passive-power opportunities.
 const tradingCredits=p.factionId==='ivits'?null:enemies.length?3:6;
 const range=navigationRange(p.research.navigation),origins=[...own.map(x=>x.position),position];
 const shipAccess=cells.filter(c=>c.kind==='Interspace'&&['twilight','rebellion','eclipse','tfmars'].includes(c.sectorId)).map(c=>{
  const d=Math.min(...origins.map(x=>distance(x,c))),qic=Math.max(0,Math.ceil((d-range)/2));
  return {ship:c.sectorId,distance:d,qic,alreadyExplored:s.main.explored[id].includes(c.sectorId)};
 });
 // Score the best remaining shuttle destinations, not four copies of the closest ship.
 const slots=(s.players.length===2?2:3)-s.main.explored[id].length;
 const access=shipAccess.filter(x=>!x.alreadyExplored).map(x=>({x,value:(x.ship==='rebellion'?14:x.ship==='twilight'?12:9)-x.qic*7-x.distance*.4})).sort((a,b)=>b.value-a.value).slice(0,Math.max(0,slots));
 const expansion=cells.filter(c=>c.planet&&!occupied.has(key(c))&&key(c)!==key(position)&&distance(c,position)<=3).reduce((sum,c)=>{
  const near=distance(c,position)<=range?1:.4;
  if(c.planet===home)return sum+3*near;
  if(c.planet==='transdim')return sum+(p.gaiaformers.available?2:1)*near;
  if(c.planet==='gaia')return sum+near;
  if(c.planet==='asteroid')return sum+(p.gaiaformers.available>0?0.5:0)*near;
  return sum+(terraformingSteps(p,c.planet!,s.terraforming)<=1?1:.2)*near;
 },0);
 const nearest=own.length?Math.min(...own.map(x=>distance(x.position,position))):0;
 // Separate starts by a few hexes: accessible expansion without forcing one oversized federation.
 const spacing=own.length?(nearest===1?-10:nearest<=4?5:-(nearest-4)*2):0;
 const powerOpportunity=neighbors.size*6+Math.min(enemies.length,3)*2+possibleNeighbors.length*1.5;
 const score=(tradingCredits===3?12:0)+powerOpportunity+access.reduce((n,x)=>n+x.value,0)+Math.min(12,expansion)+spacing;
 return {score,tradingCredits,nearbyOpponents:[...neighbors],nearbyBuildings:enemies.length,possibleNeighbors,shipAccess,expansion,spacing};
}

export function initialPlacementAudit(initial:GameState,steps:readonly unknown[]){
 let s=initial;
 const placements:{playerId:string;position:Axial;evaluation:ReturnType<typeof initialPlacementEvaluation>}[]=[];
 for(const raw of steps){const a=raw as Parameters<typeof applyInitialPlacement>[1];if(a.type!=='place-initial-structure')break;
  placements.push({playerId:a.ownerId,position:{q:a.position.q,r:a.position.r},evaluation:initialPlacementEvaluation(s,a.ownerId,a.position)});
  s=applyInitialPlacement(s,a);
 }
 return placements.map(p=>({...p,tradingCreditsAfterSetup:s.players.find(x=>x.id===p.playerId)!.factionId==='ivits'?null:s.structures.some(x=>x.ownerId!==p.playerId&&distance(x.position,p.position)<=2)?3:6}));
}
