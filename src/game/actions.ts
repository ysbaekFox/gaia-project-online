import {auctionActive,legalAuctionActions,executeAuctionAction} from './faction-auction.ts';
import type {AuctionAction} from './faction-auction.ts';
import {cloneGameState} from './clone-state.ts';
import {recordHistory} from './history.ts';
import { getLegalMainActions,executeMainAction } from './main-actions.ts';
import type { MainAction } from './main-actions.ts';
import { resolvePower,powerOptions } from './power.ts';
import type { ResolvePowerAction } from './power.ts';
import type { GameState } from './setup.ts';
import { executeRoundAction,getLegalRoundActions } from './round.ts';
import type { RoundAction } from './round.ts';
import { executeBuildMine,getLegalActions as getBuildActions } from './build-mine.ts';
import type { BuildMineAction } from './build-mine.ts';
export type GameAction=(AuctionAction|RoundAction|BuildMineAction|MainAction|ResolvePowerAction)&{holdTurn?:boolean};
export function getLegalGameActions(state:GameState,playerId?:string,candidates?:readonly GameAction[]):GameAction[] {
  if(candidates)return candidates.filter(a=>(!playerId||a.playerId===playerId)&&previewGameAction(state,a).legal);
  if(auctionActive(state))return legalAuctionActions(state,playerId);
  if(state.main.pending.length)return getLegalMainActions(state,playerId);
  if(state.action.pendingPower.length){const id=state.action.pendingPower[0].playerId;if(playerId&&playerId!==id)return [];return [{type:'RESOLVE_POWER',playerId:id,turn:state.action.turn,revision:state.main.revision,accept:false},...powerOptions(state).map((_,option)=>({type:'RESOLVE_POWER' as const,playerId:id,turn:state.action.turn,revision:state.main.revision,accept:true,option}))];}
  return state.round.phase==='action'?[...getBuildActions(state,playerId),...getLegalMainActions(state,playerId)]:getLegalRoundActions(state,playerId);
}
export function executeGameAction(state:GameState,action:GameAction):GameState {
  return recordHistory(state,transition(state,action),action);
}
function transition(state:GameState,action:GameAction):GameState {
  if(action.type==='FACTION_BID'||action.type==='FACTION_PASS'||action.type==='CHOOSE_FACTION')return executeAuctionAction(state,action);
  if(auctionActive(state))throw new Error('종족 비딩과 선택을 먼저 완료하세요.');
  if(action.holdTurn&&state.round.phase==='action'&&!state.main.pending.length&&!state.action.pendingPower.length){state=cloneGameState(state);state.main.holdTurn=true;}
  if(action.type==='BUILD_MINE'){const next=executeBuildMine(state,action);next.main.revision++;return next;}
  if(action.type==='RESOLVE_POWER'){if(state.main.pending.length)throw new Error('현재 후속 선택을 먼저 처리하세요.');return resolvePower(state,action);}
  if(action.type==='SELECT_BOOSTER'||action.type==='RESOLVE_INCOME'||action.type==='FINISH_INCOME')return executeRoundAction(state,action);
  return executeMainAction(state,action);
}

/** Candidate queries support combinatorial choices such as arbitrary federation routes. */
export function previewGameAction(state:GameState,action:GameAction):{legal:true}|{legal:false;reason:string} {
 try{executeGameAction(state,action);return {legal:true};}catch(e){return {legal:false,reason:e instanceof Error?e.message:String(e)};}
}
