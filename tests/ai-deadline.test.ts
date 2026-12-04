import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {completeDeadlineCommand} from '../src/ai/deadline-decision.ts';
import {ACTION_ENCODER_VERSION} from '../src/ai/action-encoding.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {createRoom,startRoom,actingPlayer} from '../src/multiplayer/room.ts';
import {applyAiDecision,aiMatchExport,aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {createAiWorkerPool} from '../server/ai-worker-pool.ts';
import {runAiWorker} from '../server/ai-scheduler.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {applyInitialPlacement,currentStep,legalInitialCells} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import type {RoomCommand} from '../src/multiplayer/room.ts';
import type {AiSettings} from '../src/ai/types.ts';
import {finishRoundOne} from './round-helpers.ts';

const settings=(timeoutMs=1000):AiSettings=>({policyVersion:'mcts-retrieval-v1',seed:'deadline',timeoutMs,maxCandidates:12,search:{...defaultSearch(),iterations:2,depth:1,rollout:0,branching:3,strategyVersion:'expert-strategy-v23'}});
function room(mode:'base'|'lost-fleet'='base',count:2|3|4=2){
 const r=pinAiProfile(createRoom('deadline','host','host',mode,count,false,'self-play'),settings());return pinAiProfile(startRoom(r,'host',0,`deadline-${mode}-${count}`),settings());
}
function actionState(){let s=room().game!;while(currentStep(s)){const p=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:p.ownerId,structureType:p.structureType,stepIndex:s.placement.index,position:legalInitialCells(s)[0]});}return finishRoundOne(s);}
function execute(s:GameState,c:RoomCommand){if(c.kind==='placement')return applyInitialPlacement(s,c.action);for(const a of c.kind==='action'?[c.action]:c.actions)s=executeGameAction(s,a);return s;}

