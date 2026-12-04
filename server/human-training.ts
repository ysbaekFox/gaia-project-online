import {SCORING_CONVERSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {SCORING_CONVERSION_POTENTIAL,scoringConversionEconomy,scoringConversionTransition} from '../src/ai/scoring-conversion.ts';
import {TECHNOLOGY_RETURN_STRATEGY} from '../src/ai/planning-strategy.ts';
import {TECHNOLOGY_RETURN_POTENTIAL,technologyReturnEconomy,technologyReturnTransition} from '../src/ai/technology-return.ts';
import type {GameState} from '../src/game/setup.ts';
import {currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {RecordedAction} from '../src/game/replay.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {semanticActionKey} from '../src/ai/model-encoding.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
import {terminalWins} from '../src/ai/win-objective.ts';
import {terminalUtilities,economyBreakdown,economyTransition} from '../src/ai/economy-objective.ts';
import {isPlanningStrategy,planningEconomy,planningTransition} from '../src/ai/planning-strategy.ts';

/** A demonstrated choice, not fabricated MCTS visits or a claim of optimal play. */
export function humanPosition(state:GameState,selected:RecordedAction,owner:string,final:GameState,options:{strategyVersion?:string;economy:boolean;weight:number;maxCandidates:number}){
 if(actingPlayer(state)!==owner||('ownerId' in selected?selected.ownerId:selected.playerId)!==owner)throw new Error('사람 선택권자와 요청 소유자가 다릅니다.');
 const after=selected.type==='place-initial-structure'?applyInitialPlacement(state,selected):executeGameAction(state,selected);
 const step=currentStep(state);let candidates:RecordedAction[],coverage:unknown;
 if(step){candidates=legalInitialCells(state,owner).map(({q,r})=>({type:'place-initial-structure',ownerId:owner,stepIndex:state.placement.index,structureType:step.structureType,position:{q,r}}));coverage={source:'initial-legal-cells',available:candidates.length};}
 else{const generated=generateCandidates(state,owner,{maxCandidates:options.maxCandidates});candidates=generated.candidates.map(c=>c.action);coverage=generated.report;}
 const requests=[selected],seen=new Set([semanticActionKey(selected)]);
 for(const a of candidates){if(requests.length>=options.maxCandidates)break;const key=semanticActionKey(a);if(!seen.has(key)){seen.add(key);requests.push(a);}}
 // Recheck every supplied alternative against the actual pre-choice state.
 for(const a of requests)if(a.type==='place-initial-structure')applyInitialPlacement(state,a);else executeGameAction(state,a);
 const offset=state.playerOrder.indexOf(owner),relative=[...state.playerOrder.slice(offset),...state.playerOrder.slice(0,offset)],finalScores=relative.map(id=>final.players.find(p=>p.id===id)!.resources.vp);
 const scoringConversion=options.strategyVersion===SCORING_CONVERSION_STRATEGY,technologyReturn=options.strategyVersion===TECHNOLOGY_RETURN_STRATEGY,planning=isPlanningStrategy(options.strategyVersion),economic=options.economy?relative.map(id=>(scoringConversion?scoringConversionEconomy:technologyReturn?technologyReturnEconomy:planning?planningEconomy:economyBreakdown)(state,id)):[],terminal=terminalUtilities(finalScores);
 const transition=options.economy?(scoringConversion?scoringConversionTransition:technologyReturn?technologyReturnTransition:planning?planningTransition:economyTransition)(state,after,options.weight):null;
 return {policySource:'human-choice-v1',policyTargets:requests.map((_,i)=>Number(i===0)),candidateCoverage:{exhaustive:false,selectedIncluded:true,details:coverage},
  ...(options.strategyVersion?{strategyVersion:options.strategyVersion}:{}),...(options.economy?{potential:economic.map(e=>e.potential),economy:economic,terminalUtilities:terminal,shapedReturns:terminal.map((v,i)=>v-options.weight*economic[i].potential),transition:relative.map(id=>{const i=state.players.findIndex(p=>p.id===id);return {nextPotential:transition!.after[i],delta:transition!.delta[i],reward:transition!.reward[i]};})}:{}),
  stateFingerprint:contentFingerprint({...state,history:[]}),_state:{...state,history:[]},_perspective:owner,requests,selected,finalScores,wins:terminalWins(finalScores),round:state.round.number,phase:state.round.phase};
}
