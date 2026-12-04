import test from 'node:test';
import assert from 'node:assert/strict';
import {terminalWins,compareWinFirst,selectWinFirst} from '../src/ai/win-objective.ts';
import {winPromotionGate} from '../server/ai-arena.ts';
import {collectionSeeds,defaultLearning,validateLearning} from '../server/learning-loop.ts';
import {winSplit} from '../server/win-dataset.ts';
import {setupGroup} from '../server/ai-store.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {aiSeatToAct,applyAiDecision} from '../src/multiplayer/ai-room.ts';

test('winning outranks arbitrary VP; joint winners all win and neutral players are absent',()=>{
 assert.deepEqual(terminalWins([150,200,200,160]),[0,1,1,0]);assert.deepEqual(terminalWins([60,60]),[1,1]);
 assert.ok(compareWinFirst({win:.500001,vp:0},{win:.5,vp:1000000})>0);assert.ok(compareWinFirst({win:.5,vp:101},{win:.5,vp:100})>0);
 assert.throws(()=>terminalWins([NaN,1]));
 const a={visits:10,sum:[5.00001],vpSum:[0],prior:.5},b={visits:10,sum:[5],vpSum:[1000000],prior:.5};assert.equal(selectWinFirst([a,b],0,20),a);
});
test('promotion tests joint wins, no score/rank substitute and no small-sample promotion',()=>{
 assert.equal(winPromotionGate([1,1],0,100).accepted,false);
 assert.equal(winPromotionGate(Array(100).fill(0),0,100).accepted,false);
 assert.equal(winPromotionGate(Array(100).fill(.4),0,100).accepted,true);
 assert.equal(winPromotionGate(Array(100).fill(.4),1,100).accepted,false);
 assert.equal(winPromotionGate(Array(100).fill(.4),0,0).accepted,false);
});
test('every collection has deterministic independent train and validation setups',()=>{
 for(const mode of ['base','lost-fleet'] as const)for(const players of [2,3,4] as const){const c={...defaultLearning,mode,players,games:2};const a=collectionSeeds(c,1),b=collectionSeeds(c,2);assert.equal(new Set([...a,...b]).size,4);assert.deepEqual(a,collectionSeeds(c,1));assert.deepEqual(a.map(s=>winSplit(setupGroup(s,mode,players))),['train','evaluation']);}
 assert.throws(()=>validateLearning({...defaultLearning,games:1}));assert.throws(()=>validateLearning({...defaultLearning,cycles:Infinity}));
});
test('win search uses probability heads and engine execution, rejecting missing probabilities',async()=>{
 const profile={policyVersion:'mcts-retrieval-v1',maxCandidates:12,timeoutMs:15000,search:{...defaultSearch(),iterations:2,depth:2,rollout:0,branching:4,valueVersion:'win-first-v1',valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}};
 const room=pinAiProfile(startRoom(pinAiProfile(createRoom('win-test','host','host','base',2,false,'self-play'),profile),'host',0,'win-test'));
 const settings=aiSeatToAct(room)!.ai!;
 const evaluate=async(s:any,actions?:any[])=>({values:s.players.map(()=>99),wins:s.players.map(()=>.5),device:'test',...(actions?{policy:actions.map(()=>0)}:{})});
 const d=await chooseSearchDecision(room.game!,settings,undefined,evaluate);const r=d.analysis.search!.roots[0];assert.ok(r.stateFingerprint);assert.ok(r.visits.some(v=>v.visits===0));assert.ok(r.visits.filter(v=>v.visits).every(v=>v.mean.every(x=>x===.5)&&v.meanVP!.every(x=>x===99)));applyAiDecision(room,room.revision,d);
 await assert.rejects(chooseSearchDecision(room.game!,settings,undefined,async(s,actions)=>({values:s.players.map(()=>1),device:'test',...(actions?{policy:actions.map(()=>0)}:{})})),/승리 예측/);
});
