import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {executeGameAction} from '../game/actions.ts';
export interface ActionDraft {base:GameState;actions:GameAction[];states:GameState[]}
export const draftState=(draft:ActionDraft)=>draft.states.at(-1)??draft.base;
export function draftCanContinue(draft:ActionDraft):boolean {
 const state=draftState(draft);
 return state.round.phase==='action'&&state.action.turn===draft.base.action.turn&&state.action.currentPlayerId===draft.base.action.currentPlayerId&&(!state.action.pendingPower.length||!!state.main.pending.length);
}
export function stageAction(base:GameState,draft:ActionDraft|null,request:GameAction):ActionDraft {
 if(!draft&&(base.round.phase!=='action'||base.action.pendingPower.length&&!base.main.pending.length))throw new Error('지금은 행동을 미리 선택할 수 없습니다.');
 if(draft&&!draftCanContinue(draft))throw new Error('선택을 확인하거나 이전 단계로 돌아가세요.');
 const current=draft?draftState(draft):base;
 const action={...structuredClone(request),holdTurn:true};
 const next=executeGameAction(current,action);
 return {base:draft?.base??structuredClone(base),actions:[...(draft?.actions??[]),action],states:[...(draft?.states??[]),next]};
}
export function rewindDraft(draft:ActionDraft,keep:number):ActionDraft|null {
 if(!Number.isInteger(keep)||keep<0||keep>draft.actions.length)throw new Error('잘못된 되돌리기 단계입니다.');
 return keep?{base:draft.base,actions:draft.actions.slice(0,keep),states:draft.states.slice(0,keep)}:null;
}
export function confirmDraft(committed:GameState,draft:ActionDraft):GameState {
 if(JSON.stringify(committed)!==JSON.stringify(draft.base))throw new Error('게임 상태가 변경되었습니다. 행동을 다시 선택하세요.');
 if(!draft.actions.length||draftState(draft).main.pending.length)throw new Error('남은 대상·옵션을 먼저 선택하세요.');
 let state=committed;
 for(const action of draft.actions)state=executeGameAction(state,action);
 // Confirmation commits the action only; END_TURN remains an explicit player choice.
 return state;
}
