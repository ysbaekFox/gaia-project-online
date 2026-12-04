import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {createInitialGame,applyInitialPlacement,currentStep,legalInitialCells} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,seededRandom} from '../src/map/state.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {continueSetup,setupCoverage} from '../src/ai/setup-horizon.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {SETUP_SEARCH_STRATEGY,OPENING_ORDER_STRATEGY} from '../src/ai/planning-strategy.ts';
import {AiDecisionError} from '../src/ai/types.ts';
import {validatedEvidencePolicy,defaultExploration} from '../src/ai/exploration.ts';
const actual=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-opening/bal-taks-setup.json',import.meta.url),'utf8')).state as GameState;
const replay=(s:GameState,actions:ReturnType<typeof continueSetup>['actions'])=>{for(const a of actions){assert.equal(a.type==='place-initial-structure'?a.ownerId:a.playerId,actingPlayer(s));s=a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,a);s.history=[];}return s;};
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: complete real setup, income, multi-action opening and replay`,()=>{
 const s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'setup-depth'}),createPlayers((['terrans','geodens','taklons','xenos'] as const).slice(0,count)),'p1'),original=structuredClone(s),start=Date.now();
 const r=continueSetup(s,'p1',1,()=>{if(Date.now()-start>20000)throw new AiDecisionError('timeout','test');},seededRandom('setup-depth'));
 assert.ok(r.sample.setupComplete&&r.sample.incomeComplete,JSON.stringify(r.sample));assert.ok(r.sample.completedOwnActions>=1,JSON.stringify(r.sample));assert.ok(['target','passed-target'].includes(r.sample.stop),JSON.stringify(r.sample));assert.ok(r.actions.some(a=>a.type==='SELECT_BOOSTER'));assert.ok(r.actions.some(a=>a.type==='FINISH_INCOME'));
 if(r.sample.reached)assert.equal(r.sample.completedOwnActions,3);
 assert.deepEqual(replay(s,r.actions),r.state);assert.deepEqual(s,original);
});
test('actual Rebellion-adjacent opening reaches exploration, lab and technology, with real opponent turns',()=>{
 let s=actual();s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:'p1',stepIndex:0,structureType:'mine',position:{q:6,r:-3}});const original=structuredClone(s);
 const r=continueSetup(s,'p1',1,()=>{},()=>0);
 assert.equal(r.sample.reached,true);assert.equal(r.sample.completedOwnActions,3);assert.ok(r.sample.requests>25);assert.ok(r.actions.some(a=>a.type==='EXPLORE'&&a.playerId==='p1'&&a.ship==='rebellion'));assert.ok(r.actions.some(a=>a.type==='CHOOSE_TECH'&&a.playerId==='p1'));assert.ok(r.actions.some(a=>a.type==='RESOLVE_POWER'));
 assert.equal(r.state.main.pending.length,0);assert.equal(r.state.action.pendingPower.length,0);assert.equal(r.state.main.postAction,false);assert.deepEqual(replay(s,r.actions),r.state);assert.deepEqual(s,original);
});
test('request and time limits report actual partial setup without inventing placements or income',()=>{
 const s=actual(),original=structuredClone(s),limited=continueSetup(s,'p1',1,()=>{},()=>0,2);
 assert.equal(limited.sample.stop,'request-limit');assert.equal(limited.sample.requests,2);assert.equal(limited.sample.placements,2);assert.equal(limited.sample.setupComplete,false);assert.equal(limited.sample.incomeComplete,false);assert.equal(limited.sample.reached,false);assert.deepEqual(replay(s,limited.actions),limited.state);
 const timed=continueSetup(s,'p1',1,()=>{throw new AiDecisionError('timeout','test');});assert.equal(timed.sample.stop,'time');assert.equal(timed.sample.requests,0);assert.deepEqual(timed.state,original);assert.deepEqual(s,original);
});
test('setup exceptions retain Xenos third mine and Ivits institute with actual phase order',()=>{
 const s=createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:2,seed:'setup-exceptions'}),createPlayers(['ivits','xenos']),'p1');
 const r=continueSetup(s,'p1',1,()=>{},()=>0,30);
 const placements=r.actions.filter(a=>a.type==='place-initial-structure');assert.equal(placements.filter(a=>a.ownerId==='p1'&&a.structureType==='planetaryInstitute').length,1);assert.equal(placements.filter(a=>a.ownerId==='p2').length,3);assert.equal(r.sample.setupComplete,true);assert.deepEqual(replay(s,r.actions),r.state);
});
test('coverage includes unvisited candidates and distinguishes three opening actions from one',()=>{
 const s=actual(),r=continueSetup(s,'p1',1,()=>{},()=>0,384,1);assert.equal(r.sample.completedOwnActions,1);
 const c=setupCoverage([{setupHorizon:[r.sample]},{}]);assert.equal(c.candidateCount,2);assert.equal(c.incomeCandidates,1);assert.equal(c.openingCandidates,0);assert.equal(c.openingRate,0);assert.equal(c.nextRoundCandidates,0);
});
test('V19 retains its old one-visit initial-placement contract',async()=>{
 const s=actual(),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'legacy-setup',maxCandidates:80,timeoutMs:10000,search:{...defaultSearch(),strategyVersion:OPENING_ORDER_STRATEGY,iterations:24,depth:12,branching:12,rollout:0}});
 assert.equal(r.analysis.search!.depth,1);assert.equal(r.analysis.search!.roots[0].setupCoverage,undefined);assert.ok(r.analysis.search!.roots[0].visits.every(v=>v.visits===1));
});
test('V20 branches beyond one placement, evaluates actual openings, preserves input and evidence targets',async()=>{
 const s=actual(),original=structuredClone(s),evaluated:GameState[]=[];
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'deep-setup',maxCandidates:80,timeoutMs:25000,search:{...defaultSearch(),strategyVersion:SETUP_SEARCH_STRATEGY,iterations:8,depth:12,branching:2,rollout:0,exploration:defaultExploration(),valueModelVersion:'f'.repeat(64)}},undefined,async state=>{evaluated.push(state);return {values:state.players.map(()=>100),device:'mock'};});
 const search=r.analysis.search!,root=search.roots[0];assert.ok(search.iterations>2);assert.ok(search.depth>1);assert.ok(root.visits.some(v=>v.visits>1));assert.ok(root.setupCoverage!.openingCandidates>0,JSON.stringify(root.setupCoverage));assert.ok(root.setupCoverage!.maxRequests>20);assert.ok(evaluated.some(s=>s.placement.status==='complete'&&s.round.phase==='action'));validatedEvidencePolicy(root.visits);
 assert.equal(r.command.kind,'placement');if(r.command.kind==='placement')assert.ok(applyInitialPlacement(s,r.command.action));assert.deepEqual(s,original);
});
test('deep setup continuation reaches round two through real passes, income and a completed action',()=>{
 let s=actual();s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:'p1',stepIndex:0,structureType:'mine',position:{q:6,r:-3}});const start=Date.now();
 const r=continueSetup(s,'p1',2,()=>{if(Date.now()-start>30000)throw new AiDecisionError('timeout','test');},seededRandom('second-round-setup'),384,1);
 assert.equal(r.sample.reached,true,JSON.stringify(r.sample));assert.equal(r.sample.reachedRound,2);assert.ok(r.sample.incomeRounds.includes(1)&&r.sample.incomeRounds.includes(2));assert.equal(r.sample.ownActionsByRound[2],1);assert.ok(r.sample.incomeComplete);
 assert.equal(new Set(r.actions.filter(a=>a.type==='PASS').map(a=>'playerId' in a?a.playerId:'')).size,4);assert.deepEqual(replay(s,r.actions),r.state);
});
