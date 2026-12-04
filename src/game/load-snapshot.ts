import type {GameState} from './setup.ts';
import {validateGameState} from './state-validation.ts';
import {GAME_SNAPSHOT_VERSION,validateSnapshotVersions} from './compatibility.ts';
export interface LoadedSnapshot {gameState:GameState;warnings:string[];compatibility:'current'|'legacy-unverified-engine'}
/** Derived fields are never trusted. Validate versions and authoritative state first. */
export function loadGameSnapshotDetailed(text:string):LoadedSnapshot{
 const value=JSON.parse(text);
 if(value?.format!=='gaia-project-game-state'||![1,GAME_SNAPSHOT_VERSION].includes(value.schemaVersion))throw new Error('지원하는 Game State 저장 파일이 아닙니다.');
 const legacy=value.schemaVersion===1;
 validateSnapshotVersions(value.versions,legacy);validateGameState(value.gameState);
 return {gameState:structuredClone(value.gameState),compatibility:legacy?'legacy-unverified-engine':'current',warnings:legacy?['이전 저장 형식입니다. 상태 검증은 통과했지만 엔진·규칙 버전과 과거 행동 요청은 검증할 수 없습니다.']:[]};
}
/** Local loader; never used as an online room command. */
export function loadGameSnapshot(text:string):GameState{return loadGameSnapshotDetailed(text).gameState;}
