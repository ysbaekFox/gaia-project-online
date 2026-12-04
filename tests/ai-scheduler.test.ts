import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {createAiScheduler,runAiWorker} from '../server/ai-scheduler.ts';
import type {AiRunner} from '../server/ai-scheduler.ts';
import {createRoom,startRoom,controlAiRoom} from '../src/multiplayer/room.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {AiDecisionError} from '../src/ai/types.ts';
const ready=()=>startRoom(createRoom('test','host','host','base',2,false,'self-play'),'host',0,'scheduler');
async function until(f:()=>boolean){for(let i=0;!f();i++){assert.ok(i<200,'scheduler timed out');await sleep(5);}}
test('scheduler allows one task per room, discards paused/stale work, resumes and cancels on shutdown',async()=>{
 let room=ready();const calls:{resolve:(x:any)=>void;cancelled:boolean;decision:any}[]=[];
 const runner:AiRunner=input=>{let resolve:(x:any)=>void;const promise=new Promise<any>(r=>resolve=r);const call={resolve:resolve!,cancelled:false,decision:chooseAiDecision(input.game!,aiSeatToAct(input)!.ai!)};calls.push(call);return {promise,cancel:()=>{call.cancelled=true;}};};
 const scheduler=createAiScheduler({getRoom:()=>room,saveRoom:r=>{room=r;scheduler.notify(r.id);},runner,delayMs:0});
 try{
  scheduler.notify(room.id);scheduler.notify(room.id);await until(()=>calls.length===1);assert.equal(calls.length,1);
  const revision=room.revision;room=controlAiRoom(room,'host',room.revision,'pause');scheduler.notify(room.id);assert.ok(calls[0].cancelled);
  calls[0].resolve(calls[0].decision);await sleep(10);assert.equal(room.game!.structures.length,0);assert.equal(room.revision,revision+1);
  room=controlAiRoom(room,'host',room.revision,'resume');scheduler.notify(room.id);await until(()=>calls.length===2);
  calls[1].resolve(calls[1].decision);await until(()=>room.game!.structures.length===1);await until(()=>calls.length===3);
  scheduler.stop();assert.ok(calls[2].cancelled);calls[2].resolve(calls[2].decision);await sleep(10);assert.equal(room.game!.structures.length,1);
 }finally{scheduler.stop();}
});
test('worker failures pause with durable reason; no automatic pass or game changes',async()=>{
 let room=ready();const before=structuredClone(room.game);const runner:AiRunner=()=>({promise:Promise.reject(new AiDecisionError('timeout','budget exhausted')),cancel(){}});
 const scheduler=createAiScheduler({getRoom:()=>room,saveRoom:r=>{room=r;scheduler.notify(r.id);},runner,delayMs:0});
 try{scheduler.notify(room.id);await until(()=>!!room.ai!.failure);assert.equal(room.ai!.failure!.code,'timeout');assert.equal(room.record!.status,'failed');assert.equal(room.record!.outcome,undefined);assert.deepEqual(room.game,before);assert.equal(scheduler.thinking(room.id),undefined);}finally{scheduler.stop();}
});
test('persistence failure exposes an error and does not retry forever',async()=>{
 const room=ready();let writes=0,calls=0;
 const runner:AiRunner=r=>{calls++;return {promise:Promise.resolve(chooseAiDecision(r.game!,aiSeatToAct(r)!.ai!)),cancel(){}};};
 const scheduler=createAiScheduler({getRoom:()=>room,saveRoom:()=>{writes++;throw new Error('read-only');},runner,delayMs:0});
 try{scheduler.notify(room.id);await until(()=>!!scheduler.storageError(room.id));await sleep(15);assert.equal(calls,1);assert.equal(writes,2);assert.equal(room.game!.structures.length,0);}finally{scheduler.stop();}
});
test('real worker executes the same policy in isolation',async()=>{
 const room=ready(),expected=chooseAiDecision(room.game!,aiSeatToAct(room)!.ai!),task=runAiWorker(room);
 try{assert.deepEqual(await task.promise,expected);assert.equal(room.game!.structures.length,0);}finally{task.cancel();}
});
test('global worker limit leaves other rooms queued and releases capacity',async()=>{
 const rooms=new Map(['a','b','c'].map(id=>[id,{...ready(),id}]));
 const tasks:{id:string;resolve:(x:any)=>void;decision:any}[]=[];
 const runner:AiRunner=r=>{let resolve:(x:any)=>void;const promise=new Promise<any>(done=>resolve=done);tasks.push({id:r.id,resolve:resolve!,decision:chooseAiDecision(r.game!,aiSeatToAct(r)!.ai!)});return {promise,cancel(){}};};
 const scheduler=createAiScheduler({getRoom:id=>rooms.get(id),saveRoom:r=>{rooms.set(r.id,{...r,ai:{...r.ai!,paused:true}});scheduler.notify(r.id);},runner,delayMs:0,concurrency:2});
 try{for(const id of rooms.keys())scheduler.notify(id);await until(()=>tasks.length===2);await sleep(10);assert.equal(tasks.length,2);tasks[0].resolve(tasks[0].decision);await until(()=>tasks.length===3);assert.equal(tasks[2].id,'c');}
 finally{scheduler.stop();for(const t of tasks)t.resolve(t.decision);}
});
