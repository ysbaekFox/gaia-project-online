import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {allowOpeningAction} from '../src/ai/opening-policy.ts';
import {expansionAdvice,expansionEstimate} from '../src/ai/expansion-strategy.ts';
import {balancedAdvice,balancedEstimate,committedUpgradeCost,federationConcentration,federationSubsetCost} from '../src/ai/federation-balance.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {federationProposals} from '../src/ai/federation-candidates.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {FEDERATION_BALANCE_STRATEGY} from '../src/ai/planning-strategy.ts';
const fixture=(n=159)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-federation/decision-${n}.json`,import.meta.url),'utf8')) as {state:GameState;request:GameAction};
test('real federated academy loses upgrade and PI/academy concentration priors, keeps tech effect and legality',()=>{
 const {state:s,request:a}=fixture(),original=structuredClone(s),n=executeGameAction(s,{...a,holdTurn:true});
 const old=expansionAdvice(s,a.playerId,a,n),fresh=balancedAdvice(s,a.playerId,a,n);
 assert.equal(fresh.reasons.committedUpgrade,-1);assert.equal(fresh.reasons.federationConcentration,-1.6);
 assert.ok(fresh.score<old.score);assert.ok(Number.isFinite(fresh.reasons.completedEffect));
 assert.ok(previewGameAction(s,a).legal&&allowOpeningAction(s,a.playerId,a));assert.deepEqual(s,original);
});
test('equal-power trading to lab inside old federation is not called wasted extra power',()=>{
 const {state:s}=fixture(),x=s.structures.find(x=>x.ownerId==='p4'&&x.type==='researchLab')!;x.type='tradingStation';
 const n=structuredClone(s);n.structures.find(y=>y.id===x.id)!.type='researchLab';assert.equal(committedUpgradeCost(s,'p4',n),0);
});
test('outside upgrade has no committed-power charge and global structure-power tech is not an upgrade',()=>{
 const {state:s}=fixture(),n=structuredClone(s);n.structures.find(x=>x.id==='mine-55-19')!.type='tradingStation';assert.equal(committedUpgradeCost(s,'p4',n),0);
 const tech=structuredClone(s);tech.main.technologies.p4.push({id:'structure-power',covered:false});assert.equal(committedUpgradeCost(s,'p4',tech),0);
});
function layout(){const {state:s}=fixture(126);s.round.number=1;s.main.federations=[];s.structures=s.structures.filter(x=>x.ownerId!=='p4');
 s.structures.push({id:'pi',ownerId:'p4',type:'planetaryInstitute',position:{q:0,r:0}},{id:'ac',ownerId:'p4',type:'academy',position:{q:2,r:0}});return s;}
test('nearby independent anchors get mild pressure; adjacent or federated PI/academy has stronger cost',()=>{
 const s=layout();assert.equal(federationConcentration(s,'p4'),1);
 const joined=structuredClone(s);joined.structures.push({id:'bridge',ownerId:'p4',type:'mine',position:{q:1,r:0}});assert.equal(federationConcentration(joined,'p4'),4);
 const fed=structuredClone(s);fed.main.federations=[{ownerId:'p4',structures:['pi','ac'],satellites:[{q:1,r:0}],stations:[]}];assert.equal(federationConcentration(fed,'p4'),4);
 const separated=structuredClone(s);separated.structures.find(x=>x.id==='ac')!.position={q:8,r:0};assert.equal(federationConcentration(separated,'p4'),0);
});
test('separate completed federations stay separate even after a connecting colony',()=>{
 const s=layout();s.structures.push({id:'bridge',ownerId:'p4',type:'mine',position:{q:1,r:0}});s.main.federations=[{ownerId:'p4',structures:['pi'],satellites:[],stations:[]},{ownerId:'p4',structures:['ac'],satellites:[],stations:[]}];assert.equal(federationConcentration(s,'p4'),0);
});
test('Hive and last-round/final scoring preserve legitimate exceptions',()=>{
 const {state:s,request:a}=fixture();s.players.find(p=>p.id==='p4')!.factionId='ivits';const n=executeGameAction(s,{...a,holdTurn:true});
 assert.equal(committedUpgradeCost(s,'p4',n),0);assert.equal(federationConcentration(n,'p4'),0);assert.equal(federationSubsetCost(n,'p4',n.structures.filter(x=>x.ownerId==='p4').map(x=>x.id)),0);
 for(const phase of ['action','ended'] as const){const x=layout();x.round.number=6;x.round.phase=phase;assert.equal(federationConcentration(x,'p4'),0);assert.equal(balancedEstimate(x,'p4'),expansionEstimate(x,'p4'));}
});
test('subset cost distinguishes same-power PI+academy from PI+labs without changing engine legality',()=>{
 const s=layout();s.structures.push({id:'lab1',ownerId:'p4',type:'researchLab',position:{q:4,r:0}},{id:'lab2',ownerId:'p4',type:'researchLab',position:{q:6,r:0}},{id:'mine',ownerId:'p4',type:'mine',position:{q:3,r:0}});
 assert.equal(federationSubsetCost(s,'p4',['pi','ac','mine']),4);assert.equal(federationSubsetCost(s,'p4',['pi','lab1','lab2']),0);
});
test('bounded candidate generation receives composition ordering and still validates actual federation requests',()=>{
 const {state:s}=fixture(126);const before=structuredClone(s);let calls=0;
 const options={maxCandidates:50,maxExpandedChecks:100,routes:{maxSubsets:8},federationSubsetCost:(ids:string[])=>{calls++;return federationSubsetCost(s,'p4',ids);}};
 const result=generateCandidates(s,'p4',options);assert.ok(calls>0);const fed=result.candidates.filter(c=>c.action.type==='FORM_FEDERATION');assert.ok(fed.length);for(const c of fed)assert.ok(previewGameAction(s,c.action).legal);assert.deepEqual(s,before);
 // Legacy optional callback defaults exactly to its original ordering.
 const budget={maxGroups:4,maxSubsets:8,maxRoots:4,maxRoutes:2};assert.deepEqual(federationProposals(s,'p4',budget,()=>{}),federationProposals(s,'p4',budget,()=>{},undefined));
});
// This asserts legacy strategy/replay semantics, not a wall-clock performance bound.
// Leave enough time for a real root comparison while self-play uses the same CPU.
test('v23 search exposes opportunity cost and emits a complete legal draft',async()=>{
 const {state:s}=fixture(),copy=structuredClone(s);
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'balance-v23',maxCandidates:12,timeoutMs:60000,search:{...defaultSearch(),strategyVersion:FEDERATION_BALANCE_STRATEGY,iterations:2,depth:1,branching:6,rollout:0}});
 assert.equal(r.analysis.search?.strategyVersion,FEDERATION_BALANCE_STRATEGY);assert.ok(r.analysis.search?.roots[0].visits.some(x=>x.guidance&&'committedUpgrade' in x.guidance.reasons));
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];assert.ok(actions.length);
 let next=s;for(const a of actions){assert.ok(previewGameAction(next,a).legal);next=executeGameAction(next,a);}assert.deepEqual(s,copy);
});
test('a necessary mixed seven-power federation remains legal and can collect its reward',()=>{
 const {state:s,request:a}=fixture(126),ac=s.structures.find(x=>x.id==='mine-15-8')!,mine=s.structures.find(x=>x.id==='mine-27-11')!,p=s.players.find(x=>x.id==='p4')!;
 ac.type='academy';ac.academy='knowledge';mine.type='mine';p.supply.tradingStation+=2;p.supply.academy--;p.supply.mine--;s.main.academy.p4.push('knowledge');
 assert.ok(previewGameAction(s,a).legal);assert.ok(allowOpeningAction(s,'p4',a));const n=executeGameAction(s,{...a,holdTurn:true});assert.equal(n.main.pending[0].kind,'federation-token');assert.ok(Number.isFinite(balancedAdvice(s,'p4',a,n).score));
});
test('v23 round continuation runs the same costs and replays without changing input',async()=>{
 const {continueToRound}=await import('../src/ai/round-horizon.ts');const {state:s}=fixture(),copy=structuredClone(s),start=Date.now();
 const result=continueToRound(s,'p4',s.round.number,()=>{if(Date.now()-start>15000)throw new Error('test deadline');},()=>0,24,true,true,true,true,1,true,true,true);
 assert.ok(result.actions.length);let replay=s;for(const a of result.actions){assert.ok(previewGameAction(replay,a).legal);replay=executeGameAction(replay,a);replay.history=[];}assert.deepEqual(replay,result.state);assert.deepEqual(s,copy);
});
