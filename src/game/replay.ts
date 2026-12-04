import {applyInitialPlacement} from './setup.ts';
import type {GameState,InitialPlacementAction} from './setup.ts';
import {executeGameAction} from './actions.ts';
import type {GameAction} from './actions.ts';
import {contentFingerprint,snapshotVersions,validateSnapshotVersions} from './compatibility.ts';
import {validateGameState,validateRecordedRequest} from './state-validation.ts';

export type RecordedAction=GameAction|InitialPlacementAction;
export interface GameReplay {
 format:'gaia-project-replay';schemaVersion:1;versions:ReturnType<typeof snapshotVersions>;
 initialState:GameState;
 decisions:{request:RecordedAction;before:string;after:string}[];
 finalStateFingerprint:string;
}
function apply(s:GameState,a:RecordedAction):GameState {
 validateRecordedRequest(a,'request');
 return a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,a);
}
/** A checkpoint plus exact accepted requests; no random setup is rerun. */
export function createGameReplay(initial:GameState,requests:readonly RecordedAction[]):GameReplay {
 validateGameState(initial);let s=structuredClone(initial);
 const decisions=requests.map(request=>{
  const before=contentFingerprint(s);s=apply(s,request);validateGameState(s);
  return {request:structuredClone(request),before,after:contentFingerprint(s)};
 });
 return {format:'gaia-project-replay',schemaVersion:1,versions:snapshotVersions(),initialState:structuredClone(initial),decisions,finalStateFingerprint:contentFingerprint(s)};
}
/** Fail at the first incompatible or altered transition, without mutating input. */
export function replayGame(replay:GameReplay):GameState {
 if(replay?.format!=='gaia-project-replay'||replay.schemaVersion!==1||!Array.isArray(replay.decisions))throw new Error('지원하지 않는 게임 재현 파일입니다.');
 validateSnapshotVersions(replay.versions);validateGameState(replay.initialState);
 let s=structuredClone(replay.initialState);
 for(const [i,d] of replay.decisions.entries()){
  if(!d||d.before!==contentFingerprint(s))throw new Error(`재현 ${i+1}번 행동: 이전 상태가 일치하지 않습니다.`);
  s=apply(s,d.request);validateGameState(s);
  if(d.after!==contentFingerprint(s))throw new Error(`재현 ${i+1}번 행동: 결과 상태가 일치하지 않습니다.`);
 }
 if(contentFingerprint(s)!==replay.finalStateFingerprint)throw new Error('재현 최종 상태가 일치하지 않습니다.');
 return s;
}
/** Legacy labels are never guessed into actions. A complete request suffix is required. */
export function replayFromHistory(initial:GameState,final:GameState):GameReplay {
 const last=initial.history?.at(-1)?.id??0;
 const entries=(final.history??[]).filter(h=>h.id>last);
 if(entries.some((h,i)=>!h.request||h.id!==last+i+1))throw new Error('재현할 원본 행동 요청이 없거나 기록이 끊겨 있습니다.');
 const replay=createGameReplay(initial,entries.map(h=>h.request!));
 if(replay.finalStateFingerprint!==contentFingerprint(final))throw new Error('행동 기록으로 최종 상태를 재현할 수 없습니다.');
 return replay;
}
