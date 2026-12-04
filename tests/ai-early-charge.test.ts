import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {FACTIONS,createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {powerOptions} from '../src/game/power.ts';
import {allowEarlyChargeAction} from '../src/ai/early-charge-policy.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {EARLY_CHARGE_STRATEGY} from '../src/ai/planning-strategy.ts';
import {defaultExploration,validatedEvidencePolicy,EVIDENCE_POLICY_TARGET} from '../src/ai/exploration.ts';
import {evidencePolicyFields} from '../server/win-dataset.ts';
const saved=():GameState=>JSON.parse(readFileSync(new URL('./fixtures/ai-planning/round-one-charge-before.json',import.meta.url),'utf8'));
function verify(s:GameState){
 const original=structuredClone(s),id=s.action.pendingPower[0].playerId;
 const legal=getLegalGameActions(s,id),decline=legal.find(a=>a.type==='RESOLVE_POWER'&&!a.accept)!;
 assert.ok(decline);assert.equal(previewGameAction(s,decline).legal,true);
 const options=powerOptions(s);assert.ok(options.length);
 const candidates=generateCandidates(s,id,{maxCandidates:1000,accept:a=>allowEarlyChargeAction(s,id,a)}).candidates;
 assert.equal(candidates.length,options.length);
 for(const {action} of candidates){assert.equal(action.type,'RESOLVE_POWER');assert.ok(action.type==='RESOLVE_POWER'&&action.accept);const n=executeGameAction(s,action);assert.ok(n.action.pendingPower.length<s.action.pendingPower.length);}
 assert.deepEqual(s,original);
}
test('actual V11 trace declined free II-to-III charge despite higher acceptance guidance',()=>{
 const s=saved(),trace=JSON.parse(readFileSync(new URL('./fixtures/ai-planning/round-one-charge-choice.json',import.meta.url),'utf8'));
 assert.equal(trace.strategyVersion,'expert-strategy-v11');const root=trace.roots[0];assert.equal(root.selected.accept,false);
 const no=root.visits.find((v:any)=>!v.action.accept),yes=root.visits.find((v:any)=>v.action.accept);
 assert.ok(no.probability>.33&&no.probability<.35);assert.ok(yes.guidance.score>no.guidance.score);
 assert.equal(powerOptions(s)[0].vp,0);assert.deepEqual(powerOptions(s)[0].power.bowls,[0,5,1]);verify(s);
});
for(const faction of FACTIONS)test(`${faction.id}: first-round funded passive charge accepts, including after passing`,()=>{
 const s=saved(),p=s.players.find(p=>p.id==='p4')!;p.factionId=faction.id;p.power={bowls:[2,4,0],brainstone:faction.id==='taklons'?0:null};
 s.action.pendingPower=[{playerId:p.id,power:4}];p.resources.vp=1;s.main.passed.push(p.id);
 verify(s);assert.ok(powerOptions(s).every(o=>o.amount===2&&o.vp===1));
});
test('capacity, zero VP, Taklons token timing, no capacity and late-round decline remain engine-controlled',()=>{
 const s=saved(),p=s.players.find(p=>p.id==='p4')!;s.action.pendingPower=[{playerId:p.id,power:4}];p.resources.vp=0;verify(s);assert.equal(powerOptions(s)[0].amount,1);
 p.power.bowls=[0,0,6];assert.equal(powerOptions(s).length,0);
 const decline=getLegalGameActions(s,p.id)[0];assert.ok(allowEarlyChargeAction(s,p.id,decline));assert.equal(generateCandidates(s,p.id,{accept:a=>allowEarlyChargeAction(s,p.id,a)}).candidates.length,1);
 p.factionId='taklons';p.power.brainstone=2;const building=s.structures.find(x=>x.ownerId===p.id)!;building.type='planetaryInstitute';verify(s);assert.ok(powerOptions(s).every(x=>x.tokenTiming==='before'));
 p.resources.vp=10;p.power={bowls:[1,4,0],brainstone:0};verify(s);assert.ok(powerOptions(s).some(x=>x.tokenTiming==='after'));assert.ok(powerOptions(s).some(x=>x.tokenTiming==='before'));
 for(const round of [2,5,6]){s.round.number=round;assert.ok(allowEarlyChargeAction(s,p.id,decline));}
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: legal setup and paid charge follow the same first-round candidate policy`,()=>{
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'early-charge'}),createPlayers(['terrans','xenos','geodens','taklons'].slice(0,count) as Parameters<typeof createPlayers>[0]),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.action.pendingPower=[{playerId:'p2',power:3}];s.players[1].power.bowls=[1,4,0];verify(s);
});
for(const seed of ['charge-a','charge-b','charge-c'])test(`stochastic V12 actual incident accepts and records trainable targets: ${seed}`,async()=>{
 const s=saved(),original=structuredClone(s),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed,maxCandidates:16,timeoutMs:10000,search:{...defaultSearch(),strategyVersion:EARLY_CHARGE_STRATEGY,iterations:4,depth:1,rollout:0,branching:4,exploration:defaultExploration()}});
 assert.equal(r.command.kind,'action');if(r.command.kind!=='action')throw new Error('expected power response');assert.ok(r.command.action.type==='RESOLVE_POWER'&&r.command.action.accept);
 const next=executeGameAction(s,r.command.action);assert.deepEqual(next.players.find(p=>p.id==='p4')!.power.bowls,[0,5,1]);assert.equal(next.players.find(p=>p.id==='p4')!.resources.vp,10);
 const search=r.analysis.search!,root=search.roots[0];assert.ok(search.filteredEarlyChargeDeclines!>0);assert.ok(root.visits.every(v=>v.action.type==='RESOLVE_POWER'&&v.action.accept));validatedEvidencePolicy(root.visits);
 assert.equal(evidencePolicyFields(EARLY_CHARGE_STRATEGY,EVIDENCE_POLICY_TARGET,root.visits).policySource,EVIDENCE_POLICY_TARGET);assert.deepEqual(s,original);
});
test('V12 refuses incompatible old retrieval configuration before any fallback can bypass the policy',async()=>{
 await assert.rejects(()=>chooseSearchDecision(saved(),{policyVersion:'mcts-retrieval-v1',seed:'charge-fallback',maxCandidates:16,timeoutMs:10000,search:{...defaultSearch(),strategyVersion:EARLY_CHARGE_STRATEGY,datasetVersion:'b'.repeat(64),setupGroup:'charge-test'}},async()=>{throw new Error('offline');}),/과거 Qdrant/);
});
