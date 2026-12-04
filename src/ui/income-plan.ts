import type {GameState} from '../game/setup.ts';
import type {Power} from '../game/resources.ts';
import type {RoundAction} from '../game/round.ts';
import {incomeOptions,roundPlayer} from '../game/round.ts';
import {executeGameAction} from '../game/actions.ts';
export interface IncomeSelection {iconId:string;power:Power}
/** Recompute order from the unmodified starting state; never reuse stale option indices. */
export function previewIncomePlan(base:GameState,selections:readonly IncomeSelection[]){
 const owner=roundPlayer(base),actions:Extract<RoundAction,{type:'RESOLVE_INCOME'}>[]=[],normalized:IncomeSelection[]=[];
 let state=base;
 for(const selection of selections){
  const icon=state.round.pendingIncome.find(i=>i.id===selection.iconId&&i.playerId===owner);
  if(!icon)break;
  const options=incomeOptions(state,icon);
  const option=options.length===1?0:options.findIndex(p=>JSON.stringify(p)===JSON.stringify(selection.power));
  // Removing an earlier step can make a Brainstone branch ambiguous: ask again.
  if(option<0)break;
  const action={type:'RESOLVE_INCOME' as const,playerId:owner,revision:state.round.revision,iconId:icon.id,option};
  state=executeGameAction(state,action);actions.push(action);normalized.push({iconId:icon.id,power:structuredClone(options[option])});
 }
 return {state,actions,selections:normalized,complete:!state.round.pendingIncome.some(i=>i.playerId===owner)};
}
export function confirmIncomePlan(base:GameState,actions:readonly Extract<RoundAction,{type:'RESOLVE_INCOME'}>[]):GameState {
 const owner=roundPlayer(base);
 if(!actions.length)throw new Error('처리할 수입을 선택하세요.');
 let next=base;
 for(const action of actions){if(action.playerId!==owner)throw new Error('한 플레이어의 수입만 확정할 수 있습니다.');next=executeGameAction(next,action);}
 if(next.round.pendingIncome.some(i=>i.playerId===owner))throw new Error('남은 파워 수입을 모두 선택하세요.');
 return next;
}
