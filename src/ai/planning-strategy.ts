/** Experimental v2 search guidance. V1 and its saved learning targets stay frozen. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction,getLegalGameActions} from '../game/actions.ts';
import {finalScoreBonuses,passPoints,upgradeCost} from '../game/main-actions.ts';
import {economyBreakdown,scoreUtility,terminalUtilities} from './economy-objective.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import {expertEstimate,actionAdvice,openingPlan,candidateHint,EXPERT_STRATEGY} from './expert-strategy.ts';
import type {StrategyAdvice} from './expert-strategy.ts';

export const PLANNING_STRATEGY='expert-strategy-v2';
export const PLANNING_POTENTIAL='planning-liquidation-potential-v2';
export const COMPETITION_STRATEGY='expert-strategy-v3';
export const NAVIGATION_STRATEGY='expert-strategy-v4';
export const TECHNOLOGY_RACE_STRATEGY='expert-strategy-v5';
export const RESEARCH_PRESSURE_STRATEGY='expert-strategy-v6';
export const ACTIVATION_STRATEGY='expert-strategy-v7';
export const POWER_CIRCULATION_STRATEGY='expert-strategy-v8';
export const EARLY_DEVELOPMENT_STRATEGY='expert-strategy-v9';
export const FLEET_INVESTMENT_STRATEGY='expert-strategy-v10';
export const EVIDENCE_SEARCH_STRATEGY='expert-strategy-v11';
export const EARLY_CHARGE_STRATEGY='expert-strategy-v12';
export const FREE_PLAN_STRATEGY='expert-strategy-v13';
export const TOKEN_PREPARATION_STRATEGY='expert-strategy-v14';
export const ROUND_HORIZON_STRATEGY='expert-strategy-v15';
export const SCORING_CONVERSION_STRATEGY='expert-strategy-v26';
export const TECHNOLOGY_RETURN_STRATEGY='expert-strategy-v25';
export const MULTI_FEDERATION_STRATEGY='expert-strategy-v24';
export const FEDERATION_BALANCE_STRATEGY='expert-strategy-v23';
export const EXPANSION_STRATEGY='expert-strategy-v22';
export const FEDERATION_PLANNING_STRATEGY='expert-strategy-v21';
export const SETUP_SEARCH_STRATEGY='expert-strategy-v20';
export const OPENING_ORDER_STRATEGY='expert-strategy-v19';
export const RESOURCE_PLANNING_STRATEGY='expert-strategy-v18';
export const ACTION_TIMING_STRATEGY='expert-strategy-v17';
export const OPPORTUNITY_STRATEGY='expert-strategy-v16';
export const usesEvidencePolicy=(v:string|undefined)=>v===SCORING_CONVERSION_STRATEGY||v===TECHNOLOGY_RETURN_STRATEGY||v===MULTI_FEDERATION_STRATEGY||v===FEDERATION_BALANCE_STRATEGY||v===EXPANSION_STRATEGY||v===FEDERATION_PLANNING_STRATEGY||v===SETUP_SEARCH_STRATEGY||v===OPENING_ORDER_STRATEGY||v===RESOURCE_PLANNING_STRATEGY||v===ACTION_TIMING_STRATEGY||v===OPPORTUNITY_STRATEGY||v===ROUND_HORIZON_STRATEGY||v===EVIDENCE_SEARCH_STRATEGY||v===EARLY_CHARGE_STRATEGY||v===FREE_PLAN_STRATEGY||v===TOKEN_PREPARATION_STRATEGY;
export const isPlanningStrategy=(v:string|undefined)=>v===PLANNING_STRATEGY||v===COMPETITION_STRATEGY||v===NAVIGATION_STRATEGY||v===TECHNOLOGY_RACE_STRATEGY||v===RESEARCH_PRESSURE_STRATEGY||v===ACTIVATION_STRATEGY||v===POWER_CIRCULATION_STRATEGY||v===EARLY_DEVELOPMENT_STRATEGY||v===FLEET_INVESTMENT_STRATEGY||usesEvidencePolicy(v);
export const supportedStrategy=(v:string)=>v===EXPERT_STRATEGY||isPlanningStrategy(v);
/** Liquidation and existing pass rewards use the same functions as the engine.
 * Future spending is valued by legal continuation, never by hoarding tokens/QIC forever. */
