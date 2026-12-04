import {createInitialGame,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {executeGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {FINAL_ROUND_ACTIONS} from './fixtures/final-round-actions.ts';
/** Replay the selected simulation's actual requests, never patch player resources or scores. */
export function technologyScenario(){
 const initial=createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:4,seed:'economy-12'}),createPlayers(['moweyds','darkanians','geodens','hadsch-hallas']),'p1',undefined,'scoring-156975');
 let state=initial;
 for(const action of FINAL_ROUND_ACTIONS){
  if(action.type==='place-initial-structure')state=applyInitialPlacement(state,action as Parameters<typeof applyInitialPlacement>[1]);
  else state=executeGameAction(state,action as GameAction);
 }
 if(state.round.number!==6||state.round.phase!=='action'||Object.keys(state.main.finalScores).length||!state.players.every(p=>state.main.technologies[p.id].length>=1))throw new Error('Final-round fixture failed its acceptance criteria');
 return {state,replay:{initial,steps:FINAL_ROUND_ACTIONS}};
}
