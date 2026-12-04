/** V26 expansion plans. Future own-turn views are quotes, never committed turns.
 * All construction, recovery, permanent former loss and action costs use the engine. */
import type {GameState} from '../game/setup.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../game/actions.ts';
import {effectivePlanet,getLegalActions as mines} from '../game/build-mine.ts';
import {firstRoundIncome} from '../game/round.ts';
import {canAdvance} from '../game/main-actions.ts';
import {baselineValue} from './baseline.ts';
import {expansionRoutes,opportunityView,type ExpansionRoute} from './expansion-opportunities.ts';
import {key,type Axial} from '../map/hex.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const horizon=(s:GameState)=>s.round.phase==='ended'?0:Math.max(0,6-s.round.number)/5;
const active=(s:GameState,id:string)=>s.placement.status==='complete'&&s.round.phase==='action'&&!s.main.passed.includes(id);
const bind=(s:GameState,id:string,a:Record<string,unknown>)=>({...a,playerId:id,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
function run(s:GameState,id:string,a:Record<string,unknown>){
 const request=bind(s,id,a);if(!previewGameAction(s,request).legal)return;
 const n=executeGameAction(s,request);n.history=[];return {state:n,action:request};
}
export interface ColonyPlan {state:GameState;actions:GameAction[];gain:number;asteroid:boolean}
const colonyCache=new WeakMap<GameState,Map<string,ColonyPlan|undefined>>();
/** Mine on our completed Gaia planet first; only then may its recovered former
 * build an asteroid. Both mines use one shared, successively reduced budget. */
export function recoveredFormerPlan(s:GameState,id:string,position:Axial):ColonyPlan|undefined{
 let m=colonyCache.get(s);if(!m){m=new Map();colonyCache.set(s,m);}const k=`${id}:${key(position)}`;if(m.has(k))return m.get(k);
 m.set(k,undefined);if(!active(s,id)||effectivePlanet(s,position)!=='gaia'||!s.gaiaformersOnBoard.some(f=>f.ownerId===id&&key(f.position)===key(position)))return;
 const built=run(opportunityView(s,id),id,{type:'BUILD_MINE',position});if(!built||built.state.main.pending.length)return;
 const base=baselineValue(s,id);
 let best:ColonyPlan={...built,actions:[built.action],gain:baselineValue(built.state,id)-base,asteroid:false};
 if(s.map.rulesMode==='lost-fleet'){
  const v=opportunityView(built.state,id);
  const targets=mines(v,id).filter(a=>effectivePlanet(v,a.position)==='asteroid')
   .sort((a,b)=>a.cost.total.qic-b.cost.total.qic||b.rewards.vp-a.rewards.vp).slice(0,6);
  for(const a of targets){const end=run(v,id,{...a});if(!end||end.state.main.pending.length)continue;
   // Do not treat the last former as free to discard: retain a small future
   // project option. Booster pass points are already included by baselineValue.
   const reserve=player(end.state,id).gaiaformers.available===0?2*horizon(s):0;
   const gain=baselineValue(end.state,id)-base-reserve;
   if(gain>best.gain)best={state:end.state,actions:[built.action,end.action],gain,asteroid:true};
  }
 }
 m.set(k,best);return best;
}
const instantCache=new WeakMap<GameState,Map<string,ColonyPlan|undefined>>();
export function instantFleetExpansion(s:GameState,id:string):ColonyPlan|undefined{
 let m=instantCache.get(s);if(!m){m=new Map();instantCache.set(s,m);}if(m.has(id))return m.get(id);m.set(id,undefined);
 if(!active(s,id)||s.map.rulesMode!=='lost-fleet'||!player(s,id).gaiaformers.available||!player(s,id).supply.mine)return;
 let best:ColonyPlan|undefined;
 // Cost-sorted, funded targets only; ownership/access/used markers are still
 // checked by actual public/special action execution, not the route estimate.
 const routes=expansionRoutes(s,id).filter(r=>r.kind==='instant-gaia'&&r.funded).sort((a,b)=>b.value-a.value).slice(0,6);
 for(const r of routes){
  const v=opportunityView(s,id),start=run(v,id,{type:r.source==='booster-gaia'?'SPECIAL_ACTION':'PUBLIC_ACTION',id:r.source});if(!start)continue;
  const converted=run(start.state,id,{type:'CHOOSE_GAIA',position:r.position});if(!converted)continue;
  const colony=recoveredFormerPlan(converted.state,id,r.position);if(!colony)continue;
  const gain=baselineValue(converted.state,id)-baselineValue(s,id)+colony.gain;
  if(gain>0&&(!best||gain>best.gain))best={...colony,gain,actions:[start.action,converted.action,...colony.actions]};
 }
 m.set(id,best);return best;
}
/** Only the best committed project is reserved, not every colony sharing a former. */
export function gaiaFollowupValue(s:GameState,id:string){
 if(!active(s,id))return 0;
 return .65*Math.min(16,Math.max(0,...s.gaiaformersOnBoard.filter(f=>f.ownerId===id).map(f=>recoveredFormerPlan(s,id,f.position)?.gain??0)));
}
const cost=(r:ExpansionRoute)=>1.4*(r.cost.ore??0)+.35*(r.cost.credits??0)+2*(r.cost.qic??0)+.6*(r.cost.power??0)+.25*(r.cost.tokens??0)+3*(r.cost.gaiaformers??0);
/** Evaluate one attainable destination, not a sum of mutually exclusive colonies.
 * Free steps/Eclipse already available before research reduce its marginal value. */
function routeImprovement(before:GameState,id:string,after:GameState){
 const old=expansionRoutes(before,id),next=expansionRoutes(after,id);
 let best=0;
 for(const r of next){
  if(!r.funded)continue;
  const previous=old.filter(x=>key(x.position)===key(r.position)&&x.funded);
  const cheaper=previous.length?Math.max(0,Math.min(...previous.map(cost))-cost(r)):0;
  const unlocked=!previous.length?4/(1+r.delay):0;
  best=Math.max(best,Math.min(6,cheaper)+unlocked);
 }
 return best;
}
const stagingCache=new WeakMap<GameState,Map<string,number>>();
/** Terraforming 0→1 does not reduce cost. At level 1 quote the NEXT discount,
 * retaining its knowledge funding requirement, without granting a free advance. */
export function terraformStagingValue(s:GameState,id:string){
 let m=stagingCache.get(s);if(!m){m=new Map();stagingCache.set(s,m);}if(m.has(id))return m.get(id)!;
 m.set(id,0);const p=player(s,id);
 if(!active(s,id)||!horizon(s)||p.research.terraforming!==1||!canAdvance(s,p,'terraforming'))return 0;
 const known=firstRoundIncome(s,p).filter(x=>x.id!=='booster').reduce((n,x)=>n+(x.income.knowledge??0),0);
 const funding=Math.max(Math.min(1,p.resources.knowledge/4),.25*Math.min(1,(p.resources.knowledge+known)/4));
 if(!funding)return 0;
 const quote={...s,players:s.players.map(q=>q.id===id?{...q,research:{...q.research,terraforming:2}}:q)};
 const score=.5*horizon(s)*funding*routeImprovement(s,id,quote);m.set(id,score);return score;
}
export function expansionDevelopmentReasons(before:GameState,id:string,after:GameState){
 const p=player(before,id),n=player(after,id);
 const changed=n.research.terraforming>p.research.terraforming||n.research.gaiaProject>p.research.gaiaProject;
 let researchExpansion=0;
 if(changed&&active(after,id)){
  // Isolate research from the acquired tile: a new +1-range technology must
  // not award its new destinations a second time to an unrelated Gaia advance.
  // This is a quote only; keep the already paid budget and acquired tile active.
  const withoutResearch:GameState={...after,players:after.players.map(q=>q.id===id?{...q,
   research:{...q.research,terraforming:p.research.terraforming,gaiaProject:p.research.gaiaProject},
   gaiaformers:{...q.gaiaformers,available:Math.min(p.gaiaformers.available,q.gaiaformers.available)},
   power:n.research.gaiaProject>p.research.gaiaProject?p.power:q.power}:q)};
  researchExpansion=horizon(before)*routeImprovement(withoutResearch,id,after);
  if(n.gaiaformers.available>p.gaiaformers.available){
   const gain=(instantFleetExpansion(after,id)?.gain??0)-(instantFleetExpansion(withoutResearch,id)?.gain??0);
   researchExpansion=Math.max(researchExpansion,horizon(before)*.6*Math.min(16,Math.max(0,gain)));
  }
 }
 return {researchExpansion,terraformStaging:terraformStagingValue(after,id)-terraformStagingValue(before,id),gaiaFollowup:gaiaFollowupValue(after,id)-gaiaFollowupValue(before,id)};
}
export function isExpansionTactic(a:GameAction){return a.type==='CHOOSE_GAIA'||a.type==='PUBLIC_ACTION'&&['tfmars-gaia','eclipse-asteroid'].includes(a.id)||a.type==='SPECIAL_ACTION'&&a.id==='booster-gaia';}
