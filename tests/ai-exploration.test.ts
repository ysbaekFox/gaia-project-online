import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {defaultExploration,diverseCandidates,visitProbabilities,sampleIndex,validateExploration} from '../src/ai/exploration.ts';
import {seededRandom} from '../src/map/state.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {applyAiDecision,aiSeatToAct,aiMatchExport} from '../src/multiplayer/ai-room.ts';
import {replayGame} from '../src/game/replay.ts';
import {pinAiProfile,loadAiRuntime} from '../server/ai-profile.ts';
import {createAiScheduler,runAiWorker} from '../server/ai-scheduler.ts';
import type {AiRunner} from '../server/ai-scheduler.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {applyInitialPlacement,currentStep,legalInitialCells} from '../src/game/setup.ts';
import {previewGameAction} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {saveDataset} from '../server/ai-store.ts';
import {runSelfPlayBatch} from '../server/self-play.ts';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const profile=()=>({policyVersion:SEARCH_POLICY,maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),iterations:4,depth:2,rollout:0,branching:4,exploration:defaultExploration()}});
const ready=(mode:'base'|'lost-fleet'='base',count:2|3|4=2,id='exploration')=>pinAiProfile(startRoom(pinAiProfile(createRoom(id,'host','host',mode,count,false,'self-play'),profile()),'host',0,`${mode}:${count}:${id}`));
async function until(f:()=>boolean){for(let i=0;!f();i++){assert.ok(i<400,'scheduler timeout');await sleep(10);}}

