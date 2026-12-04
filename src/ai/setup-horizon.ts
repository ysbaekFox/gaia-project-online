import {multiFederationPlacementEvaluation} from './multi-federation.ts';
import {expansionPlacementEvaluation} from './expansion-strategy.ts';
/** V20: complete setup with the real engine, then compare multi-action openings.
 * Rollout choices are forecasts; they never replace the submitted placement. */
import type {GameState} from '../game/setup.ts';
import {applyInitialPlacement,currentStep,legalInitialCells} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {initialPlacementEvaluation} from './placement.ts';
import {continueToRound} from './round-horizon.ts';
import type {HorizonSample} from './round-horizon.ts';
import {AiDecisionError} from './types.ts';
export interface SetupHorizonSample extends HorizonSample {
 targetOwnActions:number;placements:number;setupComplete:boolean;incomeComplete:boolean;
}
export interface SetupHorizonResult {state:GameState;actions:RecordedAction[];sample:SetupHorizonSample}
export function continueSetup(input:GameState,owner:string,targetRound:number,check:()=>void,random:()=>number=()=>0,maxRequests=384,requiredOwnActions=3,federationPlanning=false,expansionPlanning=false,federationBalance=false,multiFederation=false,technologyReturn=false,scoringConversion=false):SetupHorizonResult {
 let state=input,placements=0;const actions:RecordedAction[]=[];
 const partial=(stop:HorizonSample['stop']):SetupHorizonResult=>({state,actions,sample:{targetRound,targetOwnActions:requiredOwnActions,placements,setupComplete:state.placement.status==='complete',incomeComplete:false,reachedRound:state.round.number,completedOwnActions:0,requests:actions.length,reached:false,terminal:false,stop,incomeRounds:[],gaiaRounds:[],ownActionsByRound:{}}});
 try{
  while(currentStep(state)){
   check();if(actions.length>=maxRequests)return partial('request-limit');
   const step=currentStep(state)!,id=step.ownerId;
   const ranked=legalInitialCells(state,id).map(position=>{check();return {position,score:(multiFederation?multiFederationPlacementEvaluation:expansionPlanning?expansionPlacementEvaluation:initialPlacementEvaluation)(state,id,position).score};}).sort((a,b)=>b.score-a.score);
   if(!ranked.length)return partial('no-candidates');
   // Forecast close alternatives for EACH player, respecting snake order and faction
   // setup exceptions. The main tree independently branches on these placements.
   const close=ranked.filter(x=>x.score>=ranked[0].score-5).slice(0,3),choice=close[Math.min(close.length-1,Math.floor(random()*close.length))];
   const a:RecordedAction={type:'place-initial-structure',ownerId:id,stepIndex:state.placement.index,structureType:step.structureType,position:{q:choice.position.q,r:choice.position.r}};
   state=applyInitialPlacement(state,a);state.history=[];actions.push(a);placements++;
  }
  const rest=continueToRound(state,owner,targetRound,check,random,maxRequests-actions.length,true,true,true,true,requiredOwnActions,federationPlanning,expansionPlanning,federationBalance,multiFederation,technologyReturn,scoringConversion);
  state=rest.state;actions.push(...rest.actions);
  const incomeComplete=state.placement.status==='complete'&&(state.round.number>1||state.round.incomeApplied&&['gaia','action','ended'].includes(state.round.phase));
  return {state,actions,sample:{...rest.sample,requests:actions.length,targetOwnActions:requiredOwnActions,placements,setupComplete:true,incomeComplete}};
 }catch(e){if(e instanceof AiDecisionError&&e.code==='timeout')return partial('time');throw e;}
}
export interface SetupCoverage {
 candidateCount:number;sampleCount:number;setupCandidates:number;incomeCandidates:number;openingCandidates:number;nextRoundCandidates:number;
 openingRate:number|null;nextRoundRate:number|null;maxRequests:number;maxPlacements:number;maxOwnActions:number;maxReachedRound:number;timeouts:number;
}
export function setupCoverage(candidates:{setupHorizon?:SetupHorizonSample[]}[]):SetupCoverage {
 const samples=candidates.flatMap(c=>c.setupHorizon??[]),count=(f:(s:SetupHorizonSample)=>boolean)=>candidates.filter(c=>c.setupHorizon?.some(f)).length;
 const openingCandidates=count(s=>(s.ownActionsByRound[1]??0)>=3),nextRoundCandidates=count(s=>(s.ownActionsByRound[2]??0)>0);
 return {candidateCount:candidates.length,sampleCount:samples.length,setupCandidates:count(s=>s.setupComplete),incomeCandidates:count(s=>s.incomeComplete),openingCandidates,nextRoundCandidates,
  openingRate:candidates.length?openingCandidates/candidates.length:null,nextRoundRate:candidates.length?nextRoundCandidates/candidates.length:null,
  maxRequests:Math.max(0,...samples.map(s=>s.requests)),maxPlacements:Math.max(0,...samples.map(s=>s.placements)),maxOwnActions:Math.max(0,...samples.map(s=>Object.values(s.ownActionsByRound).reduce((n,v)=>n+v,0))),maxReachedRound:Math.max(1,...samples.map(s=>s.reachedRound)),timeouts:samples.filter(s=>s.stop==='time').length};
}
