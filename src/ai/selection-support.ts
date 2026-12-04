import type {RecordedAction} from '../game/replay.ts';
import type {HorizonSample} from './round-horizon.ts';
import type {SetupHorizonSample} from './setup-horizon.ts';
import {visitProbabilities} from './exploration.ts';

export const SELECTION_SUPPORT_VERSION='comparable-value-support-v1';
export const MAX_UNSUPPORTED_VALUE_GAP=8;
export interface SelectionEvidence {
 action:RecordedAction;visits:number;mean:number;score?:number;
 horizon?:HorizonSample[];setupHorizon?:SetupHorizonSample[];
}
/** Partial rollouts and forced first visits are not evidence that a weak prior
 * was overturned. Require repeated completed samples of the SAME horizon on
 * both sides, plus a better searched value, to retain a large-gap alternative. */
function continuationSupports(row:SelectionEvidence,reference:SelectionEvidence){
 if(row.visits<2||reference.visits<2||!Number.isFinite(row.mean)||!Number.isFinite(reference.mean)||row.mean<reference.mean)return false;
 const completed=(r:SelectionEvidence)=>[...(r.horizon??[]),...(r.setupHorizon??[])].filter(h=>h.reached||h.terminal);
 const a=completed(row),b=completed(reference);
 return a.some(h=>{
  const same=(x:HorizonSample)=>x.targetRound===h.targetRound&&('targetOwnActions' in x?x.targetOwnActions:1)===('targetOwnActions' in h?h.targetOwnActions:1)&&x.terminal===h.terminal;
  return a.filter(same).length>=2&&b.filter(same).length>=2;
 });
}
/** Behavior support, separate from raw MCTS policy targets. No request is made
 * illegal and no visits/prior/model result is fabricated or rewritten. */
export function supportedSelection(rows:SelectionEvidence[],weights:number[],temperature:number){
 if(rows.length!==weights.length)throw new Error('선택 근거와 가중치 길이가 다릅니다.');
 const rated=rows.filter(r=>r.visits>0&&Number.isFinite(r.score));
 const reference=rated.reduce<SelectionEvidence|undefined>((best,r)=>!best||r.score!>best.score!?r:best,undefined);
 const excluded:number[]=[],retainedByContinuation:number[]=[];
 if(reference)rows.forEach((r,i)=>{
  if(!Number.isFinite(r.score)||reference.score!-r.score!<=MAX_UNSUPPORTED_VALUE_GAP)return;
  if(continuationSupports(r,reference))retainedByContinuation.push(i);else excluded.push(i);
 });
 const excludedSet=new Set(excluded),eligible=weights.map((v,i)=>excludedSet.has(i)?0:v);
 return {probabilities:visitProbabilities(eligible,temperature),audit:{version:SELECTION_SUPPORT_VERSION,maxGap:MAX_UNSUPPORTED_VALUE_GAP,
  bestScore:reference?.score??null,excluded:excluded.map(i=>({action:rows[i].action,score:rows[i].score!})),retainedByContinuation:retainedByContinuation.map(i=>rows[i].action)}};
}