for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: expired budget commits legal setup without fabricated visits`,async t=>{
 const r=room(mode,count),before=structuredClone(r);let now=0;
 t.mock.method(Date,'now',()=>now);
 const decision=await chooseSearchDecision(r.game!,settings(),undefined,undefined,()=>{now=2000;});
 assert.equal(decision.analysis.search?.deadline?.reason,'search-timeout');
 assert.equal(decision.analysis.search?.iterations,0);assert.deepEqual(decision.analysis.search?.roots,[]);
 const next=applyAiDecision(r,r.revision,decision);assert.equal(next.game!.structures.length,1);aiMatchExport(next);assert.deepEqual(r,before);
});
test('prepared lab upgrade includes technology/research and is replayable without changing input',()=>{
 const {state,request}=JSON.parse(readFileSync(new URL('./fixtures/ai-federation/decision-159.json',import.meta.url),'utf8'));
 const before=structuredClone(state),command=completeDeadlineCommand(state,[request]);
 assert.equal(command.kind,'draft');assert.ok(command.kind==='draft'&&command.actions.some(a=>a.type==='CHOOSE_TECH'));
 const next=execute(state,command);assert.equal(next.main.pending.length,0);assert.deepEqual(state,before);
 assert.deepEqual(execute(JSON.parse(JSON.stringify(state)),JSON.parse(JSON.stringify(command))),next);
});
test('prepared income finishes only current owner and passive charge never acts for another player',()=>{
 let s=room().game!;while(currentStep(s)){const p=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:p.ownerId,structureType:p.structureType,stepIndex:s.placement.index,position:legalInitialCells(s)[0]});}
 while(s.round.phase!=='income')s=executeGameAction(s,getLegalGameActions(s)[0]);
 const owner=actingPlayer(s),c=completeDeadlineCommand(s),next=execute(s,c);
 if(c.kind==='income')assert.ok(!next.round.pendingIncome.some(x=>x.playerId===owner));
 const response=actionState();response.action.pendingPower=[{playerId:'p2',power:2}];
 const charge=completeDeadlineCommand(response);assert.equal(charge.kind,'action');
 assert.ok(charge.kind==='action'&&charge.action.type==='RESOLVE_POWER'&&charge.action.accept);
 assert.equal(execute(response,charge).action.pendingPower.length,0);
});
test('main-action expiry returns a full atomic draft instead of a forced pass',async t=>{
 const s=actionState(),before=structuredClone(s);let now=0;t.mock.method(Date,'now',()=>now);
 const d=await chooseSearchDecision(s,settings(),undefined,undefined,()=>{now=2000;});
 const n=execute(s,d.command);assert.equal(n.main.pending.length,0);assert.deepEqual(s,before);
 assert.equal(d.analysis.search?.deadline?.reason,'search-timeout');
 assert.ok(d.command.kind==='draft'&&d.command.actions[0].type!=='PASS');
});
test('model/engine errors after preparation still propagate, never become timeout decisions',async()=>{
 const s=actionState(),cfg=settings(15000);cfg.search={...cfg.search!,valueModelVersion:'a'.repeat(64),policyEncoderVersion:ACTION_ENCODER_VERSION,policyMode:'log-prior-residual-v1'};
 await assert.rejects(chooseSearchDecision(s,cfg,undefined,async()=>{throw new Error('model broken');}),/model broken/);
});
test('timeout in follow-up search preserves the selected main action and its genuine search evidence',async t=>{
 const s=actionState(),owner=actingPlayer(s);s.main.pending=[{playerId:owner,kind:'technology'}];
 const tech=getLegalGameActions(s).find(a=>a.type==='CHOOSE_TECH'&&executeGameAction(s,a).main.pending.length>0);assert.ok(tech);
 const cfg=settings(15000);cfg.search={...cfg.search!,strategyVersion:undefined,iterations:1,depth:1,branching:1,valueModelVersion:'b'.repeat(64),policyEncoderVersion:ACTION_ENCODER_VERSION,policyMode:'log-prior-residual-v1'};
 let now=0;t.mock.method(Date,'now',()=>now);
 const d=await chooseSearchDecision(s,cfg,undefined,async(state,actions)=>({device:'test',values:state.players.map(()=>0),...(actions?{policy:actions.map(a=>a.type==='CHOOSE_TECH'&&a.id===tech.id?100:-100)}:{})}),checkpoint=>{if(checkpoint.analysis.search!.roots.length)now=20000;});
 assert.equal(d.analysis.search?.deadline?.reason,'search-timeout');assert.equal(d.analysis.search?.roots.length,1);
 assert.ok(d.analysis.search!.roots[0].visits.some(v=>v.visits>0));
 assert.ok(d.command.kind==='draft'&&d.command.actions[0].type==='CHOOSE_TECH'&&d.command.actions[0].id===tech.id);
 assert.equal(execute(s,d.command).main.pending.length,0);
});
test('four-player expansion completes six rounds with a deliberately tiny search budget',async()=>{
 let r=room('lost-fleet',4);r.seats!.forEach(s=>{s.ai!.timeoutMs=1;});let fallbacks=0;
 for(let i=0;r.game!.round.phase!=='ended';i++){
  assert.ok(i<1500,'deadline handling must not create endless turns');
  const d=await chooseSearchDecision(r.game!,aiSeatToAct(r)!.ai!);
  if(d.analysis.search?.deadline?.reason)fallbacks++;
  r=applyAiDecision(r,r.revision,d);
 }
 assert.ok(fallbacks>0);assert.equal(r.game!.round.number,6);assert.equal(r.record!.status,'completed');aiMatchExport(r);
});
test('single worker recognizes checkpoints without mistaking them for the final result',async()=>{
 const r=room();r.seats!.forEach(s=>{s.ai!.timeoutMs=1;});
 const task=runAiWorker(r);try{const d=await task.promise;assert.equal(d.analysis.search?.deadline?.reason,'search-timeout');applyAiDecision(r,r.revision,d);}finally{task.cancel();}
});
test('hard worker deadline uses complete checkpoint; replacement worker remains usable',async()=>{
 const pool=createAiWorkerPool(1,new URL('./fixtures/deadline-worker.ts',import.meta.url));
 try{
  const r=room();r.seats!.forEach(s=>{s.ai!.timeoutMs=1;s.ai!.seed='stall';});
  const d=await pool.run(r).promise;assert.equal(d.analysis.search?.deadline?.reason,'worker-timeout');applyAiDecision(r,r.revision,d);
  r.seats!.forEach(s=>{s.ai!.seed='normal';});const n=await pool.run(r).promise;applyAiDecision(r,r.revision,n);assert.equal(pool.stats.created,2);
  r.seats!.forEach(s=>{s.ai!.seed='error';});await assert.rejects(pool.run(r).promise,/deliberate engine error/);
 }finally{pool.close();}
});
