import test from 'node:test';
import assert from 'node:assert/strict';
import {createAiWorkerPool} from '../server/ai-worker-pool.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {aiSeatToAct,applyAiDecision} from '../src/multiplayer/ai-room.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {cloneGameState} from '../src/game/clone-state.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
const ready=(id='pool')=>startRoom(createRoom(id,'host','host','base',2,false,'self-play'),'host',0,'scheduler');

test('ten warm workers execute isolated rooms concurrently above the former eight-worker cap',async()=>{
 const pool=createAiWorkerPool(10),rooms=Array.from({length:10},(_,i)=>ready(`parallel-${i}`));
 try{
  const decisions=await Promise.all(rooms.map(r=>pool.run(r).promise));
  decisions.forEach((d,i)=>assert.deepEqual(d,chooseAiDecision(rooms[i].game!,aiSeatToAct(rooms[i])!.ai!)));
  assert.equal(pool.stats.peakBusy,10);assert.equal(pool.stats.created,10);assert.equal(pool.stats.completed,10);
 }finally{pool.close();}
 const maximum=createAiWorkerPool(32);maximum.close();
 for(const n of [0,33,1.5,NaN])assert.throws(()=>createAiWorkerPool(n));
});

test('GameState clone preserves values and aliasing while isolating every mutable branch',()=>{
 const state=ready().game!,copy=cloneGameState(state);assert.deepEqual(copy,structuredClone(state));
 copy.players[0].resources.ore++;copy.map.sectors[0].rotation=180;copy.main.used.push('test');assert.notDeepEqual(copy,state);
 const withAlias:any={...state,extra:{missing:undefined,number:NaN,array:[1,,3]}};withAlias.alias=withAlias.extra;withAlias.self=withAlias;
 const cloned:any=cloneGameState(withAlias);assert.deepEqual(cloned,structuredClone(withAlias));assert.equal(cloned.extra,cloned.alias);assert.equal(cloned.self,cloned);
});
test('warm worker handles successive rooms and policies identically without inheriting state',async()=>{
 const pool=createAiWorkerPool(1);
 try{for(const id of ['pool-a','pool-b','pool-a']){
  const r=ready(id),before=structuredClone(r),d=await pool.run(r).promise;assert.deepEqual(d,chooseAiDecision(r.game!,aiSeatToAct(r)!.ai!));assert.deepEqual(r,before);
 }assert.equal(pool.stats.created,1);assert.equal(pool.stats.completed,3);
 }finally{pool.close();}
});
test('cancelling a busy worker replaces only that worker and queued inputs remain snapshots',async()=>{
 const pool=createAiWorkerPool(1),r=ready(),original=structuredClone(r),first=pool.run(r),second=pool.run(r);
 const rejected=assert.rejects(first.promise,/취消|취소/);r.game!.players[0].resources.ore++;
 first.cancel();await rejected;
 try{const d=await second.promise;assert.deepEqual(d,chooseAiDecision(original.game!,aiSeatToAct(original)!.ai!));assert.equal(pool.stats.created,2);
  first.cancel();assert.equal(pool.stats.created,2);assert.equal(pool.stats.cancelled,1);
 }finally{pool.close();}
});
test('pool shutdown rejects busy and queued jobs; completed task cancellation does not kill a reused worker',async()=>{
 const pool=createAiWorkerPool(1),first=pool.run(ready());await first.promise;const busy=pool.run(ready('next')),queued=pool.run(ready('last'));
 first.cancel();assert.equal(pool.stats.cancelled,0);const errors=[assert.rejects(busy.promise,/종료/),assert.rejects(queued.promise,/종료/)];pool.close();await Promise.all(errors);
});
test('optional value inference affects leaves and records its pinned version/device; missing inference is rejected',async()=>{
 const version='a'.repeat(64),profile={policyVersion:SEARCH_POLICY,maxCandidates:8,timeoutMs:15000,search:{...defaultSearch(),iterations:3,depth:2,rollout:0,valueModelVersion:version}};
 const room=pinAiProfile(startRoom(pinAiProfile(createRoom('model','host','host','base',2,false,'self-play'),profile),'host',0,'model'));
 const config=aiSeatToAct(room)!.ai!;
 await assert.rejects(chooseSearchDecision(room.game!,config),/가치 모델/);
 let calls=0;const decision=await chooseSearchDecision(room.game!,config,undefined,async s=>{calls++;return {values:s.players.map(()=>120),device:'test-double'};});
 assert.equal(calls,3);assert.deepEqual(decision.analysis.search!.valueModel,{version,calls:3,device:'test-double'});applyAiDecision(room,room.revision,decision);
 const altered=structuredClone(decision);altered.analysis.search!.valueModel!.version='b'.repeat(64);assert.throws(()=>applyAiDecision(room,room.revision,altered),/가치 모델/);
 const {valueModelVersion,...without}=config.search!;const baseline=await chooseSearchDecision(room.game!,{...config,search:without});assert.notDeepEqual(decision.analysis.search!.roots[0].visits.map(x=>x.mean),baseline.analysis.search!.roots[0].visits.map(x=>x.mean));
 await assert.rejects(chooseSearchDecision(room.game!,config,undefined,async()=>({values:[NaN,2],device:'test-double'})),/예측/);
});
