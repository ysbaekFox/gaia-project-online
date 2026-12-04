import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadOrCreateFixedSetup,validateFixedSetup,startFixedRoom,fixedTrainingSplit} from '../server/fixed-setup.ts';
import {createRoom} from '../src/multiplayer/room.ts';
import {sha} from '../server/ai-store.ts';
import {validateBatchOptions} from '../server/self-play.ts';
import {defaultLearning,validateLearning} from '../server/learning-loop.ts';
for(const mode of ['base','lost-fleet'] as const)for(const players of [2,3,4] as const)test(`fixed ${mode}/${players}: byte-preserving restore, independent states and per-game search seeds`,()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-fixed-'));try{
  const file=join(dir,'fixed.json'),fixed=loadOrCreateFixedSetup(file,'fixed-matrix',mode,players),bytes=readFileSync(file,'utf8');
  const loaded=loadOrCreateFixedSetup(file,'fixed-matrix',mode,players,true);assert.equal(readFileSync(file,'utf8'),bytes);assert.deepEqual(loaded,fixed);
  const a=startFixedRoom(createRoom('game-a','AI','owner',mode,players,false,'self-play'),fixed),b=startFixedRoom(createRoom('game-b','AI','owner',mode,players,false,'self-play'),fixed);
  assert.equal(sha(a.game),fixed.fingerprint);assert.deepEqual(a.game,b.game);assert.equal(a.game!.placement.index,0);
  assert.notEqual(a.seats![0].ai!.seed,b.seats![0].ai!.seed);
  a.game!.players[0].resources.ore=0;assert.equal(sha(b.game),fixed.fingerprint);assert.equal(sha(fixed.initialState),fixed.fingerprint);
  assert.throws(()=>loadOrCreateFixedSetup(file,'changed',mode,players,true),/시드/);
  const altered=structuredClone(fixed);altered.initialState.players[0].resources.ore++;assert.throws(()=>validateFixedSetup(altered,mode,players),/지문/);
  writeFileSync(file,JSON.stringify(altered));assert.throws(()=>loadOrCreateFixedSetup(file,'fixed-matrix',mode,players,true),/지문/);
  assert.throws(()=>loadOrCreateFixedSetup(join(dir,'missing.json'),'fixed-matrix',mode,players,true),/없습니다/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('fixed collection holds out whole games and rejects a different setup list',()=>{
 assert.deepEqual(Array.from({length:2},(_,i)=>fixedTrainingSplit(i,2)),['train','evaluation']);
 assert.equal(Array.from({length:16},(_,i)=>fixedTrainingSplit(i,16)).filter(s=>s==='evaluation').length,4);
 assert.throws(()=>validateLearning({...defaultLearning,fixedSetupSeed:'one-map',evalSetups:4}),/eval-setups/);
 validateLearning({...defaultLearning,fixedSetupSeed:'one-map',evalSetups:1});
 const dir=mkdtempSync(join(tmpdir(),'gaia-fixed-'));try{
  const fixed=loadOrCreateFixedSetup(join(dir,'s.json'),'fixed-test','base',2);
  const batch={games:2,concurrency:1,mode:'base' as const,players:2 as const,seed:'search',out:dir,profile:{policyVersion:'baseline-v2',maxCandidates:16,timeoutMs:15000},fixedSetup:fixed};
  validateBatchOptions(batch);assert.throws(()=>validateBatchOptions({...batch,setupSeeds:['a','b']}),/혼합/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
