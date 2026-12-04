/** V25: conditional scoring runway, never a minimum VP grant or legality rule. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {colonyCounts} from '../game/effects.ts';
import {upgradeCost,upgradeTargets} from '../game/main-actions.ts';
import {technologyValue,candidateHint} from './expert-strategy.ts';
import {multiFederationEstimate,multiFederationAdvice} from './multi-federation.ts';
import {planningEconomy} from './planning-strategy.ts';
import {scoreUtility,terminalUtilities} from './economy-objective.ts';
import {completeOpeningEffect} from './opening-evaluation.ts';

export const TECHNOLOGY_RETURN_POTENTIAL='technology-return-potential-v1';
const active=(s:GameState,id:string)=>s.round.phase!=='ended'&&!(s.round.number===6&&s.main.passed.includes(id));
export function passTechnologyPoints(s:GameState,id:string,tech:string){
 const c=colonyCounts(s,id);
 const values:Record<string,number>={'pass-labs':3*c.labs,'pass-federations':3*c.federations,'pass-types':c.types,'pass-asteroid':2*c.asteroid,'pass-deep':3*c.deep};
 return values[tech]??0;
}
/** The CURRENT pass is already in planningEstimate. Future boosters are unknown.
 * Keep this separate from earned VP so passing never pays the same reward twice. */
export function ownedTechnologyRunway(s:GameState,id:string){
 if(!active(s,id))return 0;
 return s.main.technologies[id].filter(t=>!t.covered&&s.main.technologySlots.some(x=>x.id===t.id&&x.advanced)).reduce((sum,t)=>{
  if(t.id.startsWith('pass-'))return sum+passTechnologyPoints(s,id,t.id)*Math.max(0,6-s.round.number);
  // Event opportunities are uncertain; retain half the existing bounded
  // estimate. Immediate and income effects are already scored by the engine.
  if(t.id.startsWith('event-'))return sum+.5*technologyValue(s,id,t.id,false);
  return sum;
 },0);
}
/** Cheapest observable acquisition budget. Does not execute hypothetical actions,
 * refill resources, consume future income, or imply opponents leave shared spaces. */
function acquisitionReadiness(s:GameState,id:string){
 const p=s.players.find(p=>p.id===id)!;
 if(s.main.pending.some(x=>x.playerId===id&&x.kind==='technology'))return 1;
 const costs:{ore?:number;credits?:number;qic?:number;turns:number}[]=[];
 const publicId=s.map.rulesMode==='base'?'qic-tech':'rebellion-tech';
 if((s.map.rulesMode==='base'||s.main.explored[id].includes('rebellion'))&&!s.main.used.includes(publicId))costs.push({qic:s.map.rulesMode==='base'?4:3,turns:1});
 for(const x of s.structures.filter(x=>x.ownerId===id&&!x.shared&&!x.lost))for(const to of upgradeTargets(s,id,x.type)){
  if(!['researchLab','academy'].includes(to)||p.supply[to]<=0)continue;
  costs.push({...upgradeCost(s,id,x.position,x.type,to),turns:1});
 }
 return Math.max(.1,...costs.map(c=>{
  const shortage=Math.max(0,(c.ore??0)-p.resources.ore)*.5+Math.max(0,(c.credits??0)-p.resources.credits)*.15+Math.max(0,(c.qic??0)-p.resources.qic)*.7;
  return 1/(1+.4*c.turns+shortage);
 }));
}
export interface TechnologyOpportunity {tile:string;returnVP:number;readiness:number;value:number}
const opportunities=new WeakMap<GameState,Map<string,TechnologyOpportunity[]>>();
/** Best SINGLE available target, including the extra fleet slot. Partial readiness
 * is a discounted investment signal, not a claim that a complete route is legal. */
