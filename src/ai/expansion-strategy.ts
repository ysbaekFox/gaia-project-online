/** V22 guidance: engine-costed expansion routes and contested fleet access. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {Axial} from '../map/hex.ts';
import {applyInitialPlacement,currentStep} from '../game/setup.ts';
import {executeGameAction} from '../game/actions.ts';
import {quoteBuildMines} from '../game/build-mine.ts';
import {federationAdvice,federationHint,federationEstimate} from './federation-planning.ts';
import {openingActionPlan} from './opening-policy.ts';
import {completeOpeningEffect} from './opening-evaluation.ts';
import {initialPlacementEvaluation} from './placement.ts';
import {expansionPotential,expansionRoutes,opportunityView,shipOpportunities} from './expansion-opportunities.ts';
export const expansionEstimate=(s:GameState,id:string)=>federationEstimate(s,id)+expansionPotential(s,id);
/** A small early-action prior for useful free steps. Real costs/income remain in
 * the state delta. No bonus for unused steps, upgrade menus or an illegal mine. */
export function freeTerraformPriority(s:GameState,id:string,a:RecordedAction,n?:GameState){
 const h=Math.max(0,6-s.round.number)/5;if(!h)return 0;
 if(a.type==='PUBLIC_ACTION'||a.type==='SPECIAL_ACTION'){
  if(!['power-terraform1','power-terraform2','tfmars-terraform','booster-terraform'].includes(a.id))return 0;
  return Math.max(0,...expansionRoutes(s,id).filter(r=>r.source===a.id&&r.funded).map(r=>r.savedOre*.9*h));
 }
 if(a.type==='CHOOSE_MINE'&&a.position&&s.main.pending[0]?.bonus?.steps&&n){
  const v=opportunityView(s,id),q=quoteBuildMines(v,[{type:'BUILD_MINE',playerId:id,turn:v.action.turn,position:a.position}],s.main.pending[0].bonus)[0];
  return q?Math.min(q.cost.terraforming.steps,s.main.pending[0].bonus.steps)*q.cost.terraforming.orePerStep*.9*h:0;
 }
 return 0;
}
export function expansionAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number,deferCompletion=false){
 const base=federationAdvice(s,id,a,n,undefined,undefined,deferCompletion),reasons:Record<string,number>={...base.reasons};
 const plan=a.type==='FREE_ACTION'?openingActionPlan(s,id,a):undefined;
 const before=plan?.reason==='fund-main-action'?plan.beforeGoal!:s,goal=plan?.reason==='fund-main-action'?plan.actions.at(-1)!:a;
 const effect=plan?.reason==='fund-main-action'?plan.state:n;
 reasons.expansionOptions=expansionPotential(effect,id)-expansionPotential(s,id);
 const done=!deferCompletion&&effect.main.pending.length?completeOpeningEffect(effect,id,expansionEstimate):undefined;
 if(done){delete reasons.federationReward;reasons.completedEffect=expansionEstimate(done.state,id)-expansionEstimate(effect,id);}
 let priority=freeTerraformPriority(before,id,goal,effect);
 // Use the chosen completed target, not the best unrelated candidate's saving.
 if(done&&(goal.type==='PUBLIC_ACTION'||goal.type==='SPECIAL_ACTION')&&priority){
  const chosen=done.actions.find(x=>x.type==='CHOOSE_MINE'&&x.position);
  priority=chosen?freeTerraformPriority(effect,id,chosen,done.state):0;
 }
 if(priority)reasons.freeTerraformExpansion=priority;
 if(a.type==='place-initial-structure'){
  const old=initialPlacementEvaluation(s,id,a.position);
  // Replace the old colour-count term while retaining neighbor/spacing preferences.
  reasons.expansionPlacement=.3*(expansionPotential(n,id)*2-Math.min(12,old.expansion));
 }
 return {...base,reasons,score:Object.values(reasons).reduce((v,x)=>v+x,0)};
}
export function expansionHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='FREE_ACTION'){const plan=openingActionPlan(s,id,a);return plan?expansionAdvice(s,id,a,plan.state).score:federationHint(s,id,a);}
 if(a.type!=='place-initial-structure'&&['BUILD_MINE','CHOOSE_MINE','CHOOSE_RANGE','GAIA_PROJECT','CHOOSE_GAIA','EXPLORE','PUBLIC_ACTION','SPECIAL_ACTION','RESEARCH','CHOOSE_RESEARCH','SELECT_BOOSTER'].includes(a.type)){
  return expansionAdvice(s,id,a,executeGameAction(s,{...a,holdTurn:true})).score;
 }
 return federationHint(s,id,a);
}
export function expansionPlacementEvaluation(s:GameState,id:string,position:Axial){
 const old=initialPlacementEvaluation(s,id,position),step=currentStep(s)!;
 const n=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:id,stepIndex:s.placement.index,structureType:step.structureType,position});
 return {...old,score:old.score-Math.min(12,old.expansion)+2*expansionPotential(n,id),routes:expansionRoutes(n,id),ships:shipOpportunities(n,id)};
}
