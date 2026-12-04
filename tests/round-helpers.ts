import type { GameState } from '../src/game/setup.ts';
import { getLegalGameActions,executeGameAction } from '../src/game/actions.ts';
export function finishRoundOne(state:GameState):GameState {
  for(let steps=0;state.round.phase!=='action';steps++) {
    if(steps>100)throw new Error('Round one did not terminate');
    const action=getLegalGameActions(state)[0];
    if(!action)throw new Error(`No legal action in ${state.round.phase}`);
    state=executeGameAction(state,action);
  }
  return state;
}
