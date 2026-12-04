import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {defaultExploration,evidencePolicyWeights,validatedEvidencePolicy,visitProbabilities,sampleIndex,EVIDENCE_POLICY_TARGET} from '../src/ai/exploration.ts';
import {allowPurposefulTokenPurchase} from '../src/ai/token-purchase-policy.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {EVIDENCE_SEARCH_STRATEGY} from '../src/ai/planning-strategy.ts';
import {seededRandom} from '../src/map/state.ts';
import {evidencePolicyFields} from '../server/win-dataset.ts';
const state=():GameState=>JSON.parse(readFileSync(new URL('./fixtures/ai-planning/geodens-ore-token-before.json',import.meta.url),'utf8'));
const free=(s:GameState,count=1):GameAction=>({type:'FREE_ACTION',id:'ore-token',count,playerId:'p1',turn:s.action.turn,revision:s.main.revision});
test('real V10 trace: nine forced visits incorrectly gave the -41.225 conversion 1/9 probability',()=>{
 const trace=JSON.parse(readFileSync(new URL('./fixtures/ai-planning/geodens-token-choice.json',import.meta.url),'utf8')),rows=trace.root.visits;
 assert.equal(trace.strategyVersion,'expert-strategy-v10');assert.equal(trace.iterations,9);
 const index=rows.findIndex((x:any)=>x.action.id==='ore-token'&&x.action.count===9);
 assert.equal(rows[index].visits,1);assert.ok(rows[index].guidance.score<-41);assert.equal(rows[index].probability,1/9);
 const fixed=visitProbabilities(evidencePolicyWeights(rows),1);assert.ok(fixed[index]<.001);assert.ok(fixed[rows.findIndex((x:any)=>x.action.type==='END_TURN')]>fixed[index]*500);
 const rng=seededRandom('real-trace-weighting');let bad=0;for(let i=0;i<10000;i++)if(sampleIndex(fixed,rng)===index)bad++;assert.ok(bad<20,`${bad}`);
});
test('revisits provide evidence while unvisited children remain zero and raw counts remain unchanged',()=>{
 const rows=[{visits:3,prior:.3},{visits:1,prior:.1},{visits:0,prior:.6}],original=structuredClone(rows);
 assert.deepEqual(evidencePolicyWeights(rows),[2.75,.25,0]);assert.deepEqual(rows,original);
 assert.deepEqual(visitProbabilities(evidencePolicyWeights(rows),0),[1,0,0]);
 assert.throws(()=>evidencePolicyWeights([{visits:1.5,prior:1}]));assert.throws(()=>evidencePolicyWeights([{visits:1,prior:NaN}]));
 assert.deepEqual(evidencePolicyWeights([{visits:1,prior:0},{visits:1,prior:0}]),[.5,.5]);
});
test('dataset fields preserve raw visits and validate separate evidence policy targets',()=>{
 const rows=[{action:free(state()),visits:1,prior:.001,mean:[0,0],policyWeight:.001},{action:{type:'END_TURN' as const,playerId:'p1',turn:0,revision:2},visits:1,prior:.999,mean:[0,0],policyWeight:.999}];
 const fields=evidencePolicyFields(EVIDENCE_SEARCH_STRATEGY,EVIDENCE_POLICY_TARGET,rows);assert.deepEqual(fields.policyTargets,[.001,.999]);assert.equal(fields.policySource,EVIDENCE_POLICY_TARGET);assert.deepEqual(rows.map(x=>x.visits),[1,1]);
 assert.throws(()=>evidencePolicyFields(EVIDENCE_SEARCH_STRATEGY,undefined,rows));assert.throws(()=>validatedEvidencePolicy(rows.map(x=>({...x,policyWeight:.5}))));
 assert.deepEqual(evidencePolicyFields('expert-strategy-v10',undefined,rows),{});
});
test('real pre-conversion state rejects purposeless purchases at every quantity, while human requests stay legal',()=>{
 const s=state(),original=structuredClone(s);assert.equal(s.main.postAction,true);assert.equal(s.players[0].resources.ore,11);
 for(let count=1;count<=11;count++){assert.equal(previewGameAction(s,free(s,count)).legal,true);assert.equal(allowPurposefulTokenPurchase(s,'p1',free(s,count)),false);}
 const r=generateCandidates(s,'p1',{maxCandidates:1000,accept:a=>allowPurposefulTokenPurchase(s,'p1',a),random:seededRandom('purchase-pruning')});
 assert.ok(!r.candidates.some(c=>c.action.type==='FREE_ACTION'&&c.action.id==='ore-token'));assert.ok(r.candidates.some(c=>c.action.type==='END_TURN'));assert.ok(r.report.omissions.includes('policy-filter'));assert.deepEqual(s,original);
});
test('no purpose also filters pre-main purchases, but minimal funded artifact purchases remain available',()=>{
 const s=state();s.main.postAction=false;assert.equal(allowPurposefulTokenPurchase(s,'p1',free(s,9)),false);
 s.main.explored.p1=['twilight'];s.main.shipSlots.twilight=['p1'];s.players[0].power.bowls=[5,0,0];s.main.artifacts=['income-knowledge-ore'];
 assert.equal(allowPurposefulTokenPurchase(s,'p1',free(s)),true);assert.equal(allowPurposefulTokenPurchase(s,'p1',free(s,2)),false);
});
test('useful burning, power liquidation, and Xenos direct-III exchanges are not blanket-filtered',()=>{
 const s=state();for(const id of ['burn','power-credit','xenos-token','ore-credit'])assert.equal(allowPurposefulTokenPurchase(s,'p1',{...free(s),id} as GameAction),true);
});
for(const seed of ['token-case-a','token-case-b','token-case-c'])test(`actual stochastic V11 search excludes purposeless Geodens token purchases: ${seed}`,async()=>{
 const s=state(),original=structuredClone(s),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed,maxCandidates:32,timeoutMs:6000,search:{...defaultSearch(),strategyVersion:EVIDENCE_SEARCH_STRATEGY,iterations:6,depth:1,branching:6,rollout:0,exploration:defaultExploration()}});
 const root=r.analysis.search!.roots[0];assert.ok(r.analysis.search!.filteredTokenPurchases!>0);assert.equal(r.analysis.search!.policyTargetVersion,EVIDENCE_POLICY_TARGET);
 assert.ok(!root.visits.some(v=>v.action.type==='FREE_ACTION'&&v.action.id==='ore-token'));validatedEvidencePolicy(root.visits);
 assert.ok(Math.abs(root.visits.reduce((n,v)=>n+(v.probability??0),0)-1)<1e-9);
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];assert.ok(actions.length);
 let next=s;for(const a of actions){assert.ok(!(a.type==='FREE_ACTION'&&a.id==='ore-token'));next=executeGameAction(next,a);}assert.deepEqual(s,original);
});