test('exploration keeps the best candidate and reserves reproducible slots beyond the greedy cutoff',()=>{
 const candidates=Array.from({length:20},(_,i)=>i),choose=(seed:string)=>diverseCandidates(candidates,8,.25,seededRandom(seed));
 assert.deepEqual(choose('a'),choose('a'));assert.notDeepEqual(choose('a'),choose('b'));
 const r=choose('a');assert.equal(r.candidates.length,8);assert.equal(new Set(r.candidates).size,8);assert.equal(r.candidates[0],0);assert.equal(r.randomCandidates.length,2);assert.ok(r.randomCandidates.every(i=>i>=8));
 assert.deepEqual(diverseCandidates(candidates,8,0,seededRandom('a')).candidates,candidates.slice(0,8));
 assert.deepEqual(diverseCandidates(candidates,1,1,seededRandom('a')).candidates,[0]);assert.deepEqual(candidates,Array.from({length:20},(_,i)=>i));
});
test('visit sampling includes non-greedy moves, excludes unvisited moves and cools toward the best',()=>{
 const early=visitProbabilities([12,6,2,0],1),late=visitProbabilities([12,6,2,0],.25);
 assert.deepEqual(early,[.6,.3,.1,0]);assert.ok(late[0]>early[0]);assert.equal(late[3],0);assert.deepEqual(visitProbabilities([12,6,2,0],0),[1,0,0,0]);
 const rng=seededRandom('sampling'),counts=[0,0,0,0];for(let i=0;i<2000;i++)counts[sampleIndex(early,rng)]++;
 assert.ok(counts[0]>counts[1]&&counts[1]>counts[2]&&counts[2]>100);assert.equal(counts[3],0);
 assert.ok(visitProbabilities([512,1],.000001).every(Number.isFinite));
 for(const e of [{...defaultExploration(),earlyTemperature:NaN},{...defaultExploration(),candidateFraction:2},{...defaultExploration(),lateTemperature:1.5},{...defaultExploration(),coolingRound:7}])assert.throws(()=>validateExploration(e));
});
test('runtime concurrency/delay configuration is bounded; exploration is pinned only for new self-play seats',()=>{
 assert.deepEqual(loadAiRuntime({}),{aiConcurrency:2,aiDelayMs:1800,aiSelfPlayDelayMs:0});assert.equal(loadAiRuntime({GAIA_AI_CONCURRENCY:'4'}).aiConcurrency,4);
 for(const value of [10,16,32])assert.equal(loadAiRuntime({GAIA_AI_CONCURRENCY:String(value)}).aiConcurrency,value);
 for(const value of ['0','33','1.5','','no'])assert.throws(()=>loadAiRuntime({GAIA_AI_CONCURRENCY:value}));assert.throws(()=>loadAiRuntime({GAIA_AI_SELF_PLAY_DELAY_MS:'-1'}));
 const p=profile(),self=ready(),mixed=pinAiProfile(createRoom('mixed','host','host','base',2,false,'opponents'),p);
 assert.ok(self.seats!.every(s=>s.ai!.search!.exploration));assert.ok(mixed.seats!.filter(s=>s.ai).every(s=>!s.ai!.search!.exploration));assert.ok(p.search.exploration);
 assert.deepEqual(pinAiProfile(JSON.parse(JSON.stringify(self))).seats,self.seats);assert.deepEqual(self.record!.seats,self.seats);
 const old=startRoom(createRoom('old','host','host','base',2,false,'self-play'),'host',0,'old');assert.deepEqual(pinAiProfile(old).seats,old.seats);
 const excluded=aiMatchExport(self);excluded.record.purpose='evaluation';assert.throws(()=>saveDataset([excluded]),/평가 전용/);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`exploration ${mode}/${count}: seeded decisions, probability trace and authoritative replay`,async()=>{
 const room=ready(mode,count),before=structuredClone(room),settings=aiSeatToAct(room)!.ai!;
 const d=await chooseSearchDecision(room.game!,settings);assert.deepEqual(await chooseSearchDecision(room.game!,settings),d);assert.deepEqual(room,before);
 const trace=d.analysis.search!,root=trace.roots[0];assert.equal(root.temperature,1);if(legalInitialCells(room.game!).length>4)assert.ok(root.randomCandidates!.length);assert.ok(Math.abs(root.visits.reduce((n,v)=>n+v.probability!,0)-1)<1e-10);
 assert.ok(root.visits.some(v=>JSON.stringify(v.action)===JSON.stringify(root.selected)&&v.probability!>0));
 const next=applyAiDecision(room,room.revision,d);assert.deepEqual(replayGame(aiMatchExport(next).replay),next.game);
 const tampered=structuredClone(d);tampered.analysis.search!.exploration!.settings.earlyTemperature=.2;assert.throws(()=>applyAiDecision(room,room.revision,tampered),/탐색 설정/);
});
test('self-play candidate randomization retains legal requests and changes within-family choices; main actions cool in round 4',async()=>{
 let state=ready().game!;while(currentStep(state)){const step=currentStep(state)!;state=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:step.ownerId,structureType:step.structureType,stepIndex:state.placement.index,position:legalInitialCells(state)[0]});}state=finishRoundOne(state);
 const generated=(seed:string)=>generateCandidates(state,state.action.currentPlayerId,{maxCandidates:12,random:seededRandom(seed)}).candidates;
 assert.deepEqual(generated('a'),generated('a'));assert.notDeepEqual(generated('a'),generated('b'));assert.ok(generated('a').every(c=>previewGameAction(state,c.action).legal));
 const settings={...profile(),seed:'main-exploration'},early=await chooseSearchDecision(state,settings);assert.equal(early.analysis.search!.roots[0].temperature,1);
 state.round.number=4;const late=await chooseSearchDecision(state,settings);assert.equal(late.analysis.search!.roots[0].temperature,.25);
 const config={...settings,search:{...settings.search,datasetVersion:'a'.repeat(64),setupGroup:'g'}};
 const fallback=await chooseSearchDecision(state,config,async()=>{throw new Error('offline');});assert.equal(fallback.analysis.search!.fallback,'baseline-v2');assert.deepEqual(fallback.analysis.search!.exploration!.settings,settings.search.exploration);
});
test('four actual workers progress separate rooms without duplicate commits and retain a seeded decision across reload',async()=>{
 const rooms=new Map(Array.from({length:4},(_,i)=>{const r=ready(i%2?'lost-fleet':'base',2,`parallel-${i}`);return [r.id,r];}));
 let active=0,peak=0;const saved=new Set<string>(),runner:AiRunner=room=>{active++;peak=Math.max(peak,active);const task=runAiWorker(room);return {promise:task.promise.finally(()=>active--),cancel:task.cancel};};
 const scheduler=createAiScheduler({getRoom:id=>rooms.get(id),saveRoom:r=>{assert.ok(!saved.has(r.id));saved.add(r.id);rooms.set(r.id,{...r,ai:{...r.ai!,paused:true}});},runner,concurrency:4,delayMs:0});
 try{for(const id of rooms.keys()){scheduler.notify(id);scheduler.notify(id);}await until(()=>saved.size===4);assert.equal(peak,4);
  for(const room of rooms.values()){assert.equal(room.record!.decisions.length,1);assert.equal(room.game!.structures.length,1);assert.deepEqual(replayGame(aiMatchExport(room).replay),room.game);}
  const room=rooms.values().next().value!;room.ai!.paused=false;const copy=JSON.parse(JSON.stringify(room));const task=runAiWorker(copy);
  try{assert.deepEqual(await task.promise,await chooseSearchDecision(room.game!,aiSeatToAct(room)!.ai!));}finally{task.cancel();}
 }finally{scheduler.stop();}
});
test('self-play can skip the display delay while human-game AI retains it',async()=>{
 const self=ready(),mixed={...ready(),id:'mixed-delay',ai:{...ready().ai!,mode:'opponents' as const}},rooms=new Map([[self.id,self],[mixed.id,mixed]]),calls:string[]=[];
 const scheduler=createAiScheduler({getRoom:id=>rooms.get(id),saveRoom(){},runner:r=>{calls.push(r.id);return {promise:new Promise(()=>{}),cancel(){}};},delayMs:60000,selfPlayDelayMs:0,concurrency:4});
 try{scheduler.notify(mixed.id);scheduler.notify(self.id);await until(()=>calls.length===1);assert.deepEqual(calls,[self.id]);}finally{scheduler.stop();}
});
test('batch records every failed room, continues its queue and refuses to overwrite an earlier run',async()=>{
 const out=mkdtempSync(join(tmpdir(),'gaia-batch-failure-')),invalid=profile();invalid.search.iterations=0;
 const options={games:3,concurrency:2,mode:'base' as const,players:2 as const,seed:'failed-batch',out,profile:invalid};
 try{
  const report=await runSelfPlayBatch(options);assert.equal(report.completed,0);assert.equal(report.failed,3);assert.equal(report.peakWorkers,2);
  assert.ok(report.results.every(r=>r.status==='failed'&&r.decisions===0&&!r.scores));assert.equal(readdirSync(out).filter(f=>f.endsWith('.record.json')).length,0);
  const before=readFileSync(join(out,'report.json'),'utf8');await assert.rejects(runSelfPlayBatch(options),/EEXIST/);assert.equal(readFileSync(join(out,'report.json'),'utf8'),before);
 }finally{rmSync(out,{recursive:true,force:true});}
});