export function technologyOpportunities(s:GameState,id:string):TechnologyOpportunity[]{
 let byId=opportunities.get(s);if(!byId){byId=new Map();opportunities.set(s,byId);}const cached=byId.get(id);if(cached)return cached;
 const out:TechnologyOpportunity[]=[];byId.set(id,out);
 if(!active(s,id)||s.placement.status!=='complete')return out;
 const p=s.players.find(p=>p.id===id)!;
 const green=s.main.federationTokens[id].some(t=>t.green),basic=s.main.technologies[id].some(t=>!t.covered&&!s.main.technologySlots.some(x=>x.id===t.id&&x.advanced));
 const acquire=acquisitionReadiness(s,id);
 for(const t of s.main.technologySlots.filter(t=>t.advanced&&t.remaining>0&&!s.main.technologies[id].some(x=>x.id===t.id))){
  // Resource/action tiles keep their existing economic evaluation; do not label
  // resource utility as direct VP or impose the VP benchmark on those tiles.
  if(t.id.startsWith('action-')||t.id==='sectors-ore')continue;
  const returnVP=technologyValue(s,id,t.id);if(returnVP<=0)continue;
  const qualification=t.track?[0,.08,.22,.55,1,1][p.research[t.track]]:s.map.playerCount===2?Math.min(1,p.resources.vp/25):Math.min(1,s.main.explored[id].length/3);
  const rivals=s.players.filter(q=>q.id!==id&&!s.main.passed.includes(q.id)&&s.main.federationTokens[q.id].some(x=>x.green)&&s.main.technologies[q.id].some(x=>!x.covered&&!s.main.technologySlots.some(y=>y.id===x.id&&y.advanced))&&(t.track?q.research[t.track]>=4:s.map.playerCount===2?q.resources.vp>=25:s.main.explored[q.id].length>=3)).length;
  const readiness=qualification*(green?1:.2)*(basic?1:.3)*acquire/(1+rivals*.4);
  // Never inflate a 6-point tile to the user's 10~20 benchmark; no additive tile-count reward.
  out.push({tile:t.id,returnVP,readiness,value:Math.min(12,returnVP*.35)*readiness});
 }
 return out.sort((a,b)=>b.value-a.value);
}
export const technologyPreparation=(s:GameState,id:string)=>technologyOpportunities(s,id)[0]?.value??0;
export const technologyReturnPotential=(s:GameState,id:string)=>ownedTechnologyRunway(s,id)+technologyPreparation(s,id);
export const technologyReturnEstimate=(s:GameState,id:string)=>multiFederationEstimate(s,id)+technologyReturnPotential(s,id);
export function technologyReturnAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number,completionEstimate=technologyReturnEstimate){
 const old=multiFederationAdvice(s,id,a,n,undefined,undefined,completionEstimate),reasons={...old.reasons};
 // Re-evaluate pending outcomes with the same estimator, rather than valuing the
 // first tech choice with one function and its subsequent research with another.
 const done=n.main.pending.length?completeOpeningEffect(n,id,completionEstimate):undefined;
 if(done)reasons.completedEffect=multiFederationEstimate(done.state,id)-multiFederationEstimate(n,id);
 const after=done?.state??n;
 reasons.technologyRunway=ownedTechnologyRunway(after,id)-ownedTechnologyRunway(s,id);
 reasons.technologyPreparation=technologyPreparation(after,id)-technologyPreparation(s,id);
 return {...old,reasons,score:Object.values(reasons).reduce((a,b)=>a+b,0)};
}
/** Cheap ordering only. Full evaluation uses before/after state, not this bonus. */
export function technologyReturnHint(s:GameState,id:string,a:RecordedAction){
 let value=candidateHint(s,id,a);
 if(a.type==='UPGRADE'&&a.to==='academy'&&s.structures.some(x=>x.ownerId===id&&x.position.q===a.position.q&&x.position.r===a.position.r&&x.type==='researchLab')&&s.main.technologies[id].some(t=>t.id==='pass-labs'&&!t.covered))value-=3*Math.max(0,7-s.round.number-(s.main.passed.includes(id)?1:0));
 if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track){
  const tile=s.main.technologySlots.find(t=>t.advanced&&t.track===a.track&&t.remaining>0),p=s.players.find(p=>p.id===id)!;
  if(tile&&p.research[a.track]<4)value+=Math.min(8,technologyValue(s,id,tile.id)*.2);
 }
 return value;
}
/** Shared training/inference Phi; actual terminal wins and scores remain unchanged. */
export function technologyReturnEconomy(s:GameState,id:string){
 const base=planningEconomy(s,id),technologyRunway=ownedTechnologyRunway(s,id),technologyGoal=technologyPreparation(s,id),estimate=base.estimate+technologyRunway+technologyGoal;
 return {...base,version:TECHNOLOGY_RETURN_POTENTIAL,technologyRunway,technologyGoal,estimate,potential:s.round.phase==='ended'?0:scoreUtility(estimate)};
}
export const technologyReturnPotentials=(s:GameState)=>s.players.map(p=>technologyReturnEconomy(s,p.id).potential);
export function technologyReturnTransition(before:GameState,after:GameState,weight=1){
 const prev=technologyReturnPotentials(before),next=before.players.map(p=>technologyReturnEconomy(after,p.id).potential);
 const terminal=after.round.phase==='ended'&&before.round.phase!=='ended'?terminalUtilities(before.players.map(p=>after.players.find(q=>q.id===p.id)!.resources.vp)):before.players.map(()=>0);
 return {before:prev,after:next,delta:next.map((v,i)=>weight*(v-prev[i])),terminal,reward:next.map((v,i)=>terminal[i]+weight*(v-prev[i]))};
}
