import {scoringConversionEstimate,scoringConversionHint} from './scoring-conversion.ts';
import {technologyReturnEstimate,technologyReturnHint} from './technology-return.ts';
import {multiFederationEstimate,multiFederationPotential,multiFederationSubsetCost,firstFederationTempo} from './multi-federation.ts';
import {balancedEstimate,committedUpgradeCost,federationSubsetCost,federationConcentration} from './federation-balance.ts';
import {expansionEstimate,freeTerraformPriority} from './expansion-strategy.ts';
import {federationEstimate,federationPreparation} from './federation-planning.ts';
import {openingEstimate,openingRolloutExtras,completeOpeningEffect} from './opening-evaluation.ts';
import {openingSafety,openingActionPlan} from './opening-policy.ts';
import {resourceAdjustments} from './resource-planning.ts';
import {timingAdjustments} from './action-timing.ts';
import {opportunityAdjustments} from './opportunity-strategy.ts';
/** V15: engine rollouts across round boundaries, separate from branched tree depth. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import {generateCandidates} from './candidates.ts';
import {candidateHint} from './expert-strategy.ts';
import {baselineValue} from './baseline.ts';
import {allowEarlyChargeAction} from './early-charge-policy.ts';

import {AiDecisionError} from './types.ts';

export interface HorizonSample {
 targetRound:number;reachedRound:number;completedOwnActions:number;requests:number;
 reached:boolean;terminal:boolean;stop:'target'|'terminal'|'time'|'request-limit'|'no-candidates'|'passed-target';
 incomeRounds:number[];gaiaRounds:number[];ownActionsByRound:Record<string,number>;
}
export interface HorizonResult {state:GameState;actions:GameAction[];sample:HorizonSample}
const nonMain=new Set(['PASS','FREE_ACTION','END_TURN','RESOLVE_POWER']);
/** Caller supplies a separate, fair per-path deadline. Never force a pass or edit phase/resources. */
export function continueToRound(input:GameState,owner:string,targetRound:number,check:()=>void,random:()=>number=()=>0,maxRequests=384,efficiency=false,timing=false,resourcePlanning=false,openingOrder=false,requiredOwnActions=1,federationPlanning=false,expansionPlanning=false,federationBalance=false,multiFederation=false,technologyReturn=false,scoringConversion=false):HorizonResult {
 let state=input,startedOwn:number|undefined,completedOwnActions=0;
 const actions:GameAction[]=[],incomeRounds:number[]=[],gaiaRounds:number[]=[],ownActionsByRound:Record<string,number>={};
 const finish=(stop:HorizonSample['stop']):HorizonResult=>({state,actions,sample:{targetRound,reachedRound:state.round.number,completedOwnActions,requests:actions.length,reached:stop==='target',terminal:stop==='terminal',stop,incomeRounds,gaiaRounds,ownActionsByRound}});
 try {
  while(actions.length<maxRequests){
   if(state.round.phase==='ended')return finish('terminal');
   if(completedOwnActions>=requiredOwnActions&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction)return finish('target');
   if(state.round.number>targetRound||state.round.number===targetRound&&state.main.passed.includes(owner))return finish('passed-target');
   check();
   const id=actingPlayer(state),before=(scoringConversion?scoringConversionEstimate:technologyReturn?technologyReturnEstimate:multiFederation?multiFederationEstimate:federationBalance?balancedEstimate:expansionPlanning?expansionEstimate:federationPlanning?federationEstimate:openingOrder?openingEstimate:baselineValue)(state,id);
   // Small engine-validated menu; expensive multi-turn expert analysis stays in the tree.
   // Free actions are considered only with a concrete, bounded purpose plan.
   const hints=new Map<GameAction,number>();
   const balanceRank=(a:GameAction)=>{if(!federationBalance||a.type!=='UPGRADE')return 0;const n=executeGameAction(state,{...a,holdTurn:true});return federationConcentration(state,id)-federationConcentration(n,id)-committedUpgradeCost(state,id,n);};
   const rank=(a:GameAction)=>{if(!hints.has(a))hints.set(a,(scoringConversion?scoringConversionHint:technologyReturn?technologyReturnHint:candidateHint)(state,id,a)+balanceRank(a)+(expansionPlanning?freeTerraformPriority(state,id,a):0)+(federationPlanning&&a.type==='UPGRADE'?(multiFederation?multiFederationPotential:federationPreparation)(executeGameAction(state,{...a,holdTurn:true}),id)-(multiFederation?multiFederationPotential:federationPreparation)(state,id):0));return hints.get(a)!;};
   let candidates=state.main.postAction||state.main.pending.length||state.action.pendingPower.length||state.round.phase!=='action'?getLegalGameActions(state,id):
    generateCandidates(state,id,{maxCandidates:16,maxExpandedChecks:16,maxFreeCount:4,routes:{maxGroups:1,maxSubsets:4,maxRoots:4,maxRoutes:1},checkBudget:check,rank,...(federationBalance?{federationSubsetCost:(ids:string[])=>(multiFederation?multiFederationSubsetCost:federationSubsetCost)(state,id,ids)}:{})}).candidates.map(c=>c.action);
   candidates=candidates.filter(a=>(a.type!=='RESOLVE_POWER'||allowEarlyChargeAction(state,id,a))&&(!openingOrder||openingSafety(state,id,a)));
   if(openingOrder)for(const a of candidates)if(a.type==='FREE_ACTION'&&(a.id==='burn-brainstone'||a.id==='power-ore')&&state.players.find(p=>p.id===id)?.factionId==='taklons'){const plan=openingActionPlan(state,id,a);if(plan?.evidence?.cycleBonus)hints.set(a,plan.score);}
   candidates.sort((a,b)=>rank(b)-rank(a));
   const end=candidates.find(a=>a.type==='END_TURN');if(end)candidates=[end];
   const groups=new Map<string,GameAction[]>();
   for(const a of candidates){const family=openingOrder&&a.type==='FREE_ACTION'&&state.players.find(p=>p.id===id)?.factionId==='taklons'&&['burn-brainstone','power-ore'].includes(a.id)?`${a.type}:${a.id}`:a.type==='RESOLVE_POWER'?`${a.type}:${a.accept}`:a.type==='GAIA_RETURN'?`${a.type}:${a.exchange??'return'}`:a.type==='UPGRADE'?`${a.type}:${a.to}`:['PUBLIC_ACTION','SPECIAL_ACTION','ARTIFACT'].includes(a.type)?`${a.type}:${'id' in a?a.id:''}`:a.type==='EXPLORE'?`${a.type}:${a.ship}`:a.type;const g=groups.get(family)??[];if(g.length<1)g.push(a);groups.set(family,g);}
   const ranked:{actions:GameAction[];state:GameState;score:number}[]=[];
   for(const a of [...groups.values()].flat()){
    check();const next=executeGameAction(state,{...a,holdTurn:true});next.history=[];
    if(a.type==='FREE_ACTION'){
     if(openingOrder&&state.players.find(p=>p.id===id)?.factionId==='taklons'&&['burn-brainstone','power-ore'].includes(a.id)){const plan=openingActionPlan(state,id,a);if(plan?.evidence?.cycleBonus){ranked.push({actions:plan.actions,state:plan.state,score:plan.score});continue;}}
     // A cheap concrete conversion -> newly affordable main action, never a free-standing trade.
     // Full multi-step funding/token-preparation analysis is retained in MCTS, not repeated here.
     if(state.main.postAction)continue;
     const goals=getLegalGameActions(next,id).filter(g=>!['FREE_ACTION','PASS','END_TURN','RESOLVE_POWER'].includes(g.type)&&(!openingOrder||openingSafety(next,id,g)));
     goals.sort((a,b)=>candidateHint(next,id,b)-candidateHint(next,id,a));
     for(const goal of goals.slice(0,4)){
      check();if(previewGameAction(state,{...goal,turn:state.action.turn,revision:state.main.revision} as GameAction).legal)continue;
      const after=executeGameAction(next,{...goal,holdTurn:true});after.history=[];
      const score=(scoringConversion?scoringConversionEstimate:technologyReturn?technologyReturnEstimate:multiFederation?multiFederationEstimate:federationBalance?balancedEstimate:expansionPlanning?expansionEstimate:federationPlanning?federationEstimate:openingOrder?openingEstimate:baselineValue)(after,id)-before+candidateHint(next,id,goal)*.15-.8+(efficiency?Object.values(openingOrder&&!['BUILD_MINE','SPECIAL_ACTION'].includes(goal.type)?{}:opportunityAdjustments(next,id,goal,after)).reduce((n,v)=>n+v,0):0);
      const resourceScore=openingOrder?resourceAdjustments(state,id,goal,after).constructionBudget+openingRolloutExtras(next,id,goal,after,scoringConversion?scoringConversionEstimate:technologyReturn?technologyReturnEstimate:multiFederation?multiFederationEstimate:federationBalance?balancedEstimate:expansionPlanning?expansionEstimate:federationPlanning?federationEstimate:openingEstimate):resourcePlanning?Object.values(resourceAdjustments(state,id,goal,after)).reduce((n,v)=>n+v,0):0;
      const commitment=federationBalance?committedUpgradeCost(state,id,after):0;
      const tempo=multiFederation&&goal.type==='FORM_FEDERATION'?firstFederationTempo(state,id,completeOpeningEffect(after,id,multiFederationEstimate)?.state??after):0;
      const timingScore=tempo+(timing?Object.values(timingAdjustments(next,id,goal,after)).reduce((n,v)=>n+v,0):0)-commitment;
      if(score+timingScore+resourceScore>0)ranked.push({actions:[{...a,holdTurn:true},{...goal,holdTurn:true}],state:after,score:score+timingScore+resourceScore});
     }
     continue;
    }
    let score=(scoringConversion?scoringConversionEstimate:technologyReturn?technologyReturnEstimate:multiFederation?multiFederationEstimate:federationBalance?balancedEstimate:expansionPlanning?expansionEstimate:federationPlanning?federationEstimate:openingOrder?openingEstimate:baselineValue)(next,id)-before+rank(a)*.15;
    // PASS may immediately award every player's next income. Do not mistake it for
    // a personal reward for passing early; income will be evaluated at the horizon.
    if(federationBalance)score-=committedUpgradeCost(state,id,next);
    if(expansionPlanning)score+=freeTerraformPriority(state,id,a,next);
    if(multiFederation&&a.type==='FORM_FEDERATION')score+=firstFederationTempo(state,id,completeOpeningEffect(next,id,multiFederationEstimate)?.state??next);
    if(a.type==='PASS')score=-.1;
    if(a.type==='END_TURN')score=0;
    if(a.type==='UPGRADE'&&state.round.number<=2)score+=a.to==='tradingStation'?4:a.to==='researchLab'?6:8;
    if(a.type==='PUBLIC_ACTION'&&['power-ore','power-credits','twilight-upgrade','rebellion-upgrade'].includes(a.id))score+=1.5;
    if(a.type==='EXPLORE')score+=state.round.number<=3?4:1;
    if(a.type==='RESOLVE_POWER'&&a.accept)score+=state.round.number===1?2:0;
    if(efficiency&&(!openingOrder||['BUILD_MINE','SPECIAL_ACTION'].includes(a.type)))score+=Object.values(opportunityAdjustments(state,id,a,next)).reduce((n,v)=>n+v,0);
    if(timing)score+=Object.values(timingAdjustments(state,id,a,next)).reduce((n,v)=>n+v,0);
    if(openingOrder)score+=resourceAdjustments(state,id,a,next).constructionBudget+openingRolloutExtras(state,id,a,next,scoringConversion?scoringConversionEstimate:technologyReturn?technologyReturnEstimate:multiFederation?multiFederationEstimate:federationBalance?balancedEstimate:expansionPlanning?expansionEstimate:federationPlanning?federationEstimate:openingEstimate);
    else if(resourcePlanning)score+=Object.values(resourceAdjustments(state,id,a,next)).reduce((n,v)=>n+v,0);
    ranked.push({actions:[{...a,holdTurn:true}],state:next,score});
   }
   ranked.sort((a,b)=>b.score-a.score);if(!ranked.length)return finish('no-candidates');
   // Vary close alternatives only. No random forced passes just to reach a target.
   const close=ranked.filter(c=>c.score>=ranked[0].score-1&&(ranked[0].score<=0||c.score>0)).slice(0,2);
   const choice=close[Math.min(close.length-1,Math.floor(random()*close.length))];
   if(actions.length+choice.actions.length>maxRequests)return finish('request-limit');
   if(id===owner&&state.round.phase==='action'&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction&&choice.actions.some(a=>!nonMain.has(a.type)))startedOwn=state.round.number;
   const previous=state;state=choice.state;actions.push(...choice.actions);
   if(previous.round.phase!=='income'&&state.round.phase==='income'&&!incomeRounds.includes(state.round.number))incomeRounds.push(state.round.number);
   if(previous.round.phase==='gaia'&&state.round.phase!=='gaia'||previous.round.phase==='income'&&state.round.phase==='action')gaiaRounds.push(state.round.number);
   if(startedOwn!==undefined&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction){ownActionsByRound[startedOwn]=(ownActionsByRound[startedOwn]??0)+1;if(startedOwn===targetRound)completedOwnActions++;startedOwn=undefined;}
  }
  return finish('request-limit');
 }catch(e){if(e instanceof AiDecisionError&&e.code==='timeout')return finish('time');throw e;}
}
/** Root candidates get an initial comparison; interior nodes widen as evidence grows. */
export function shouldWiden(children:number,visits:number,isRoot:boolean){return isRoot||children<Math.max(2,Math.floor(Math.sqrt(visits+1)));}