export function planningEstimate(s:GameState,id:string):number {
 const p=s.players.find(p=>p.id===id)!;
 if(s.round.phase==='ended')return p.resources.vp;
 const liquidation=p.resources.vp+finalScoreBonuses(s)[id]+(s.main.passed.includes(id)?0:passPoints(s,p));
 const e=economyBreakdown(s,id),horizon=Math.max(0,6-s.round.number)/5;
 // Stocks always use their real liquidation baseline. Remaining income/access is
 // a discounted forecast, not a premium that vanishes only when this player passes.
 // All rounds share this scale, including the transition from round five to six.
 return liquidation+.3*e.futureIncome+horizon*(.5*Math.max(0,e.power-.2*p.power.bowls[0])+.5*e.development);
}
export function planningAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)):StrategyAdvice {
 const old=actionAdvice(s,id,a,next,before,after),reasons={...old.reasons};
 const p=s.players.find(p=>p.id===id)!,np=next.players.find(p=>p.id===id)!;
 if(s.round.number===6){
  // In the last round actual points and the continuation dominate opening/resource priors.
  for(const k of Object.keys(reasons))delete reasons[k];
  reasons.state=after-before;
  if(a.type==='FREE_ACTION')reasons.transaction=-.05;
  if(a.type==='PASS'||a.type==='END_TURN')reasons.finish=.01;
 }
 if(a.type==='UPGRADE'&&s.round.number<=2){
  // A discounted preparation prior, not a free second action. Actual continuations
  // below still pay engine costs and give every opponent their intervening turn.
  const plan=openingPlan(s,id).opening;
  const prepared=s.structures.some(x=>x.ownerId===id&&x.type!=='mine');
  if(a.to==='tradingStation'&&!prepared){
   const target=plan==='institute'&&p.factionId!=='bescods'?'planetaryInstitute':'researchLab';
   const cost=upgradeCost(next,id,a.position,'tradingStation',target),ore=cost.ore??0,credits=cost.credits??0;
   if(np.supply[target]>0&&np.resources.ore>=ore&&np.resources.credits>=credits)reasons.preparation=plan==='institute'?12:10;
  }
 }
 return {...old,reasons,score:Object.values(reasons).reduce((n,x)=>n+x,0)};
}
export interface Continuation {state:GameState;requests:RecordedAction[];ownActions:number;complete:boolean}
/** Bounded greedy continuation through real opponent turns. It is a rollout policy,
 * not a claim that opponents must choose these moves. No state fields are forced. */
export function continueToOwnAction(input:GameState,owner:string,check:()=>void,maxRequests=24,guidance?:{hint:typeof candidateHint;advice:typeof planningAdvice;separatePublic:boolean;separateConsumables?:boolean;separateShips?:boolean;acceptAction?:(s:GameState,id:string,a:import('../game/actions.ts').GameAction)=>boolean;planAction?:(s:GameState,id:string,a:RecordedAction)=>{actions:import('../game/actions.ts').GameAction[];state:GameState}|undefined}):Continuation {
 if(input.main.passed.includes(owner))return {state:input,requests:[],ownActions:0,complete:false};
 let state=input,ownActions=0;const requests:RecordedAction[]=[];
 const firstTurn=input.action.turn;
 for(let n=0;n<maxRequests;n++){
  check();if(state.round.phase==='ended'||state.round.phase!=='action'||state.round.number!==input.round.number)break;
  if(ownActions&&state.action.turn!==firstTurn&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction)break;
  const id=actingPlayer(state),before=planningEstimate(state,id);
  let actions=getLegalGameActions(state,id);if(guidance?.acceptAction)actions=actions.filter(a=>guidance.acceptAction!(state,id,a));
  if(!actions.length)break;
  // End a completed main action before optional trades unless a forced choice remains.
  // Real root search still retains every legal conversion family.
  const end=actions.find(a=>a.type==='END_TURN');
  if(end)actions=[end];
  else {
   actions.sort((a,b)=>(guidance?.hint??candidateHint)(state,id,b)-(guidance?.hint??candidateHint)(state,id,a));
   const families=new Map<string,typeof actions>();
   for(const a of actions){const k=guidance?.separateShips&&a.type==='EXPLORE'?`EXPLORE:${a.ship}`:guidance?.separateConsumables&&(a.type==='ARTIFACT'||a.type==='SPECIAL_ACTION')?`${a.type}:${a.id}`:guidance?.separatePublic&&a.type==='PUBLIC_ACTION'?`${a.type}:${a.id}`:a.type==='UPGRADE'?`${a.type}:${a.to}`:a.type;const g=families.get(k)??[];if(g.length<2)g.push(a);families.set(k,g);}
   actions=[...families.values()].flat();
  }
  let best:{action:typeof actions[number];actions:typeof actions;state:GameState;score:number}|undefined;
  for(const action of actions){check();const plan=guidance?.planAction?.(state,id,action),next=plan?.state??executeGameAction(state,{...action,holdTurn:true});next.history=[];
   const score=(guidance?.advice??planningAdvice)(state,id,action,next,before,planningEstimate(next,id)).score;
   if(!best||score>best.score)best={action,actions:plan?.actions??[{...action,holdTurn:true}],state:next,score};
  }
  if(!best)break;
  const main=best.actions.some(a=>!['FREE_ACTION','END_TURN','RESOLVE_POWER'].includes(a.type))&&!state.main.pending.length;
  if(id===owner&&main)ownActions++;
  requests.push(...best.actions);state=best.state;
 }
 return {state,requests,ownActions,complete:ownActions>0&&(state.round.phase==='ended'||!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction)};
}

/** Both training labels and inference must use this versioned potential. */
export function planningEconomy(s:GameState,id:string){
 const e=economyBreakdown(s,id),estimate=planningEstimate(s,id);
 return {...e,version:PLANNING_POTENTIAL,estimate,potential:s.round.phase==='ended'?0:scoreUtility(estimate)};
}
export function planningPotentials(s:GameState){return s.players.map(p=>planningEconomy(s,p.id).potential);}
export function planningTransition(before:GameState,after:GameState,weight=1){
 const prev=planningPotentials(before),next=before.players.map(p=>planningEconomy(after,p.id).potential);
 const terminal=after.round.phase==='ended'&&before.round.phase!=='ended'?terminalUtilities(before.players.map(p=>after.players.find(q=>q.id===p.id)!.resources.vp)):before.players.map(()=>0);
 return {before:prev,after:next,delta:next.map((v,i)=>weight*(v-prev[i])),terminal,reward:next.map((v,i)=>terminal[i]+weight*(v-prev[i]))};
}
