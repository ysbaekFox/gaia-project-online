/** Bounded state screening retains actual costs and mandatory reward effects.
 * It omits multi-turn races, not the economic consequences of this request. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {tacticalStateDelta} from './tactical-state.ts';
import {cachedTacticalEffect} from './technology-choices.ts';
import {candidateHint,openingPlan} from './expert-strategy.ts';
import {opportunityAdjustments} from './opportunity-strategy.ts';
import {committedUpgradeCost} from './federation-balance.ts';
import {powerActionUseReasons} from './power-action-use.ts';
export function screenedAdvice(s:GameState,id:string,a:GameAction,next:GameState){
 if(next.main.pending[0]?.playerId===id||['CHOOSE_TECH','CHOOSE_RESEARCH','RESEARCH'].includes(a.type)){
  const completed=cachedTacticalEffect(s,id,a);
  if(completed){
   const reasons:Record<string,number>={...completed.reasons,...powerActionUseReasons(s,id,a),screenedCompletion:0};
   return {score:Object.values(reasons).reduce((v,x)=>v+x,0),reasons,opening:openingPlan(s,id).opening};
  }
 }
 const reasons:Record<string,number>={...tacticalStateDelta(s,id,next),...opportunityAdjustments(s,id,a,next),...powerActionUseReasons(s,id,a),committedUpgrade:-committedUpgradeCost(s,id,next),screeningHint:candidateHint(s,id,a)*.15};
 return {score:Object.values(reasons).reduce((v,x)=>v+x,0),reasons,opening:openingPlan(s,id).opening};
}
/** Non-spatial choices are distinct effects, not a second copy of one action.
 * Pass also needs its full forgone-work/next-booster assessment. */
export function requiresCompleteComparison(a:GameAction){
 // A station's purpose is its next colony/federation, not an immediate reward.
 // Compare every location with the same full guide before final selection.
 return a.type==='SPECIAL_ACTION'&&a.id==='ivits'||a.type==='SELECT_BOOSTER'||a.type==='PASS'||a.type.startsWith('CHOOSE_')||a.type==='RESOLVE_INCOME'||a.type==='RESOLVE_POWER'||a.type==='GAIA_RETURN';
}
