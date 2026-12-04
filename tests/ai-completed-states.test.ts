import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {saveCompletedStates,readCompletedStates} from '../server/completed-states.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {aiSeatToAct,applyAiDecision,aiMatchExport} from '../src/multiplayer/ai-room.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import {executeGameAction} from '../src/game/actions.ts';
import type {MatchExport} from '../server/ai-store.ts';

let cached:MatchExport;
function completed(){
 if(!cached){
  let room=startRoom(createRoom('complete-states','PRIVATE_NICKNAME','PRIVATE_CREDENTIAL','base',2,false,'self-play'),'PRIVATE_CREDENTIAL',0,'ai-base-2');
  for(let n=0;room.game!.round.phase!=='ended';n++){assert.ok(n<1000);room=applyAiDecision(room,room.revision,chooseAiDecision(room.game!,aiSeatToAct(room)!.ai!));}
  cached=aiMatchExport(room);
 }
 return structuredClone(cached);
}
test('completed archive contains initial, every atomic request result and terminal full state with final outcome',()=>{
 const root=mkdtempSync(join(tmpdir(),'gaia-states-'));
 try{
  const game=completed(),before=structuredClone(game),manifest=saveCompletedStates(game,root),{header,states}=readCompletedStates(root,manifest);
  assert.deepEqual(game,before);assert.equal(states.length,game.replay.decisions.length+1);assert.equal(manifest.requestCount,game.record.decisions.flatMap(d=>d.requests).length);
  assert.deepEqual(states[0].state,game.record.initialState);let state=game.record.initialState,index=0;
  for(const [decisionIndex,d] of game.record.decisions.entries())for(const [requestIndex,request] of d.requests.entries()){
   state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);
   const stored=states[++index];assert.deepEqual(stored.state,state);assert.deepEqual(stored.transition,{decisionIndex,requestIndex,playerId:d.playerId,controller:d.controller,request});
  }
  assert.ok(game.record.decisions.some(d=>d.requests.length>1),'also covers bundled mandatory inputs');
  assert.deepEqual(states.at(-1).state,game.finalState);assert.equal(states.at(-1).state.round.phase,'ended');assert.deepEqual(header.outcome,game.record.outcome);
  assert.ok(!JSON.stringify(header).includes('PRIVATE_'));assert.equal(header.decisions.length,game.record.decisions.length);
  assert.deepEqual(saveCompletedStates(game,root),manifest);assert.equal(readdirSync(root).length,2);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('unfinished or altered records do not produce a completed state archive',()=>{
 const root=mkdtempSync(join(tmpdir(),'gaia-states-invalid-'));
 try{
  const unfinished=completed();unfinished.record.status='playing';assert.throws(()=>saveCompletedStates(unfinished,root),/완료/);
  const altered=completed();altered.replay.decisions[1].after='wrong';assert.throws(()=>saveCompletedStates(altered,root),/결과 상태/);
  const terminal=completed();terminal.finalState.players[0].resources.vp++;assert.throws(()=>saveCompletedStates(terminal,root),/종료 상태/);
  assert.deepEqual(readdirSync(root),[]);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('evaluation state archives retain their provenance and detect damage instead of silently replacing it',()=>{
 const root=mkdtempSync(join(tmpdir(),'gaia-states-eval-'));
 try{
  const game=completed();game.record.purpose='evaluation';const m=saveCompletedStates(game,root);assert.equal(m.purpose,'evaluation');assert.equal(readCompletedStates(root,m).header.purpose,'evaluation');
  const file=join(root,m.file),data=readFileSync(file);data[0]^=1;writeFileSync(file,data);
  assert.throws(()=>readCompletedStates(root,m));assert.throws(()=>saveCompletedStates(game,root));
 }finally{rmSync(root,{recursive:true,force:true});}
});
