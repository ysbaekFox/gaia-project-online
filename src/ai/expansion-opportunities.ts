/** V22 forecasts. Quotes are opportunities, never permissions to execute actions. */
import type {GameState} from '../game/setup.ts';
import type {Axial} from '../map/hex.ts';
import type {Cost,MineBonus} from '../game/main-state.ts';
import {key} from '../map/hex.ts';
import {getCells} from '../map/state.ts';
import {distance} from '../map/layouts.ts';
import {quoteBuildMines,effectivePlanet} from '../game/build-mine.ts';
import {quoteGaiaProject,PUBLIC_SPACES} from '../game/main-actions.ts';
import {navigationRange} from '../game/terraforming.ts';
import {ownsTech} from '../game/effects.ts';
import {faction} from '../game/factions.ts';

export interface ExpansionRoute {
 position:Axial;kind:'direct'|'terraform'|'gaia-project'|'instant-gaia'|'asteroid-former'|'eclipse';
 source?:string;cost:Cost;steps:number;savedOre:number;delay:number;requirements:string[];
 missing:Cost;funded:boolean;value:number;
}
export interface ShipOpportunity {ship:string;qic:number;explored:boolean;pressure:number;value:number;demand:number}
export const opportunityView=(s:GameState,id:string):GameState=>({...s,history:[],placement:{...s.placement,status:'complete'},round:{...s.round,phase:'action'},action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,passed:[]}});
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const horizon=(s:GameState)=>s.round.phase==='ended'?0:(7-s.round.number)/6;
const weight=(c:Cost)=>1.4*(c.ore??0)+.35*(c.credits??0)+2*(c.qic??0)+.8*(c.knowledge??0)+.6*(c.power??0)+.25*(c.tokens??0)+3*(c.gaiaformers??0)+.12*(c.vp??0);
const cache=new WeakMap<GameState,Map<string,ExpansionRoute[]>>();
const range=(s:GameState,id:string)=>navigationRange(player(s,id).research.navigation)+(ownsTech(s,id,'lf-range')?1:0);
const origins=(s:GameState,id:string)=>[...s.structures.filter(x=>x.ownerId===id).map(x=>x.position),...s.spaceStations.filter(x=>x.ownerId===id&&player(s,id).factionId==='ivits').map(x=>x.position)];
const distanceQic=(s:GameState,id:string,pos:Axial)=>Math.max(0,Math.ceil((Math.min(...origins(s,id).map(x=>distance(x,pos)))-range(s,id))/2));
function missingCost(s:GameState,id:string,c:Cost):Cost {
 const p=player(s,id),missing:Cost={};for(const k of ['ore','credits','knowledge','qic','vp'] as const)if((c[k]??0)>p.resources[k])missing[k]=c[k]!-p.resources[k];
 const power=p.power.bowls[2]*(p.factionId==='nevlas'&&s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')?2:1)+(p.power.brainstone===2?3:0);
 if((c.power??0)>power)missing.power=c.power!-power;
 const tokens=p.power.bowls.reduce((a,b)=>a+b,0)+(typeof p.power.brainstone==='number'?1:0);
 if((c.tokens??0)>tokens)missing.tokens=c.tokens!-tokens;
 return missing;
}
/** Includes alternative means for the SAME planet. The portfolio selects one,
 * so a Gaia project and direct mine never count as two future colonies. */
export function expansionRoutes(s:GameState,id:string):ExpansionRoute[]{
 let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}if(m.has(id))return m.get(id)!;
 const routes:ExpansionRoute[]=[];m.set(id,routes);
 if(!horizon(s)||s.round.number===6&&s.main.passed.includes(id)||!origins(s,id).length||player(s,id).supply.mine<=0)return routes;
 const v=opportunityView(s,id),p=player(s,id),cells=getCells(s.map);
 const targets=cells.filter(c=>effectivePlanet(s,c)&&!s.structures.some(x=>x.ownerId===id&&key(x.position)===key(c)));
 const requests=targets.map(c=>({type:'BUILD_MINE' as const,playerId:id,turn:v.action.turn,position:{q:c.q,r:c.r}}));
 const add=(position:Axial,kind:ExpansionRoute['kind'],cost:Cost,steps=0,savedOre=0,delay=0,requirements:string[]=[],source?:string)=>{
  const missing=missingCost(s,id,cost),funded=!requirements.length&&!Object.values(missing).some(Boolean);
  const value=horizon(s)*2.5/(1+weight(cost)/4+weight(missing)/3+delay*.8+requirements.length*1.2);
  routes.push({position:{q:position.q,r:position.r},kind,cost,steps,savedOre,delay,requirements,missing,funded,value,...(source?{source}:{})});
 };
 const direct=quoteBuildMines(v,requests);
 direct.forEach((q,i)=>{if(q)add(targets[i],q.cost.total.gaiaformers?'asteroid-former':'direct',q.cost.total,q.cost.terraforming.steps);});
 const publicRoute=(source:string,bonus:MineBonus,kind:ExpansionRoute['kind'],requiresShip?:string)=>{
  const space=PUBLIC_SPACES.find(x=>x.id===source);const cost=space?.cost??{};
  if(s.main.used.includes(source))return;
  const requirements:string[]=[];let entry:Cost={};
  if(requiresShip&&!s.main.explored[id].includes(requiresShip)){
   const cell=cells.find(c=>c.kind==='Interspace'&&c.sectorId===requiresShip);
   if(s.map.rulesMode!=='lost-fleet'||!cell||p.factionId==='taklons'&&p.power.brainstone===null||s.main.explored[id].length>=(s.map.playerCount===2?2:3))return;
   requirements.push(`explore:${requiresShip}`);if(p.factionId==='taklons'&&p.power.brainstone==='gaia')requirements.push('brainstone:return');entry={qic:distanceQic(s,id,cell),vp:p.factionId==='bal-taks'?7:5,...(['nevlas','itars'].includes(p.factionId)?{tokens:1}:{})};
  }
  quoteBuildMines(v,requests,bonus).forEach((q,i)=>{
   if(!q||kind==='eclipse'&&effectivePlanet(s,targets[i])!=='asteroid'||kind==='terraform'&&!q.cost.terraforming.steps)return;
   const total:Cost={...q.cost.total};for(const k of Object.keys(cost) as (keyof Cost)[])total[k]=(total[k]??0)+cost[k]!;for(const k of Object.keys(entry) as (keyof Cost)[])total[k]=(total[k]??0)+entry[k]!;
   add(targets[i],kind,total,q.cost.terraforming.steps,Math.min(q.cost.terraforming.steps,bonus.steps??0)*q.cost.terraforming.orePerStep,0,requirements,source);
  });
 };
 publicRoute('power-terraform1',{steps:1},'terraform');
 publicRoute('power-terraform2',{steps:2},'terraform');
 if(s.round.selectedBoosters[id]==='base-04'&&!s.main.used.includes(`${id}:booster-terraform`))publicRoute('booster-terraform',{steps:1},'terraform');
 if(s.map.rulesMode==='lost-fleet'){
  publicRoute('tfmars-terraform',{steps:1},'terraform','tfmars');
  publicRoute('eclipse-asteroid',{asteroid:true,free:true},'eclipse','eclipse');
 }
 // One research step may unlock the first former. Mark this as conditional;
 // neither the track nor a former is actually granted to the input state.
 let projectView=v,requirements:string[]=[],researchCost=0;
 if(!p.gaiaformers.available){
  if(![0,2,3].includes(p.research.gaiaProject)){
   for(const f of s.gaiaformersOnBoard.filter(f=>f.ownerId===id&&effectivePlanet(s,f.position)==='transdim'))if(s.round.number<6)add(f.position,'gaia-project',{ore:1,credits:2},0,0,1);
   return routes;
  }
  const level=p.research.gaiaProject+1;
  const future={...p,research:{...p.research,gaiaProject:level},gaiaformers:{...p.gaiaformers,available:1}};
  projectView={...v,players:v.players.map(x=>x.id===id?future:x)};requirements=[`research:gaiaProject:${level}`];researchCost=4;
  quoteBuildMines(projectView,requests).forEach((q,i)=>{if(q?.cost.total.gaiaformers)add(targets[i],'asteroid-former',{...q.cost.total,knowledge:4},0,0,0,requirements);});
 }
 const pp=player(projectView,id);
 for(const c of targets){
  if(effectivePlanet(s,c)!=='transdim')continue;
  if(s.gaiaformersOnBoard.some(f=>f.ownerId===id&&key(f.position)===key(c))&&s.round.number<6){add(c,'gaia-project',{ore:1,credits:2},0,0,1);continue;}
  for(const instant of [false,true]){
   if(!instant&&s.round.number===6)continue;
   const source=instant?(s.round.selectedBoosters[id]==='lost-fleet-04'&&!s.main.used.includes(`${id}:booster-gaia`)?'booster-gaia':s.main.explored[id].includes('tfmars')&&!s.main.used.includes('tfmars-gaia')?'tfmars-gaia':undefined):undefined;
   if(instant&&!source)continue;
   try{const q=quoteGaiaProject(projectView,pp,c,instant);
    // Own former on completed Gaia: no second range payment or Gaia habitation QIC.
    // Former is recovered, so it is reserved here but not charged as a permanent loss.
    add(c,instant?'instant-gaia':'gaia-project',{ore:1,credits:2,qic:q.qic,tokens:q.tokens,knowledge:researchCost,power:source==='tfmars-gaia'?2:0},0,0,instant?0:1,requirements,source);
   }catch{/* Occupied/reserved/out-of-board structural target is not an opportunity. */}
  }
 }
 return routes;
}
export function expansionPortfolio(s:GameState,id:string){
 const best=new Map<string,ExpansionRoute>();for(const r of expansionRoutes(s,id)){const k=key(r.position);if(!best.has(k)||best.get(k)!.value<r.value)best.set(k,r);}
 return [...best.values()].sort((a,b)=>b.value-a.value).slice(0,Math.min(3,player(s,id).supply.mine));
}
/** No promises of permanent monopoly: compare current exploration, range/QIC and
 * remaining shuttles, and discount unknown future starting placements. */
