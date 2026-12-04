/** V19: protect the early Brainstone and compare purposeful burn/use sequences. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {PUBLIC_SPACES} from '../game/main-actions.ts';
import {efficientActionPlan,allowEfficientAction} from './opportunity-strategy.ts';
import type {FreeActionPlan} from './free-action-plan.ts';
import {tokenOutlook} from './token-preparation.ts';
import {openingPlan as openingPreference} from './expert-strategy.ts';
import {resourceHint} from './resource-planning.ts';
import {keepsEarlyBrainstone,openingEstimate,openingActionAdvice,completeOpeningEffect} from './opening-evaluation.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const bind=(s:GameState,a:GameAction):GameAction=>({...a,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
/** A narrow safety predicate also used by rollouts and mandatory completions. */
export function openingSafety(s:GameState,id:string,a:GameAction){
 const p=player(s,id);
 if(p.factionId!=='taklons'||s.round.number>2||typeof p.power.brainstone!=='number')return true;
 if(!['EXPLORE','GAIA_PROJECT','CHOOSE_GAIA','CHOOSE_RANGE','ARTIFACT','FORM_FEDERATION','FREE_ACTION'].includes(a.type))return true;
 try{return keepsEarlyBrainstone(s,id,executeGameAction(s,{...a,holdTurn:true}));}catch{return false;}
}
function sequence(s:GameState,id:string,raw:GameAction[],reason:FreeActionPlan['reason']):FreeActionPlan|undefined{
 let state=s,beforeGoal=s;const actions:GameAction[]=[];
 for(const a of raw){const request=bind(state,a);if(!previewGameAction(state,request).legal||!openingSafety(state,id,request))return;beforeGoal=state;state=executeGameAction(state,request);state.history=[];actions.push(request);}
 return {state,beforeGoal,actions,reason,score:0};
}
const cache=new WeakMap<GameState,Map<string,FreeActionPlan|undefined>>();
export function openingActionPlan(s:GameState,id:string,a:RecordedAction):FreeActionPlan|undefined{
 if(a.type!=='FREE_ACTION')return;
 let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}const k=JSON.stringify(a);if(m.has(k))return m.get(k);m.set(k,undefined);
 let best=efficientActionPlan(s,id,a);
 if(best&&!keepsEarlyBrainstone(s,id,best.state))best=undefined;
 const p=player(s,id),eligible=p.factionId==='taklons'&&s.round.number<=2&&s.round.phase==='action'&&!s.main.pending.length&&!s.action.pendingPower.length&&!s.main.passed.includes(id)&&s.action.currentPlayerId===id;
 if(!eligible||!((a.id==='burn-brainstone'&&p.power.brainstone===1&&(a.count??1)===1)||(a.id.startsWith('power-')&&p.power.brainstone===2))){m.set(k,best);return best;}
 const first=sequence(s,id,[a],'brainstone-cycle');if(!first){m.set(k,best);return best;}
 const candidates:FreeActionPlan[]=[];
 if(a.id==='burn-brainstone'){
  // At most two additional ordinary burns, never ore->token purchases. Counts are
  // engine-validated and the Brainstone must be spent in this same sequence.
  for(let count=0;count<=2;count++){
   const prefix=sequence(s,id,[a,...(count?[{...a,id:'burn',count}]:[])],'brainstone-cycle');if(!prefix)continue;
   const after=prefix.state;
   if(!s.main.postAction)for(const goal of getLegalGameActions(after,id)){
    if(goal.type!=='PUBLIC_ACTION'||!PUBLIC_SPACES.find(x=>x.id===goal.id)?.cost.power||goal.useBrainstone===false)continue;
    const plan=sequence(s,id,[...prefix.actions,{...goal,useBrainstone:true}],'fund-main-action');
    if(plan&&player(plan.state,id).power.brainstone===0)candidates.push(plan);
   }
   // Exact three-power ore conversion. No partial Brainstone or fictitious change.
   const exchange:GameAction={type:'FREE_ACTION',id:'power-ore',playerId:id,turn:after.action.turn,revision:after.main.revision,useBrainstone:true,holdTurn:true};
   const plan=sequence(s,id,[...prefix.actions,exchange],'brainstone-cycle');
   if(plan&&player(plan.state,id).power.brainstone===0)candidates.push(plan);
  }
 }else if(player(first.state,id).power.brainstone===0)candidates.push(first);
 const worth=(plan:FreeActionPlan)=>{
  const done=completeOpeningEffect(plan.state,id);if(!done)return -Infinity;
  return openingEstimate(done.state,id)-openingEstimate(s,id)+(plan.reason==='fund-main-action'?2:0);
 };
 let bestScore=best?worth(best):-Infinity;
 for(const plan of candidates){
  const next=player(plan.state,id),received=next.resources.ore-p.resources.ore;
  if(plan.reason==='brainstone-cycle'){
   if(received<=0)continue; // Do not burn for capped rewards or a stock-neutral cycle.
   // If a public action can spend this Brainstone now, preserve it for that choice.
   if(!s.main.postAction&&getLegalGameActions(s,id).some(x=>x.type==='PUBLIC_ACTION'&&x.useBrainstone!==false&&PUBLIC_SPACES.find(y=>y.id===x.id)?.cost.power))continue;
  }
  const outlook=tokenOutlook(s,id),spent=typeof p.power.brainstone==='number'&&next.power.brainstone===0;
  const bonus=spent?Math.min(4,1+outlook.expectedPassive):0;
  const score=worth(plan)+bonus;
  if(score>0&&score>bestScore){plan.score=score;plan.evidence={brainstoneBefore:p.power.brainstone as number,brainstoneAfter:0,expectedPassive:outlook.expectedPassive,ordinaryTokensSpent:p.power.bowls.reduce((x,y)=>x+y,0)-next.power.bowls.reduce((x,y)=>x+y,0),cycleBonus:bonus};best=plan;bestScore=score;}
 }
 m.set(k,best);return best;
}
export const allowOpeningAction=(s:GameState,id:string,a:GameAction)=>openingSafety(s,id,a)&&(a.type==='FREE_ACTION'?!!openingActionPlan(s,id,a):allowEfficientAction(s,id,a));
export function openingAdvice(s:GameState,id:string,a:RecordedAction,n:GameState){
 const plan=a.type==='FREE_ACTION'?openingActionPlan(s,id,a):undefined;
 if(!plan)return openingActionAdvice(s,id,a,n);
 if(plan.reason==='brainstone-cycle')return {score:plan.score,reasons:{brainstoneCycle:plan.score},opening:openingPreference(s,id).opening};
 if(plan.reason==='fund-main-action'&&plan.beforeGoal){
  const goal=plan.actions.at(-1)!,base=openingActionAdvice(plan.beforeGoal,id,goal,plan.state),reasons:Record<string,number>={...base.reasons,preparationCost:openingEstimate(plan.beforeGoal,id)-openingEstimate(s,id),brainstoneCycle:plan.evidence?.cycleBonus??0};
  return {...base,reasons,score:Object.values(reasons).reduce((sum,x)=>sum+x,0)};
 }
 return openingActionAdvice(s,id,a,n);
}
export function openingHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='FREE_ACTION'){const plan=openingActionPlan(s,id,a);return plan?openingAdvice(s,id,a,plan.state).score:resourceHint(s,id,a);}
 if(a.type!=='place-initial-structure'&&['UPGRADE','BUILD_MINE','PUBLIC_ACTION','SPECIAL_ACTION','CHOOSE_MINE','CHOOSE_RANGE','CHOOSE_TECH','CHOOSE_FEDERATION','EXPLORE'].includes(a.type))return openingActionAdvice(s,id,a,executeGameAction(s,{...a,holdTurn:true})).score;
 return resourceHint(s,id,a);
}