export interface HorizonCoverage {
 startRound:number;treeMaxRound:number;candidateCount:number;sampleCount:number;nextRoundCandidates:number;twoRoundCandidates:number;terminalCandidates:number;nextRoundRate:number|null;twoRoundRate:number|null;timeouts:number;maxReachedRound:number;
}
export function horizonCoverage(startRound:number,treeMaxRound:number,candidates:{horizon?:HorizonSample[]}[]):HorizonCoverage {
 const samples=candidates.flatMap(c=>c.horizon??[]),has=(round:number)=>candidates.filter(c=>c.horizon?.some(s=>(s.ownActionsByRound[round]??0)>0)).length;
 const nextRoundCandidates=has(startRound+1),twoRoundCandidates=has(startRound+2);
 return {startRound,treeMaxRound,candidateCount:candidates.length,sampleCount:samples.length,nextRoundCandidates,twoRoundCandidates,terminalCandidates:candidates.filter(c=>c.horizon?.some(s=>s.terminal)).length,nextRoundRate:startRound<6&&candidates.length?nextRoundCandidates/candidates.length:null,twoRoundRate:startRound<5&&candidates.length?twoRoundCandidates/candidates.length:null,timeouts:samples.filter(s=>s.stop==='time').length,maxReachedRound:Math.max(startRound,...samples.map(s=>s.reachedRound))};
}
