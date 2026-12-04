/** V16: complete reward choices and account for resources that enable other actions. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {previewBuildMine,getLegalActions as legalMines} from '../game/build-mine.ts';
import {spendablePower} from './expert-strategy.ts';
import {key} from '../map/hex.ts';
import {completedEffect} from './activation-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';
import {preparedActionPlan,preparedActionAdvice,preparedActionHint,allowPreparedAction,tokenOutlook} from './token-preparation.ts';

const h=(s:GameState)=>Math.max(0,6-s.round.number)/5;
const view=(s:GameState,id:string):GameState=>({...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
const bind=(s:GameState,a:GameAction):GameAction=>({...a,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
const cache=new WeakMap<GameState,Map<string,ReturnType<typeof preparedActionPlan>>>();
/** This is an affordability view of the next own action, not a simulated future turn. */
function lostPublicOptions(s:GameState,n:GameState,id:string){
 const before=view(s,id),after=view(n,id);
 return getLegalGameActions(before,id).filter(a=>a.type==='PUBLIC_ACTION').filter(a=>!previewGameAction(after,bind(after,a)).legal).map(a=>a.type==='PUBLIC_ACTION'?a.id:'');
}
export function efficientActionPlan(s:GameState,id:string,a:RecordedAction){
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}const k=JSON.stringify(a);if(entries.has(k))return entries.get(k);
 const plan=preparedActionPlan(s,id,a);entries.set(k,plan);
 if(!plan||plan.reason!=='charge-capacity')return plan;
 // Opening room for charging is not permission to sacrifice a usable shared action.
 // No main-action funding or final liquidation is excluded by this guard.
 const deny=()=>{entries!.set(k,undefined);return undefined;};
 if(s.round.number===6||tokenOutlook(s,id).expectedPassive<=0||lostPublicOptions(s,plan.state,id).length)return deny();
 const spent=spendablePower(s,id)-spendablePower(plan.state,id);
 for(const alternative of getLegalGameActions(s,id)){
  if(alternative.type!=='FREE_ACTION'||!alternative.id.startsWith('power-'))continue;
  const other=preparedActionPlan(s,id,alternative);
  if(other?.reason==='charge-capacity'&&spendablePower(s,id)-spendablePower(other.state,id)<spent&&!lostPublicOptions(s,other.state,id).length)return deny();
 }
 return plan;
}
export const allowEfficientAction=(s:GameState,id:string,a:GameAction)=>a.type==='FREE_ACTION'?!!efficientActionPlan(s,id,a):allowPreparedAction(s,id,a);
/** Actual paid steps, not total ore or a guess based on planet colour. Human legality is unchanged. */
export function mineOpportunity(s:GameState,id:string,a:RecordedAction):Record<string,number>{
 let p:ReturnType<typeof previewBuildMine>;
 if(a.type==='BUILD_MINE')p=previewBuildMine(s,a);
 else if((a.type==='CHOOSE_MINE'||a.type==='CHOOSE_RANGE'&&a.action==='mine')&&a.position&&previewGameAction(s,a).legal){
  const pending=s.main.pending[0],bonus={...pending?.bonus,...(s.round.phase==='gaia'?{gaiaPhase:true}:{})};
  const before=view(s,id);p=previewBuildMine(before,{type:'BUILD_MINE',playerId:id,position:a.position,turn:before.action.turn,revision:before.main.revision},bonus);
 }else return {};
 if(!p.legal)return {};
 const cost=p.cost.terraforming;
 return {paidTerraformOpportunity:-(cost.ore/cost.orePerStep)*Math.max(0,cost.orePerStep-1)*(1+2*h(s))||0,paidRangeOpportunity:-p.cost.range.qic*2*h(s)||0};
}
const stations=new WeakMap<GameState,Map<string,number>>();
export function stationOpportunity(s:GameState,id:string,a:RecordedAction,n:GameState){
 if(a.type!=='SPECIAL_ACTION'||a.id!=='ivits'||n.spaceStations.length<=s.spaceStations.length)return 0;
 let entries=stations.get(s);if(!entries){entries=new Map();stations.set(s,entries);}const k=JSON.stringify(a);if(entries.has(k))return entries.get(k)!;
 const before=view(s,id),after=view(n,id),old=new Map(legalMines(before,id).map(a=>[key(a.position),a.cost.total.qic]));
 const access=legalMines(after,id).reduce((v,m)=>v+(!old.has(key(m.position))?1:Math.max(0,old.get(key(m.position))!-m.cost.total.qic)*.5),0);
 // One real federation power plus bounded access value, not imaginary income/VP.
 const qicSpent=s.players.find(p=>p.id===id)!.resources.qic-n.players.find(p=>p.id===id)!.resources.qic;
 const score=(1.5+Math.min(5,access))*(.5+h(s))-qicSpent*2;
 entries.set(k,score);return score;
}
const completions=new WeakMap<GameState,Map<string,GameState|undefined>>();
export function completeChoice(n:GameState,id:string){
 let m=completions.get(n);if(!m){m=new Map();completions.set(n,m);}if(!m.has(id))m.set(id,n.main.pending.length?completedEffect(n,id):n);return m.get(id);
}
/** Used by both tree guidance and the cheap round rollout. */
export function opportunityAdjustments(s:GameState,id:string,a:RecordedAction,n:GameState):Record<string,number>{
 const reasons={...mineOpportunity(s,id,a)};
 if(a.type==='SPECIAL_ACTION'&&a.id==='ivits')reasons.stationAccess=stationOpportunity(s,id,a,n);
 if(a.type==='CHOOSE_TECH'||a.type==='CHOOSE_FEDERATION'){
  const done=completeChoice(n,id);reasons.choiceCompletion=done?planningEstimate(done,id)-planningEstimate(n,id):0;
 }
 return reasons;
}
export function opportunityAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number){
 const base=preparedActionAdvice(s,id,a,n),reasons:Record<string,number>={...base.reasons,...opportunityAdjustments(s,id,a,n)};
 const plan=a.type==='FREE_ACTION'?efficientActionPlan(s,id,a):undefined;
 if(plan?.reason==='fund-main-action'&&plan.beforeGoal)Object.assign(reasons,opportunityAdjustments(plan.beforeGoal,id,plan.actions.at(-1)!,plan.state));
 return {...base,reasons,score:Object.values(reasons).reduce((sum,x)=>sum+x,0)};
}
export function opportunityHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='BUILD_MINE')return preparedActionHint(s,id,a)+Object.values(mineOpportunity(s,id,a)).reduce((sum,x)=>sum+x,0);
 if(a.type==='CHOOSE_TECH'||a.type==='CHOOSE_FEDERATION'||a.type==='SPECIAL_ACTION'&&a.id==='ivits'){
  const n=executeGameAction(s,{...a,holdTurn:true});n.history=[];return opportunityAdvice(s,id,a,n).score;
 }
 const plan=a.type==='FREE_ACTION'?efficientActionPlan(s,id,a):undefined;
 return plan?opportunityAdvice(s,id,a,plan.state).score:preparedActionHint(s,id,a);
}
