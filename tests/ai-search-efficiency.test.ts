import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {previewGameAction,executeGameAction} from '../src/game/actions.ts';
import {federationGeometryCacheStats} from '../src/game/federation.ts';
import {completeDeadlineCommand,improveFederationDeadline} from '../src/ai/deadline-decision.ts';
import type {RoomCommand} from '../src/multiplayer/room.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {MULTI_FEDERATION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {candidateHint} from '../src/ai/expert-strategy.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-federation/timeout-before-pass.json',import.meta.url),'utf8')) as {state:GameState;selected:GameAction;legalFederation:Extract<GameAction,{type:'FORM_FEDERATION'}>};
const actions=(c:RoomCommand)=>c.kind==='placement'?[]:c.kind==='action'?[c.action]:c.actions;
function replay(s:GameState,c:RoomCommand){let n=s;for(const a of actions(c)){assert.ok(previewGameAction(n,a).legal);n=executeGameAction(n,a);}return n;}
test('same federation geometry is reused across cloned states and token allocations; payment still validates',()=>{
 const {state:s,legalFederation:a}=fixture(),copy=structuredClone(s);assert.ok(previewGameAction(s,a).legal);
 const before=federationGeometryCacheStats(),tokens=[a.satellites.length,0,0,0];
 assert.ok(previewGameAction(structuredClone(s),{...a,tokens}).legal);
 const after=federationGeometryCacheStats();assert.equal(after.misses,before.misses);assert.ok(after.hits>before.hits);
 const poor=structuredClone(s);poor.players.find(p=>p.id===a.playerId)!.power.bowls=[0,0,0];assert.equal(previewGameAction(poor,a).legal,false);
 const wrong={...a,satellites:[...a.satellites,{q:999,r:999}]};assert.equal(previewGameAction(s,wrong).legal,false);assert.deepEqual(s,copy);
});
test('real timeout PASS is refined into a complete affordable federation and token reward',()=>{
 const {state:s}=fixture(),copy=structuredClone(s),base=completeDeadlineCommand(s);assert.equal(actions(base)[0].type,'PASS');
 const snapshots:RoomCommand[]=[];const better=improveFederationDeadline(s,base,Date.now()+5000,c=>snapshots.push(c));
 assert.ok(snapshots.length);assert.equal(actions(better)[0].type,'FORM_FEDERATION');assert.ok(actions(better).some(a=>a.type==='CHOOSE_FEDERATION'));
 for(const c of snapshots){const n=replay(s,c);assert.equal(n.main.pending.length,0);assert.equal(n.main.federations.length,s.main.federations.length+1);}
 assert.deepEqual(s,copy);
});
test('local expiry keeps the original complete command and cannot invent a federation with no tokens',()=>{
 const {state:s}=fixture(),base=completeDeadlineCommand(s);assert.deepEqual(improveFederationDeadline(s,base,0),base);
 s.players.find(p=>p.id===s.action.currentPlayerId)!.power.bowls=[0,0,0];const poor=completeDeadlineCommand(s),next=improveFederationDeadline(s,poor,Date.now()+5000);
 assert.notEqual(actions(next)[0].type,'FORM_FEDERATION');replay(s,next);
});
test('v24 publishes a satellite federation before expensive search and preserves it on timeout without fake visits',async t=>{
 const {state:s}=fixture(),copy=structuredClone(s);let now=0,checkpoints=0;t.mock.method(Date,'now',()=>now);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'fed-timeout',timeoutMs:1000,maxCandidates:24,search:{...defaultSearch(),strategyVersion:MULTI_FEDERATION_STRATEGY,iterations:1,depth:1,branching:4,rollout:0}},undefined,undefined,d=>{
  checkpoints++;if(actions(d.command)[0]?.type==='FORM_FEDERATION')now=2000;
 });
 assert.ok(checkpoints>=2);assert.equal(actions(result.command)[0].type,'FORM_FEDERATION');assert.equal(result.analysis.search?.deadline?.reason,'search-timeout');assert.equal(result.analysis.search?.roots.length,0);
 assert.equal(replay(s,result.command).main.pending.length,0);assert.deepEqual(s,copy);
});
test('bounded delayed policy filtering keeps only accepted, legal actions and reports its bound',()=>{
 const {state:s}=fixture();let calls=0;
 const result=generateCandidates(s,s.action.currentPlayerId,{maxCandidates:4,deferPolicyCheck:true,rank:a=>candidateHint(s,s.action.currentPlayerId,a),accept:a=>{calls++;return a.type==='FORM_FEDERATION';}});
 assert.ok(calls<=32);assert.ok(result.candidates.length);for(const c of result.candidates){assert.equal(c.action.type,'FORM_FEDERATION');assert.ok(previewGameAction(s,c.action).legal);}
});
test('v24 publishes evaluated main actions before starting the policy network',async t=>{
 const {createInitialGame,applyInitialPlacement,currentStep,legalInitialCells}=await import('../src/game/setup.ts');const {createPlayers}=await import('../src/game/factions.ts');const {generateMap}=await import('../src/map/state.ts');const {finishRoundOne}=await import('./round-helpers.ts');
 let s=createInitialGame(generateMap({rulesMode:'base',playerCount:2,seed:'checkpoint-stage'}),createPlayers(['terrans','xenos']),'p1');while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}s=finishRoundOne(s);
 let now=0,sawEvaluated=false;t.mock.method(Date,'now',()=>now);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'partial-evaluation',timeoutMs:1000,maxCandidates:4,search:{...defaultSearch(),strategyVersion:MULTI_FEDERATION_STRATEGY,iterations:1,depth:1,branching:2,rollout:0}},undefined,undefined,d=>{if(d.analysis.evaluatedCount>0){sawEvaluated=true;now=2000;}});
 assert.ok(sawEvaluated);assert.notEqual(actions(result.command)[0]?.type,'PASS');assert.equal(result.analysis.search?.roots.length,0);replay(s,result.command);
});
test('changing blocked board geometry cannot reuse a previous minimum-satellite result',async()=>{
 const {getCells}=await import('../src/map/state.ts');const {key}=await import('../src/map/hex.ts');const {distance}=await import('../src/map/layouts.ts');
 const {state:s,legalFederation:a}=fixture();assert.ok(previewGameAction(s,a).legal);const before=federationGeometryCacheStats();
 const other=structuredClone(s),at=getCells(s.map).find(c=>!c.planet&&!c.kind?.includes('Interspace')&&!s.planetOverrides.some(x=>key(x.position)===key(c))&&a.satellites.every(x=>distance(x,c)>4)&&s.structures.every(x=>distance(x.position,c)>1))!;assert.ok(at);
 other.planetOverrides.push({position:{q:at.q,r:at.r},planet:'gaia'});assert.ok(previewGameAction(other,a).legal);assert.ok(federationGeometryCacheStats().misses>before.misses);
});
