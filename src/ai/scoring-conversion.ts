import {technologyEconomyValue} from './technology-economy.ts';
import {networkPlacementEvaluation} from './placement-network.ts';
import {developmentBoosterPreference} from './early-development-strategy.ts';
import {mineOpportunity} from './opportunity-strategy.ts';
/** V26: prepare affordable independent federations and preserve useful QIC options.
 * All values are conditional priors; the shared engine alone authorizes actions. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {technologyReturnPotential,technologyReturnEstimate,technologyReturnAdvice,technologyReturnHint,technologyReturnEconomy} from './technology-return.ts';
import {completeOpeningEffect} from './opening-evaluation.ts';
import {scoreUtility,terminalUtilities} from './economy-objective.ts';
import {technologyChoice} from './technology-choices.ts';
import {powerActionUseReasons} from './power-action-use.ts';
import {openingPlan} from './expert-strategy.ts';
import {developmentEconomyValue,developmentEconomyDelta} from './development-economy.ts';
import {navigationRunway,researchStepAssessment} from './research-landmarks.ts';
import {expansionDevelopmentReasons,gaiaFollowupValue,terraformStagingValue,isExpansionTactic} from './expansion-development.ts';
export const SCORING_CONVERSION_POTENTIAL='scoring-conversion-potential-v1';
export {qicOptions,qicConversionPotential,federationFunding,federationFundingPotential} from './conversion-opportunities.ts';
export type {QicOption,FederationFunding} from './conversion-opportunities.ts';
import {qicOptions,qicConversionPotential,federationFundingPotential} from './conversion-opportunities.ts';
export const scoringConversionExtra=(s:GameState,id:string)=>qicConversionPotential(s,id)+federationFundingPotential(s,id);
export const scoringConversionPotential=(s:GameState,id:string)=>technologyReturnPotential(s,id)+scoringConversionExtra(s,id);
export const scoringConversionEstimate=(s:GameState,id:string)=>technologyReturnEstimate(s,id)+scoringConversionExtra(s,id)+developmentEconomyValue(s,id)+navigationRunway(s,id).score+gaiaFollowupValue(s,id)+terraformStagingValue(s,id)+technologyEconomyValue(s,id);
export function scoringConversionAdvice(s:GameState,id:string,a:RecordedAction,n:GameState){
 if(a.type!=='place-initial-structure'&&(a.type==='FORM_FEDERATION'||a.type==='RESEARCH'||a.type==='CHOOSE_TECH'||a.type==='CHOOSE_RESEARCH'||isExpansionTactic(a))){
  const choice=technologyChoice(s,id,a);
  if(choice)return {score:choice.score,reasons:choice.reasons,opening:openingPlan(s,id).opening};
 }
 const base=technologyReturnAdvice(s,id,a,n,undefined,undefined,scoringConversionEstimate),reasons={...base.reasons};
 Object.assign(reasons,powerActionUseReasons(s,id,a));
 if(a.type==='place-initial-structure'){
  const placement=networkPlacementEvaluation(s,id,a.position,n);
  reasons.placement=.3*placement.score;
  if(placement.independent){
   // Replace the old absolute planet/ship opportunity bonus for this placement;
   // do not pay again for routes already available from the first foothold.
   delete reasons.expansionPlacement;delete reasons.expansionOptions;
  }
 }
 const after=n.main.pending.length?completeOpeningEffect(n,id,scoringConversionEstimate)?.state??n:n;
 reasons.qicConversion=qicConversionPotential(after,id)-qicConversionPotential(s,id);
 reasons.federationFunding=federationFundingPotential(after,id)-federationFundingPotential(s,id);
 reasons.developmentEconomy=developmentEconomyDelta(s,id,after);
 reasons.technologyEconomy=technologyEconomyValue(after,id)-technologyEconomyValue(s,id);
 reasons.researchLandmarks=researchStepAssessment(s,id,after).score;
 Object.assign(reasons,expansionDevelopmentReasons(s,id,after));
 return {...base,reasons,score:Object.values(reasons).reduce((a,b)=>a+b,0)};
}
export function scoringConversionHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='SELECT_BOOSTER')return developmentBoosterPreference(s,id,a.boosterId);
 if(a.type!=='place-initial-structure'&&(a.type==='RESEARCH'||a.type==='CHOOSE_TECH'||a.type==='CHOOSE_RESEARCH'||isExpansionTactic(a)))return technologyChoice(s,id,a)?.score??-100;
 const old=technologyReturnHint(s,id,a);
 if(a.type==='BUILD_MINE'||a.type==='CHOOSE_MINE'||a.type==='CHOOSE_RANGE')return old+Object.values(mineOpportunity(s,id,a)).reduce((v,x)=>v+x,0);
 if(a.type==='PUBLIC_ACTION')return old+(qicOptions(s,id).find(x=>x.id===a.id)?.value??0);
 return old;
}
export function scoringConversionEconomy(s:GameState,id:string){
 const e=technologyReturnEconomy(s,id),qicConversion=qicConversionPotential(s,id),federationFunding=federationFundingPotential(s,id),estimate=e.estimate+qicConversion+federationFunding;
 return {...e,version:SCORING_CONVERSION_POTENTIAL,qicConversion,federationFunding,estimate,potential:s.round.phase==='ended'?0:scoreUtility(estimate)};
}
export const scoringConversionPotentials=(s:GameState)=>s.players.map(p=>scoringConversionEconomy(s,p.id).potential);
export function scoringConversionTransition(before:GameState,after:GameState,weight=1){
 const prev=scoringConversionPotentials(before),next=before.players.map(p=>scoringConversionEconomy(after,p.id).potential);
 const terminal=after.round.phase==='ended'&&before.round.phase!=='ended'?terminalUtilities(before.players.map(p=>after.players.find(q=>q.id===p.id)!.resources.vp)):before.players.map(()=>0);
 return {before:prev,after:next,delta:next.map((v,i)=>weight*(v-prev[i])),terminal,reward:next.map((v,i)=>terminal[i]+weight*(v-prev[i]))};
}