export function shipOpportunities(s:GameState,id:string):ShipOpportunity[]{
 if(s.map.rulesMode!=='lost-fleet'||!horizon(s)||!origins(s,id).length)return [];
 const p=player(s,id),slots=s.map.playerCount===2?2:3,routes=expansionRoutes(s,id);
 return getCells(s.map).filter(c=>c.kind==='Interspace'&&['rebellion','twilight','eclipse','tfmars'].includes(c.sectorId)).flatMap(c=>{
  const explored=s.main.explored[id].includes(c.sectorId);if(!explored&&(s.main.explored[id].length>=slots||p.factionId==='taklons'&&p.power.brainstone===null))return [];
  const qic=distanceQic(s,id,c);
  const pressure=s.players.filter(x=>x.id!==id).reduce((n,rival)=>{
   if(s.main.explored[rival.id].includes(c.sectorId))return n+1;
   if(s.main.explored[rival.id].length>=slots||rival.factionId==='taklons'&&rival.power.brainstone===null)return n;
   const rq=distanceQic(s,rival.id,c),funds=rival.resources.qic;
   let access=Number.isFinite(rq)?(rq===0?.8:rq<=funds?.5:.15)/(1+rq):0;
   if(s.placement.status!=='complete'&&getCells(s.map).some(x=>x.planet===faction(rival.factionId).planet&&distance(x,c)<=3))access=Math.max(access,.4);
   return n+access*(rival.factionId==='taklons'&&rival.power.brainstone==='gaia'?.3:1);
  },0);
  const demand=c.sectorId==='eclipse'?Math.min(1,Math.max(0,...routes.filter(r=>r.kind==='eclipse').map(r=>r.value))/1.25):c.sectorId==='tfmars'?Math.min(1,Math.max(0,...routes.filter(r=>r.source==='tfmars-terraform'||r.kind==='instant-gaia').map(r=>r.value))/1.25):c.sectorId==='twilight'?(s.structures.some(x=>x.ownerId===id&&x.type==='tradingStation')||s.main.artifacts.length?1:.4):1;
  const unused=PUBLIC_SPACES.filter(x=>x.ship===c.sectorId&&!s.main.used.includes(x.id)).length/3;
  const entry=explored?1:1/(2+qic*2+(p.factionId==='bal-taks'?.4:0)+(p.resources.qic<qic?1:0)+(p.resources.vp<(p.factionId==='bal-taks'?7:5)?1:0)+(p.factionId==='taklons'&&p.power.brainstone==='gaia'?2:0)+(['nevlas','itars'].includes(p.factionId)&&p.power.bowls.every(n=>n===0)?1:0));
  const value=horizon(s)*2*demand*entry/(1+pressure)*((s.round.number<6?.35:0)+.65*unused);
  return [{ship:c.sectorId,qic,explored,pressure,value,demand}];
 });
}
const potentials=new WeakMap<GameState,Map<string,number>>();
export function expansionPotential(s:GameState,id:string){
 if(s.round.phase==='ended'||s.round.number===6&&s.main.passed.includes(id))return 0;
 let m=potentials.get(s);if(!m){m=new Map();potentials.set(s,m);}if(m.has(id))return m.get(id)!;
 const planets=expansionPortfolio(s,id).reduce((v,r,i)=>v+r.value*[1,.5,.25][i],0);
 const ships=shipOpportunities(s,id),slots=Math.max(0,(s.map.playerCount===2?2:3)-s.main.explored[id].length);
 const value=planets+ships.filter(x=>x.explored).reduce((v,x)=>v+x.value,0)+ships.filter(x=>!x.explored).sort((a,b)=>b.value-a.value).slice(0,slots).reduce((v,x)=>v+x.value,0);
 m.set(id,value);return value;
}
