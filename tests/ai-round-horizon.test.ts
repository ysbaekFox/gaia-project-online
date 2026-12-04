import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {finishRoundOne} from './round-helpers.ts';
import {continueToRound,shouldWiden} from '../src/ai/round-horizon.ts';
import {AiDecisionError} from '../src/ai/types.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {ROUND_HORIZON_STRATEGY} from '../src/ai/planning-strategy.ts';
import {seededRandom} from '../src/map/state.ts';
export function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'round-horizon'}),createPlayers((['terrans','geodens','taklons','xenos'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 return finishRoundOne(s);
}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: real round transition reaches a completed next-round main action and replays exactly`,()=>{
 const s=fixture(mode,count);for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;}
 const original=structuredClone(s),start=Date.now();
 const r=continueToRound(s,'p1',2,()=>{if(Date.now()-start>15000)throw new AiDecisionError('timeout','test');},seededRandom('horizon'));
 assert.equal(r.sample.stop,'target',JSON.stringify(r.sample));assert.equal(r.sample.reachedRound,2);assert.equal(r.sample.completedOwnActions,1);assert.ok(r.sample.incomeRounds.includes(2));
 const firstNewRound=r.actions.findIndex(a=>a.type==='RESOLVE_INCOME'||a.type==='FINISH_INCOME');assert.ok(firstNewRound>=count);
 let replay=s;for(const a of r.actions){assert.equal(a.playerId,actingPlayer(replay));replay=executeGameAction(replay,a);replay.history=[];}
 assert.deepEqual(replay,r.state);assert.deepEqual(s,original);
});
test('a request limit cannot silently pass, skip remaining players, or claim a round reached',()=>{
 const s=fixture(),r=continueToRound(s,'p1',2,()=>{},()=>0,1);assert.equal(r.sample.stop,'request-limit');assert.equal(r.sample.reached,false);assert.equal(r.state.round.number,1);assert.equal(r.actions.length,1);
});
test('deadline retains actual partial progress and records failure to reach the horizon',()=>{
 const s=fixture(),r=continueToRound(s,'p1',2,()=>{throw new AiDecisionError('timeout','test');});assert.equal(r.sample.stop,'time');assert.equal(r.sample.reached,false);assert.deepEqual(r.state,s);assert.equal(r.actions.length,0);
});
test('progressive widening explores a small interior menu before widening; roots retain coverage',()=>{
 assert.equal(shouldWiden(2,2,false),false);assert.equal(shouldWiden(2,8,false),true);assert.equal(shouldWiden(20,0,true),true);
});
test('terminal round is an actual terminal outcome, not a fabricated round seven',()=>{
 const s=fixture();s.round.number=6;for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;}
 const r=continueToRound(s,'p1',7,()=>{});assert.equal(r.sample.stop,'terminal');assert.equal(r.state.round.phase,'ended');assert.equal(r.sample.reachedRound,6);assert.equal(r.sample.reached,false);
});
test('V15 search exposes candidate-level actual horizon evidence without changing the input',async()=>{
 const s=fixture();for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;}const original=structuredClone(s);
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'horizon',maxCandidates:16,timeoutMs:12000,search:{...defaultSearch(),strategyVersion:ROUND_HORIZON_STRATEGY,iterations:2,depth:4,rollout:0,branching:2}});
 const samples=r.analysis.search!.roots[0].visits.flatMap(v=>v.horizon??[]);assert.ok(samples.length);assert.ok(samples.some(h=>h.reached),JSON.stringify(samples));assert.deepEqual(s,original);
});
test('a passed target round is not credited as a future main action',()=>{
 const s=fixture();s.main.passed.push('p1');const r=continueToRound(s,'p1',1,()=>{});assert.equal(r.sample.stop,'passed-target');assert.equal(r.sample.reached,false);assert.equal(r.actions.length,0);
});
test('R+2 rollouts pass through two real income/Gaia boundaries and retain both action counts',()=>{
 const s=fixture();for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;}
 const r=continueToRound(s,'p1',3,()=>{},seededRandom('two-rounds'));
 assert.equal(r.sample.stop,'target',JSON.stringify(r.sample));assert.ok(r.sample.incomeRounds.includes(2));assert.ok(r.sample.incomeRounds.includes(3));assert.ok(r.sample.gaiaRounds.includes(2));assert.ok(r.sample.gaiaRounds.includes(3));assert.ok(r.sample.ownActionsByRound[2]>0);assert.equal(r.sample.ownActionsByRound[3],1);
});
for(const faction of ['terrans','itars','bal-taks','taklons'] as const)test(`${faction}: Gaia follow-ups use the engine and finish before a main action is credited`,()=>{
 const s=fixture();s.players[0].factionId=faction;s.players[0].gaiaPower=4;s.structures.find(x=>x.ownerId==='p1')!.type='planetaryInstitute';s.round.phase='gaia';s.round.gaiaComplete=false;s.main.pending=[{playerId:'p1',kind:'gaia-return'}];if(faction==='bal-taks')s.main.gaiaFormers.p1=1;if(faction==='taklons')s.players[0].power.brainstone='gaia';
 const r=continueToRound(s,'p1',1,()=>{},()=>0);
 assert.equal(r.sample.stop,'target',JSON.stringify(r.sample));assert.ok(r.actions.some(a=>a.type==='GAIA_RETURN'));assert.equal(r.state.players[0].gaiaPower,0);assert.equal(r.state.round.gaiaComplete,true);assert.equal(r.state.main.pending.length,0);assert.equal(r.state.action.pendingPower.length,0);
 let replay=s;for(const a of r.actions){replay=executeGameAction(replay,a);replay.history=[];}assert.deepEqual(replay,r.state);
});
test('mandatory technology/research choices and passive responses finish before stopping',()=>{
 const s=fixture();s.main.pending=[{playerId:'p1',kind:'technology'}];s.main.holdTurn=true;s.main.postAction=false;s.action.pendingPower=[{playerId:'p2',power:1}];
 const r=continueToRound(s,'p1',1,()=>{},()=>0);
 assert.equal(r.actions[0].type,'CHOOSE_TECH');assert.ok(r.actions.some(a=>a.type==='RESOLVE_POWER'));assert.equal(r.sample.stop,'target');assert.equal(r.state.main.pending.length,0);assert.equal(r.state.action.pendingPower.length,0);assert.ok(r.state.main.technologies.p1.length>0);
});
test('one legal response finishes promptly even with a 120-second, 4096-iteration allowance',async()=>{
 const s=fixture();s.action.pendingPower=[{playerId:'p2',power:1}];s.players[1].power.bowls=[0,0,0];
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'forced-response',maxCandidates:16,timeoutMs:120000,search:{...defaultSearch(),strategyVersion:ROUND_HORIZON_STRATEGY,iterations:4096,depth:12,rollout:0}});
 assert.equal(r.analysis.search!.iterations,1);assert.equal(r.analysis.search!.roots[0].horizonCoverage,undefined);
});
test('coverage denominator includes unvisited root candidates and excludes nonexistent future rounds',async()=>{
 const {horizonCoverage}=await import('../src/ai/round-horizon.ts');const {horizonCounter}=await import('../server/ai-horizon-progress.ts');
 const s=fixture();for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;p.power.bowls=[0,0,0];}
 const sample=continueToRound(s,'p1',2,()=>{},()=>0).sample;assert.ok(sample.reached);
 const c=horizonCoverage(1,1,[{horizon:[sample]},{}]);assert.equal(c.nextRoundRate,.5);assert.equal(c.candidateCount,2);
 const counter=horizonCounter();counter.add(c);counter.add(horizonCoverage(6,6,[{}]));const total=counter.snapshot();assert.equal(total.nextRate,.5);assert.equal(total.nextCandidates,2);assert.equal(total.decisions,2);assert.equal(total.samples,1);
});
test('V15 evaluates the reached round with the pinned model and keeps training priors valid',async()=>{
 const {validatedEvidencePolicy}=await import('../src/ai/exploration.ts');
 const s=fixture();for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;}
 const evaluatedRounds:number[]=[];
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'model-horizon',maxCandidates:12,timeoutMs:8000,search:{...defaultSearch(),strategyVersion:ROUND_HORIZON_STRATEGY,iterations:2,depth:4,rollout:0,branching:2,valueVersion:'win-score-economy-v1',valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}},undefined,async(state,actions)=>{
  if(!actions)evaluatedRounds.push(state.round.number);
  return {values:state.players.map(()=>100),wins:state.players.map(()=>.5),returns:state.players.map(()=>0),device:'mock',...(actions?{policy:actions.map(()=>0)}:{})};
 });
 assert.ok(evaluatedRounds.includes(2));assert.equal(r.analysis.search!.strategyVersion,ROUND_HORIZON_STRATEGY);assert.ok(r.analysis.search!.roots[0].stateFingerprint);validatedEvidencePolicy(r.analysis.search!.roots[0].visits);
});
