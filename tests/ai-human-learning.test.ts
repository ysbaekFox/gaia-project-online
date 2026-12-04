import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {exampleGame} from './human-learning-helpers.ts';
import {saveHumanGame,startHumanPractice} from '../server/human-games.ts';
import {humanPosition} from '../server/human-training.ts';
import {buildWinDataset,winSplit} from '../server/win-dataset.ts';
import {setupGroup} from '../server/ai-store.ts';
import {createRoom} from '../src/multiplayer/room.ts';
import {loadOrCreateFixedSetup} from '../server/fixed-setup.ts';
import {replayGame} from '../src/game/replay.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
function seeds(split:'train'|'evaluation',human:boolean){for(let n=0;;n++){const seed=`human-test-${human}-${n}`;if(winSplit(setupGroup(seed,'base',2))===split)return seed;}}
const humanTrain=exampleGame(seeds('train',true)),humanEval=exampleGame(seeds('evaluation',true));

test('completed human games are anonymized/idempotent and preserve all requests; partial/altered results rejected',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'human-save-'));try{
  const {exported:e}=await humanTrain,original=structuredClone(e),saved=saveHumanGame(e,dir);assert.equal(saveHumanGame(e,dir).id,saved.id);assert.equal(readdirSync(join(dir,'general')).length,1);
  const raw=readFileSync(saved.file,'utf8');assert.ok(!raw.includes('private-test-name'));assert.ok(!raw.includes('credential'));
  const stored=JSON.parse(raw);assert.equal(stored.record.source,'human-ai');assert.deepEqual(replayGame(stored.replay),e.finalState);assert.deepEqual(e,original);
  const partial=structuredClone(e);partial.record.status='playing';assert.throws(()=>saveHumanGame(partial,dir),/완료/);
  const bad=structuredClone(e);bad.finalState.players[0].resources.vp++;assert.throws(()=>saveHumanGame(bad,dir),/재현/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('fixed human practice preserves authoritative setup and authorization',()=>{
 const dir=mkdtempSync(join(tmpdir(),'human-fixed-'));try{
  const fixed=loadOrCreateFixedSetup(join(dir,'setup.json'),'human-fixed','lost-fleet',4),room=createRoom('practice','host','host','lost-fleet',4,false,'opponents','p1');
  assert.throws(()=>startHumanPractice(room,'wrong',0,'ignored',fixed));
  const started=startHumanPractice(room,'host',0,'ignored',fixed);assert.deepEqual(started.game,fixed.initialState);assert.equal(started.record!.fixedSetup!.fingerprint,fixed.fingerprint);assert.equal(started.record!.source,'human-ai');
  assert.equal(started.seats![0].controller,'human');assert.equal(started.seats!.filter(s=>s.controller==='ai').length,3);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('human choices become one-hot targets without invented visits; exact chosen action and legal alternatives are retained',async()=>{
 const {exported:e}=await humanTrain,request=e.replay.decisions[0].request,s=e.replay.initialState,owner='ownerId' in request?request.ownerId:request.playerId,before=contentFingerprint(s);
 const row=humanPosition(s,request,owner,e.finalState,{economy:true,weight:1,strategyVersion:'expert-strategy-v2',maxCandidates:2});
 assert.equal(contentFingerprint(s),before);assert.equal(row.policySource,'human-choice-v1');assert.deepEqual(row.policyTargets,[1,0]);assert.equal('visits' in row,false);assert.deepEqual(row.requests[0],request);assert.ok(row.candidateCoverage.selectedIncluded);assert.equal(row.candidateCoverage.exhaustive,false);
 assert.throws(()=>humanPosition(s,request,'p999',e.finalState,{economy:false,weight:1,maxCandidates:2}),/소유자/);
});
test('mixed datasets keep human/AI provenance and whole-setup splits; configured source loss mass is exact',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'human-mixed-'));try{
  const self=join(dir,'self');mkdirSync(self);const human=join(dir,'human');
  for(const split of ['train','evaluation'] as const){const e=(await exampleGame(seeds(split,false),false)).exported;writeFileSync(join(self,`${split}.record.json`),JSON.stringify(e));saveHumanGame((await (split==='train'?humanTrain:humanEval)).exported,human);}
  const m=buildWinDataset({sources:[self],humanSources:[join(human,'general')],humanFraction:.2,humanCandidates:6,samplesPerGame:8,seed:'test',root:join(dir,'ai'),encoderVersion:'structured-state-v2',strategyVersion:'expert-strategy-v2',objective:'win-score-economy-v1'});
  const rows=readFileSync(join(dir,'ai','policy-datasets',m.version,'rows.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.equal(m.rows,32);assert.equal(m.records.filter(r=>r.source==='human-ai').length,2);
  for(const split of ['train','evaluation']){const group=rows.filter(r=>r.split===split),total=group.reduce((n,r)=>n+r.sampleWeight,0),humanWeight=group.filter(r=>r.policySource==='human-choice-v1').reduce((n,r)=>n+r.sampleWeight,0);assert.ok(Math.abs(humanWeight/total-.2)<1e-10);}
  for(const r of rows.filter(r=>r.policySource==='human-choice-v1')){assert.equal(r.visits,undefined);assert.equal(r.policyTargets[0],1);assert.equal(r.policyTargets.reduce((a:number,b:number)=>a+b,0),1);assert.ok(r.opponentPolicies.length);}
  assert.ok(rows.some(r=>r.policySource==='search-visits-v1'));
  assert.throws(()=>buildWinDataset({sources:[join(human,'general')],samplesPerGame:2,seed:'bad',root:join(dir,'bad')}),/humanSources/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('fixed setup human examples mix with same-setup search records and reject another setup',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'human-fixed-data-'));try{
  const fixed=loadOrCreateFixedSetup(join(dir,'fixed.json'),'human-fixed-data','base',2),self=join(dir,'self'),human=join(dir,'human');mkdirSync(self);
  for(const split of ['train','evaluation'] as const){const e=(await exampleGame(`fixed-${split}`,false,fixed)).exported;e.record.fixedSetup!.split=split;writeFileSync(join(self,`${split}.record.json`),JSON.stringify(e));}
  saveHumanGame((await exampleGame('fixed-person',true,fixed)).exported,human);
  const options={sources:[self],humanSources:[join(human,fixed.fingerprint)],samplesPerGame:4,seed:'fixed-test',encoderVersion:'structured-state-v2',strategyVersion:'expert-strategy-v2',objective:'win-score-economy-v1',root:join(dir,'ai'),fixedSetupFingerprint:fixed.fingerprint};
  const m=buildWinDataset(options);assert.equal(m.fixedSetupFingerprint,fixed.fingerprint);assert.equal(m.rows,12);
  const rows=readFileSync(join(dir,'ai','policy-datasets',m.version,'rows.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  const h=rows.filter(r=>r.policySource==='human-choice-v1');assert.equal(h.length,4);assert.equal(new Set(h.map(r=>r.split)).size,1);assert.ok(h.every(r=>r.splitGroup===r.recordId));
  assert.throws(()=>buildWinDataset({...options,fixedSetupFingerprint:'0'.repeat(64)}),/고정 셋업/);
  assert.throws(()=>buildWinDataset({...options,fixedSetupFingerprint:undefined}),/고정 셋업/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
