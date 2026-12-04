import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeGame,VECTOR_SIZE} from '../src/ai/encoding.ts';
import {SEARCH_POLICY,VALUE_VERSION,retrievalQuery,compatibleNeighbors} from '../src/ai/experience.ts';
import type {Neighbor} from '../src/ai/experience.ts';
import {chooseSearchDecision,defaultSearch,selectMaxN,rebindExperience} from '../src/ai/search.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {createRoom,startRoom,executeOwnedCommand,controlAiRoom} from '../src/multiplayer/room.ts';
import {applyAiDecision,aiMatchExport,aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {saveDataset,verifyDataset,activateDataset,sha,setupGroup} from '../server/ai-store.ts';
import {runAiWorker} from '../server/ai-scheduler.ts';
import type {AiSettings} from '../src/ai/types.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {currentStep,applyInitialPlacement,legalInitialCells} from '../src/game/setup.ts';
import {replayGame} from '../src/game/replay.ts';
import {finishRoundOne} from './round-helpers.ts';
const settings=():AiSettings=>({policyVersion:SEARCH_POLICY,seed:'search-test',maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),iterations:4,depth:3,rollout:1,branching:3}});
function ready(mode:'base'|'lost-fleet'='base',count:2|3|4=2){
 let room=pinAiProfile(createRoom('search','host','host',mode,count,false,'self-play'),settings());room=pinAiProfile(startRoom(room,'host',0,`search-${mode}-${count}`));return room;
}
function actionState(){let s=ready().game!;while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}return finishRoundOne(s);}
test('encoder is finite, fixed dimensional and sensitive to individual research and spatial ownership',()=>{
 const s=actionState(),before=structuredClone(s),v=encodeGame(s);assert.equal(v.vector.length,VECTOR_SIZE);assert.ok(v.vector.every(Number.isFinite));assert.ok(Math.abs(Math.hypot(...v.vector)-1)<1e-10);
 assert.deepEqual(encodeGame(JSON.parse(JSON.stringify(s))),v);assert.deepEqual(s,before);
 const changed=structuredClone(s);changed.players[0].research.science++;assert.notDeepEqual(encodeGame(changed).vector,v.vector);
 changed.players[0].research.science--;changed.structures[0].position.q++;assert.notDeepEqual(encodeGame(changed).vector,v.vector);
 s.history=[];s.action.turn++;s.main.revision++;assert.deepEqual(encodeGame(s).vector,v.vector);
});
test('MaxN chooses the current player component, not root player or a coalition',()=>{
 const a={visits:10,sum:[9,1,1,1],prior:.5},b={visits:10,sum:[1,9,9,9],prior:.5};
 assert.equal(selectMaxN([a,b],0,20),a);assert.equal(selectMaxN([a,b],1,20),b);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`MCTS ${mode}/${count}: legal atomic setup decision, seed determinism and immutable input`,async()=>{
 const r=ready(mode,count),before=structuredClone(r),config=r.seats![0].ai!;
 const d=await chooseSearchDecision(r.game!,config);assert.deepEqual(await chooseSearchDecision(r.game!,config),d);assert.deepEqual(r,before);
 assert.ok(d.analysis.search!.iterations>0);assert.equal(d.analysis.search!.retrieval.status,'disabled');
 const next=applyAiDecision(r,r.revision,d);assert.equal(next.game!.structures.length,1);assert.deepEqual(replayGame(aiMatchExport(next).replay),next.game);
});
test('search main action completes own pending inputs, leaves opponent power response for its owner',async()=>{
 const s=actionState(),before=structuredClone(s),r=ready();r.game=s;r.record!.initialState=structuredClone(s);
 const d=await chooseSearchDecision(s,settings()),next=applyAiDecision(r,r.revision,d);assert.deepEqual(s,before);assert.ok(!next.game!.main.pending.length);
 assert.deepEqual(replayGame(aiMatchExport(next).replay),next.game);
 s.main.passed=['p2'];s.action.pendingPower=[{playerId:'p2',power:2}];
 const response=await chooseSearchDecision(s,settings());assert.equal(response.playerId,'p2');assert.equal(response.command.kind,'action');
 assert.equal(response.command.kind==='action'&&response.command.action.type,'RESOLVE_POWER');
});
test('compatible retrieval affects actual search priors and value; invalid hints and held-out/setup matches are excluded',async()=>{
 const s=actionState(),config=settings();config.search!.datasetVersion='a'.repeat(64);config.search!.setupGroup='excluded';
 const query=retrievalQuery(s,'p1',config.search!.datasetVersion,'excluded');
 const action=getLegalGameActions(s).find(a=>a.type==='RESEARCH')!;assert.ok(action);
 const hit:Neighbor={id:'point',score:.99,vector:query.vector,payload:{...query.must as any,setupGroup:'different',recordId:'r',decision:1,source:'self-play',action,remainingScores:[140,80]}};
 assert.equal(compatibleNeighbors(query,[hit,{...hit,payload:{...hit.payload,split:'evaluation'}},{...hit,payload:{...hit.payload,setupGroup:'excluded'}},{...hit,payload:{...hit.payload,encoderVersion:'old'}}]).length,1);
 const without=await chooseSearchDecision(s,config,async()=>[]),withHits=await chooseSearchDecision(s,config,async()=>[hit]);
 assert.equal(withHits.analysis.search!.retrieval.status,'used');assert.ok(withHits.analysis.search!.retrieval.priorApplications>0);assert.ok(withHits.analysis.search!.retrieval.valueApplications>0);
 assert.notDeepEqual(withHits.analysis.search!.roots[0].visits,without.analysis.search!.roots[0].visits);
 const invalid={...hit,payload:{...hit.payload,action:{...action,track:'invalid'} as any}};
 const rejected=await chooseSearchDecision(s,config,async()=>[invalid]);assert.equal(rejected.analysis.search!.retrieval.rejectedActions,1);assert.equal(rejected.analysis.search!.retrieval.status,'no-matches');
 assert.equal(rebindExperience(s,{type:'CHOOSE_CHARGE',playerId:'p1',turn:0,revision:0,option:0}),null);
});
test('retrieval failure explicitly uses baseline and preserves pinned search policy',async()=>{
 const s=actionState(),config=settings();config.search!.datasetVersion='b'.repeat(64);config.search!.setupGroup='g';
 const d=await chooseSearchDecision(s,config,async()=>{throw new Error('offline');});
 assert.equal(d.analysis.search!.fallback,'baseline-v2');assert.equal(d.analysis.search!.retrieval.status,'failed');assert.equal(d.analysis.policyVersion,SEARCH_POLICY);
 assert.deepEqual(d.command,chooseAiDecision(s,{...config,policyVersion:'baseline-v2'}).command);
});
test('real worker uses MCTS; changed encoder or dataset metadata cannot commit',async()=>{
 const r=ready(),task=runAiWorker(r);try{const d=await task.promise;assert.equal(d.analysis.policyVersion,SEARCH_POLICY);assert.ok(d.analysis.search?.iterations);assert.throws(()=>applyAiDecision(r,r.revision,{...d,analysis:{...d.analysis,search:{...d.analysis.search!,datasetVersion:'x'}}}));}finally{task.cancel();}
});
test('finished replay produces immutable versioned dataset; raw SHA, holdout split and restore are checked',()=>{
 const root=mkdtempSync(join(tmpdir(),'gaia-experience-'));
 try{
  let room=startRoom(createRoom('dataset','host','host','base',2,false,'self-play'),'host',0,'ai-base-2');
  for(let i=0;room.game!.round.phase!=='ended';i++){assert.ok(i<1000);const seat=aiSeatToAct(room)!;room=applyAiDecision(room,room.revision,chooseAiDecision(room.game!,seat.ai!));}
  const e=aiMatchExport(room);
  const m=saveDataset([e],root);assert.equal(verifyDataset(root,m.version).version,m.version);assert.equal(saveDataset([e],root).version,m.version);
  const points=readFileSync(join(root,'datasets',m.version,'points.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x));
  assert.equal(new Set(points.map(x=>x.payload.split)).size,1);assert.ok(points.every(x=>x.payload.setupGroup===setupGroup(e.record.setupSeed,'base',2)));
  assert.equal(points[0].payload.remainingScores[0],e.finalState.players[0].resources.vp-e.record.initialState.players[0].resources.vp);
  assert.ok(!readFileSync(join(root,'records',`${m.records[0]}.json`),'utf8').includes('credential'));
  const bad=structuredClone(e);bad.finalState.players[0].resources.vp++;assert.throws(()=>saveDataset([bad],root));
  bad.record.status='playing';assert.throws(()=>saveDataset([bad],root));
  writeFileSync(join(root,'datasets',m.version,'points.jsonl'),'corrupt');assert.throws(()=>verifyDataset(root,m.version));
 }finally{rmSync(root,{recursive:true,force:true});}
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`MCTS full authoritative room ${mode}/${count} finishes and replays`,async()=>{
 let r=ready(mode,count);
 for(let i=0;r.game!.round.phase!=='ended';i++){
  assert.ok(i<1000,'finite game');const seat=aiSeatToAct(r)!;
  r=applyAiDecision(r,r.revision,await chooseSearchDecision(r.game!,seat.ai!));
  if(i%30===0)r=JSON.parse(JSON.stringify(r));
 }
 const exported=aiMatchExport(r);assert.deepEqual(replayGame(exported.replay),r.game);assert.equal(exported.record.status,'completed');
 console.log(JSON.stringify({mode,count,policy:SEARCH_POLICY,iterations:settings().search!.iterations,decisions:r.record!.decisions.length,scores:r.game!.players.map(p=>p.resources.vp)}));
});
