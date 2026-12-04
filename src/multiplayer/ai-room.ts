import {actingPlayer,executeOwnedCommand,roomSeats} from './room.ts';
import type {Room} from './room.ts';
import type {AiDecision} from '../ai/baseline.ts';
import {AiDecisionError,SUPPORTED_POLICIES} from '../ai/types.ts';
import type {AiFailure} from '../ai/types.ts';
import {validateSnapshotVersions,contentFingerprint} from '../game/compatibility.ts';
import {validateGameState} from '../game/state-validation.ts';
import {replayFromHistory} from '../game/replay.ts';

export function aiSeatToAct(room:Room){
 if(!room.ai||room.ai.paused||room.ai.failure||!room.game||room.game.round.phase==='ended')return null;
 return roomSeats(room).find(s=>s.playerId===actingPlayer(room.game!)&&s.controller==='ai')??null;
}
export function applyAiDecision(room:Room,revision:number,decision:AiDecision):Room {
 if(room.revision!==revision)throw new AiDecisionError('engine-error','AI 계산 이후 방 상태가 변경되었습니다.');
 const seat=aiSeatToAct(room);
 if(!seat||seat.playerId!==decision.playerId)throw new AiDecisionError('engine-error','현재 AI의 선택 차례가 아닙니다.');
 if(!seat.ai||!SUPPORTED_POLICIES.includes(seat.ai.policyVersion)||decision.analysis.policyVersion!==seat.ai.policyVersion)throw new AiDecisionError('incompatible-policy','AI 정책 버전이 일치하지 않습니다.');
 if(seat.ai.search&&(['encoderVersion','valueVersion','datasetVersion','strategyVersion'] as const).some(k=>decision.analysis.search?.[k]!==seat.ai!.search![k]))throw new AiDecisionError('incompatible-policy','고정된 검색 설정이 변경되었습니다.');
 if(seat.ai.search?.valueModelVersion!==decision.analysis.search?.valueModel?.version)throw new AiDecisionError('incompatible-policy','고정된 가치 모델이 변경되었습니다.');
 if(seat.ai.search?.policyEncoderVersion!==decision.analysis.search?.valueModel?.policyEncoderVersion)throw new AiDecisionError('incompatible-policy','고정된 행동 모델이 변경되었습니다.');
 if(seat.ai.search?.policyMode!==decision.analysis.search?.valueModel?.policyMode)throw new AiDecisionError('incompatible-policy','고정된 행동 모델 방식이 변경되었습니다.');
 const expected=seat.ai.search?.exploration,actual=decision.analysis.search?.exploration;
 if(!!expected!==!!actual||expected&&(!actual||Object.keys(expected).some(k=>expected[k as keyof typeof expected]!==actual.settings[k as keyof typeof expected])||actual.seed!==`${seat.ai.seed}:${room.game!.history?.length??0}:${room.game!.main.revision}:${room.game!.placement.index}`))throw new AiDecisionError('incompatible-policy','고정된 자가 대국 탐색 설정이 변경되었습니다.');
 if(!room.record)throw new AiDecisionError('engine-error','AI 대국의 초기 기록이 없습니다.');
 validateSnapshotVersions(room.record.versions);
 if(room.record.decisions.length>=3000)throw new AiDecisionError('execution-limit','대국 실행 제한에 도달했습니다. 기록을 확인한 뒤 재개하세요.');
 const next=executeOwnedCommand(room,seat.playerId,decision.command,'ai',decision.analysis);validateGameState(next.game);
 // Ignore counters/history when detecting a repeated position (free-action loops).
 const signature=(r:Room)=>{const g=structuredClone(r.game!);delete g.history;g.action.turn=0;g.main.revision=0;g.round.revision=0;return contentFingerprint(g);};
 const position=signature(next),recent=room.ai?.recentPositions??[];
 if(recent.includes(position)||signature(room)===position)throw new AiDecisionError('repeated-state','같은 상태를 반복하는 AI 요청입니다.');
 return {...next,ai:{...next.ai!,recentPositions:[...recent.slice(-63),position]}};
}
export function failAiRoom(room:Room,code:AiFailure['code'],message:string):Room {
 return {...room,revision:room.revision+1,ai:{...room.ai!,paused:true,failure:{code,message,revision:room.revision}},...(room.record?{record:{...room.record,status:'failed',events:[...(room.record.events??[]),{revision:room.revision+1,type:'failure',code,message}]}}:{})};
}
/** Export only after replay verification. Authentication stays in the HTTP boundary. */
export function aiMatchExport(room:Room){
 if(!room.record||!room.game)throw new Error('내보낼 AI 대국 기록이 없습니다.');
 validateSnapshotVersions(room.record.versions);
 const replay=replayFromHistory(room.record.initialState,room.game);
 if(JSON.stringify(room.record.decisions.flatMap(d=>d.requests))!==JSON.stringify(replay.decisions.map(d=>d.request)))throw new Error('방의 결정 기록과 게임 히스토리가 일치하지 않습니다.');
 return {record:structuredClone(room.record),replay,finalState:structuredClone(room.game),verification:'replayed-identical-state' as const};
}
