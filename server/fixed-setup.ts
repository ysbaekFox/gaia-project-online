import {sha} from './ai-store.ts';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createGameSetup} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {validateGameState} from '../src/game/state-validation.ts';
import {snapshotVersions,validateSnapshotVersions} from '../src/game/compatibility.ts';
export interface FixedSetup {format:'gaia-fixed-learning-setup';schemaVersion:1;seed:string;versions:ReturnType<typeof snapshotVersions>;fingerprint:string;initialState:GameState}
export function validateFixedSetup(value:FixedSetup,mode:'base'|'lost-fleet',players:2|3|4){
 if(value?.format!=='gaia-fixed-learning-setup'||value.schemaVersion!==1||typeof value.seed!=='string'||!value.seed.trim())throw new Error('잘못된 고정 셋업');
 validateSnapshotVersions(value.versions);validateGameState(value.initialState);
 const s=value.initialState;
 if(s.map.rulesMode!==mode||s.players.length!==players||s.round.phase!=='initial-placement'||s.placement.index!==0||(s.history?.length??0)||s.structures.length)throw new Error('고정 셋업은 해당 모드·인원의 초기 건물 배치 전 상태여야 합니다.');
 if(sha(s)!==value.fingerprint)throw new Error('고정 셋업 지문 불일치');
}
export function loadOrCreateFixedSetup(file:string,seed:string,mode:'base'|'lost-fleet',players:2|3|4,resume=false):FixedSetup {
 if(existsSync(file)){
  const saved=JSON.parse(readFileSync(file,'utf8'));validateFixedSetup(saved,mode,players);
  if(saved.seed!==seed)throw new Error('고정 셋업 시드 변경 불가');return saved;
 }
 if(resume)throw new Error('재개할 고정 셋업 파일이 없습니다.');
 const initialState=createGameSetup({rulesMode:mode,playerCount:players,seed});
 const fixed:FixedSetup={format:'gaia-fixed-learning-setup',schemaVersion:1,seed,versions:snapshotVersions(),fingerprint:sha(initialState),initialState};
 validateFixedSetup(fixed,mode,players);writeFileSync(file,JSON.stringify(fixed,null,2)+'\n',{flag:'wx'});return fixed;
}
export function startFixedRoom(room:Room,fixed:FixedSetup):Room {
 if(room.game||!room.ai||!room.seats)throw new Error('새 AI 방이 필요합니다.');
 validateFixedSetup(fixed,room.mode,room.count);
 return {...room,revision:room.revision+1,game:structuredClone(fixed.initialState),record:{format:'gaia-ai-room-record',schemaVersion:1,source:'self-play',setupSeed:fixed.seed,versions:snapshotVersions(),initialState:structuredClone(fixed.initialState),seats:structuredClone(room.seats),decisions:[],status:'playing',fixedSetup:{fingerprint:fixed.fingerprint}}};
}
/** Entire trajectories are held out; this is NOT an unseen-setup validation. */
export const fixedTrainingSplit=(index:number,total:number):'train'|'evaluation'=>index===total-1||index%5===4?'evaluation':'train';
