/** V13: free actions fund a concrete main action and commit with that action.
 * No speculative token inventory or independent random conversion chains. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {openingPlan} from './expert-strategy.ts';
import {structurePower} from '../game/effects.ts';
import {federationProposals} from './federation-candidates.ts';
import {finalScoreBonuses} from '../game/main-actions.ts';
import {conversionRoute} from './power-circulation-strategy.ts';
import {allowEarlyChargeAction} from './early-charge-policy.ts';
import {completedEffect} from './activation-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';
import {fleetInvestmentAdvice,fleetInvestmentHint} from './fleet-investment-strategy.ts';
type Free=Extract<GameAction,{type:'FREE_ACTION'}>;
export interface FreeActionPlan {reason:'fund-main-action'|'charge-capacity'|'final-liquidation'|'prepare-token-cycle'|'brainstone-cycle';actions:GameAction[];state:GameState;beforeGoal?:GameState;score:number;evidence?:Record<string,number>}
const cache=new WeakMap<GameState,Map<string,FreeActionPlan|undefined>>();
const bind=(s:GameState,id:string,a:GameAction):GameAction=>({...a,playerId:id,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
const run=(s:GameState,id:string,a:GameAction)=>{const n=executeGameAction(s,bind(s,id,a));n.history=[];return n;};
function sequence(s:GameState,id:string,raw:GameAction[],reason:FreeActionPlan['reason']):FreeActionPlan{
 let state=s,beforeGoal:GameState|undefined;const actions:GameAction[]=[];
 for(const a of raw){beforeGoal=state;const request=bind(state,id,a);actions.push(request);state=run(state,id,request);}
 return {actions,state,beforeGoal,reason,score:0};
}
const finalPoints=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!.resources.vp+finalScoreBonuses(s)[id];
function compute(s:GameState,id:string,a:Free):FreeActionPlan|undefined{
 if(s.round.phase!=='action'||s.main.pending.length||s.action.pendingPower.length||s.action.currentPlayerId!==id||s.main.passed.includes(id))return;
 const p=s.players.find(p=>p.id===id)!;let after:GameState;
 try{after=run(s,id,a);}catch{return;}
 if(!s.main.postAction){
  const route=conversionRoute(s,id,a);
  if(route){const plan=sequence(s,id,[a,...(route.exchange?[route.exchange]:[]),route.goal],'fund-main-action');plan.score=route.score;return plan;}
  // Research/navigation/Gaia and faction actions are also legitimate destinations.
  // Only newly affordable goals requiring the requested quantity are considered.
  let less:GameState;try{less=(a.count??1)===1?s:run(s,id,{...a,count:(a.count??1)-1});}catch{return;}
  let checked=0,best:FreeActionPlan|undefined;
  const goals=getLegalGameActions(after,id);
  if((a.id.endsWith('token')||a.id.startsWith('burn'))&&s.structures.filter(x=>x.ownerId===id).reduce((n,x)=>n+structurePower(s,x),0)>=6)goals.push(...federationProposals(after,id,{maxGroups:2,maxSubsets:4,maxRoots:4,maxRoutes:1},()=>{}).actions);
  for(const goal of goals){
   if(['FREE_ACTION','PASS','END_TURN','RESOLVE_POWER'].includes(goal.type)||previewGameAction(s,bind(s,id,goal)).legal||previewGameAction(less,bind(less,id,goal)).legal)continue;
   // Federation routes are proposals, not validated legal actions. Being illegal
   // before funding does not imply they become legal afterwards: burning can leave
   // too few tokens, and a route may violate the minimum-satellite rules.
   if(!previewGameAction(after,bind(after,id,goal)).legal)continue;
   if(checked++>=12)break;
   const plan=sequence(s,id,[a,goal],'fund-main-action'),done=completedEffect(plan.state,id);if(!done)continue;
   plan.score=planningEstimate(after,id)-planningEstimate(s,id)+fleetInvestmentAdvice(after,id,plan.actions[1],plan.state).score+planningEstimate(done,id)-planningEstimate(plan.state,id);
   if(plan.score>0&&(!best||plan.score>best.score))best=plan;
  }
  if(best)return best;
 }
 // After a main action, defer preparations until the next own turn. Two concrete
 // exceptions remain: empty a full bowl III for charging, or increase final VP.
 if(s.round.number===6){
  if(finalPoints(after,id)>finalPoints(s,id)){const plan=sequence(s,id,[a],'final-liquidation');plan.score=finalPoints(after,id)-finalPoints(s,id);return plan;}
  if(a.id.startsWith('burn'))for(let count=1;count<=15;count++){
   try{const plan=sequence(s,id,[a,{...a,id:'power-credit',count}],'final-liquidation');plan.score=finalPoints(plan.state,id)-finalPoints(s,id);if(plan.score>0)return plan;}catch{break;}
  }
 }
 const np=after.players.find(p=>p.id===id)!;
 const capacity=p.power.bowls[0]*2+p.power.bowls[1]+(p.power.brainstone===0?2:p.power.brainstone===1?1:0);
 if(s.round.number<6&&capacity===0&&(a.count??1)===1&&a.id.startsWith('power-')&&['ore','credits','knowledge','qic'].some(k=>np.resources[k as keyof typeof p.resources]>p.resources[k as keyof typeof p.resources])){
  const plan=sequence(s,id,[a],'charge-capacity');plan.score=.1;return plan;
 }
}
export function freeActionPlan(s:GameState,id:string,a:RecordedAction):FreeActionPlan|undefined{
 if(a.type!=='FREE_ACTION')return;
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}const key=JSON.stringify([id,a.id,a.count??1,a.useBrainstone,a.powerExchange]);
 if(!entries.has(key))entries.set(key,compute(s,id,a));return entries.get(key);
}
export function allowPlannedAction(s:GameState,id:string,a:GameAction):boolean{
 return a.type==='FREE_ACTION'?!!freeActionPlan(s,id,a):allowEarlyChargeAction(s,id,a);
}
export function plannedActionAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number){
 const plan=freeActionPlan(s,id,a);if(!plan)return fleetInvestmentAdvice(s,id,a,n);
 if(plan.reason!=='fund-main-action')return {score:plan.score,reasons:{[plan.reason]:plan.score},opening:openingPlan(s,id).opening};
 const goal=plan.actions.at(-1)!,base=fleetInvestmentAdvice(plan.beforeGoal!,id,goal,plan.state);
 const reasons={...base.reasons,preparationCost:planningEstimate(plan.beforeGoal!,id)-planningEstimate(s,id)};
 return {...base,reasons,score:Object.values(reasons).reduce((n,v)=>n+v,0)};
}
export function plannedActionHint(s:GameState,id:string,a:RecordedAction){
 const plan=freeActionPlan(s,id,a);return plan?plannedActionAdvice(s,id,a,plan.state).score:fleetInvestmentHint(s,id,a);
}
