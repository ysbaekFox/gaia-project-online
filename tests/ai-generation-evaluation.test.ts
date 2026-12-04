import test from 'node:test';
import assert from 'node:assert/strict';
import {SAME_GENERATION,generationBatchOptions,generationGameResult,summarizeGeneration} from '../server/generation-evaluation.ts';
import {defaultLearning,validateLearning} from '../server/learning-loop.ts';
import {validateBatchOptions} from '../server/self-play.ts';
import {pinAiProfile,assertSameModelSeats} from '../server/ai-profile.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {defaultSearch} from '../src/ai/search.ts';
import {defaultExploration} from '../src/ai/exploration.ts';
const version='a'.repeat(64),nextVersion='b'.repeat(64);
const profile={policyVersion:'mcts-retrieval-v1',maxCandidates:8,timeoutMs:15000,search:{...defaultSearch(),valueModelVersion:version,rollout:0}};

test('new learning uses current-generation protocol; historical resumes are explicitly rejected',()=>{
 assert.equal(defaultLearning.matchProtocol,SAME_GENERATION);validateLearning(defaultLearning);
 assert.throws(()=>validateLearning({...defaultLearning,matchProtocol:undefined}),/새 --out/);
 assert.throws(()=>validateLearning({...defaultLearning,matchProtocol:'historical'}),/새 --out/);
});
for(const mode of ['base','lost-fleet'] as const)for(const players of [2,3,4] as const)test(`${mode}/${players}: all seats pin one generation and old/live/replay seat mixtures are rejected`,()=>{
 let room=pinAiProfile(startRoom(pinAiProfile(createRoom(`same-${mode}-${players}`,'host','host',mode,players,false,'self-play'),profile),'host',0,`same-${mode}-${players}`));
 assertSameModelSeats(room,version);
 const newProfile={...profile,search:{...profile.search,valueModelVersion:nextVersion}};room=pinAiProfile(room,newProfile);assertSameModelSeats(room,nextVersion);
 assert.ok(room.seats!.every(s=>s.ai!.search!.valueModelVersion===nextVersion));
 const oldSeat=structuredClone(room);oldSeat.seats![1].ai!.search!.valueModelVersion=version;assert.throws(()=>assertSameModelSeats(oldSeat,nextVersion),/다른 모델/);
 const oldRecord=structuredClone(room);oldRecord.record!.seats[0].ai!.search!.valueModelVersion=version;assert.throws(()=>assertSameModelSeats(oldRecord,nextVersion),/다른 모델/);
 const human=structuredClone(room);human.seats![0].controller='human';assert.throws(()=>assertSameModelSeats(human,nextVersion),/사람/);
});
test('evaluation uses stable setups across generations without an incumbent or a candidate seat',()=>{
 const options={profile,seed:'same-series',mode:'base' as const,players:4 as const,setups:2,concurrency:2,out:'first'};
 const a=generationBatchOptions(options),b=generationBatchOptions({...options,out:'second',profile:{...profile,search:{...profile.search,valueModelVersion:nextVersion}}});
 assert.equal(a.games,8);assert.equal(a.sameGeneration,true);assert.equal(a.evaluation,true);assert.equal(a.opponent,undefined);assert.equal(a.evaluationMatch,undefined);
 assert.deepEqual(a.setupSeeds,b.setupSeeds);assert.equal(a.seed,b.seed);validateBatchOptions(a);validateBatchOptions(b);
 assert.throws(()=>validateBatchOptions({...a,opponent:profile}),/하나의 모델/);
 assert.throws(()=>validateBatchOptions({...a,evaluationMatch:{candidate:profile,setupSeeds:['one','two']}}),/하나의 모델/);
 assert.throws(()=>generationBatchOptions({...options,profile:{...profile,search:{...profile.search,exploration:defaultExploration()}}}),/무작위/);
});
test('same-generation diagnostics report actual scores/development/power responses without a strength win rate or promotion',()=>{
 const room=pinAiProfile(startRoom(pinAiProfile(createRoom('metrics','host','host','base',2,false,'self-play'),profile),'host',0,'same-metrics'));
 room.record!.purpose='evaluation';room.record!.status='completed';const s=room.game!;s.round.phase='ended';s.players[0].resources.vp=160;s.players[1].resources.vp=100;
 s.main.technologies.p1=[{id:'vp7',covered:true},{id:'pass-types',covered:false,covers:'vp7'}];
 s.history=[true,false].map((accept,i)=>({id:i+1,round:1,turn:1,playerId:'p1',type:'RESOLVE_POWER',label:'test',request:{type:'RESOLVE_POWER',playerId:'p1',turn:1,accept},changes:accept?[{playerId:'p1',resources:{vp:-2},powerBefore:[2,2,0],powerAfter:[0,4,0]}]:[]}));
 const result=generationGameResult(room,version),report=summarizeGeneration([result]);
 assert.equal(report.meanVP,130);assert.equal(report.maxVP,160);assert.equal(report.reached150Rate,.5);assert.equal(report.winnerMeanVP,160);
 assert.equal(result.players[0].advancedTechnologies,1);assert.equal(result.players[0].technologies,2);
 assert.deepEqual(report.passivePower,{responses:2,accepted:1,declined:1,vpPaid:2});
 assert.equal(report.jointWinRate,null);assert.equal(report.gate.accepted,false);
 const failed=structuredClone(room);failed.record!.status='failed';const failure=generationGameResult(failed,version);assert.equal(failure.players.length,0);assert.equal(summarizeGeneration([failure]).meanVP,null);
 const mixed=structuredClone(room);mixed.seats![1].ai!.search!.valueModelVersion=nextVersion;assert.throws(()=>generationGameResult(mixed,version),/다른 모델/);
});
