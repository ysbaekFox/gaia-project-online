import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {applyInitialPlacement,legalInitialCells,type GameState} from '../src/game/setup.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {initialPlacementEvaluation} from '../src/ai/placement.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-placement-neighbors/xenos-first-mine.json',import.meta.url),'utf8')) as {state:GameState;selected:Parameters<typeof applyInitialPlacement>[1]};
test('actual isolated placement loses to its nearby alternative when both receive the same geography evaluation',()=>{
 const {state:s,selected}=fixture(),rows=legalInitialCells(s,selected.ownerId).map(position=>{const a={...selected,position:{q:position.q,r:position.r}};return {a,geography:initialPlacementEvaluation(s,a.ownerId,a.position),advice:scoringConversionAdvice(s,a.ownerId,a,applyInitialPlacement(s,a))};});
 const near=rows.find(r=>r.geography.nearbyOpponents.length)!,old=rows.find(r=>r.a.position.q===selected.position.q&&r.a.position.r===selected.position.r)!;
 // A credible later neighbor now reduces the old isolated candidate's deficit;
 // the established neighbor still wins this comparison.
 assert.ok(near);assert.equal(near.geography.tradingCredits,3);assert.equal(old.geography.tradingCredits,6);assert.ok(near.advice.score>old.advice.score+3);
 assert.ok(rows.every(r=>Number.isFinite(r.advice.score)));assert.ok(rows.some(r=>!r.geography.nearbyOpponents.length));
});
test('v26 root assigns placement geography to every legal cell, not only the first two',async()=>{
 const {state:s,selected}=fixture(),original=structuredClone(s);
 const d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'neighbor-regression',maxCandidates:80,timeoutMs:25000,search:{...defaultSearch(),strategyVersion:'expert-strategy-v26',iterations:1,depth:1,branching:12,rollout:0,valueVersion:'win-score-economy-v1',valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}},undefined,async(state,actions)=>({values:state.players.map(()=>100),wins:state.players.map(()=>.5),returns:state.players.map(()=>0),device:'test',...(actions?{policy:actions.map(()=>0)}:{})}));
 const root=d.analysis.search!.roots[0];assert.ok(root);assert.equal(root.visits.length,legalInitialCells(s,selected.ownerId).length);
 for(const row of root.visits){assert.equal(row.action.type,'place-initial-structure');const expected=scoringConversionAdvice(s,selected.ownerId,row.action,applyInitialPlacement(s,row.action as Parameters<typeof applyInitialPlacement>[1]));
  assert.ok('placement' in row.guidance!.reasons,JSON.stringify(row));assert.ok(!('screenedState' in row.guidance!.reasons));assert.ok(Math.abs(row.guidance!.score-expected.score)<1e-9);
 }
 assert.equal(d.command.kind,'placement');if(d.command.kind==='placement')applyInitialPlacement(s,d.command.action);assert.deepEqual(s,original);
});
