import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {openingAdvice,allowOpeningAction} from '../src/ai/opening-policy.ts';
import {openingEstimate,completeOpeningEffect} from '../src/ai/opening-evaluation.ts';
import {federationPreparation,federationAdvice,federationEstimate,federationHint} from '../src/ai/federation-planning.ts';
import {structurePower} from '../src/game/effects.ts';
import {distance} from '../src/map/layouts.ts';
import {getCells} from '../src/map/state.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {FEDERATION_PLANNING_STRATEGY,SETUP_SEARCH_STRATEGY,supportedStrategy} from '../src/ai/planning-strategy.ts';
const fixture=(n:number)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-federation/decision-${n}.json`,import.meta.url),'utf8')) as {state:GameState;request:GameAction};
for(const n of [115,126])test(`real federation ${n}: token reward counted once, legacy unchanged`,()=>{
 const {state:s,request:a}=fixture(n),original=structuredClone(s),next=executeGameAction(s,{...a,holdTurn:true});
 const old=openingAdvice(s,a.playerId,a,next),fresh=federationAdvice(s,a.playerId,a,next),done=completeOpeningEffect(next,a.playerId,federationEstimate)!;
 assert.ok(old.reasons.federationReward>0);assert.ok(!('federationReward' in fresh.reasons));
 assert.equal(fresh.reasons.completedEffect,federationEstimate(done.state,a.playerId)-federationEstimate(next,a.playerId));
 assert.equal(fresh.reasons.federationPreparation,federationPreparation(next,a.playerId)-federationPreparation(s,a.playerId));
 assert.equal(fresh.score,Object.values(fresh.reasons).reduce((a,b)=>a+b,0));
 assert.ok(previewGameAction(s,a).legal);assert.deepEqual(s,original);
});
test('actual federated academy still legal, tech/income valued, extra power earns no federation readiness',()=>{
 const {state:s,request:a}=fixture(159),next=executeGameAction(s,{...a,holdTurn:true});
 assert.ok(previewGameAction(s,a).legal&&allowOpeningAction(s,a.playerId,a));
 const fresh=federationAdvice(s,a.playerId,a,next);
 assert.equal(fresh.reasons.federationPreparation,0);assert.ok(Number.isFinite(fresh.reasons.completedEffect));
 assert.equal(federationEstimate(next,a.playerId)-openingEstimate(next,a.playerId),federationPreparation(next,a.playerId));
});
/** Controlled paired locations, not an alleged alternative from the real game. */
function pair(){
 const {state:s}=fixture(159),id='p4',p=s.players.find(p=>p.id===id)!;
 p.resources.ore=15;p.resources.credits=30;
 const outside=s.structures.find(x=>x.id==='mine-55-19')!;outside.type='researchLab';p.supply.researchLab--;
 const cell=getCells(s.map).find(c=>c.planet&&distance(c,outside.position)===2&&!s.structures.some(x=>distance(c,x.position)===0)&&s.main.federations.filter(f=>f.ownerId===id).every(f=>[...f.satellites,...s.structures.filter(x=>f.structures.includes(x.id)).map(x=>x.position)].every(x=>distance(c,x)>1)))!;
 assert.ok(cell);s.structures.push({id:'paired-neighbor',ownerId:id,type:'mine',position:{q:cell.q,r:cell.r}});
 const req=(position:{q:number;r:number}):GameAction=>({type:'UPGRADE',playerId:id,turn:s.action.turn,revision:s.main.revision,position,to:'academy',academy:'knowledge',holdTurn:true});
 return {s,id,inside:req({q:3,r:1}),outside:req(outside.position)};
}
test('equal academy upgrades: independent cluster earns preparation; committed cluster does not',()=>{
 const {s,id,inside,outside}=pair(),copy=structuredClone(s);
 assert.ok(previewGameAction(s,inside).legal&&previewGameAction(s,outside).legal);
 const ni=executeGameAction(s,inside),no=executeGameAction(s,outside);
 const ai=federationAdvice(s,id,inside,ni),ao=federationAdvice(s,id,outside,no);
 assert.equal(ai.reasons.federationPreparation,0);assert.ok(ao.reasons.federationPreparation>0);
 assert.ok(ao.score>ai.score,JSON.stringify({inside:ai,outside:ao}));assert.ok(federationHint(s,id,outside)>federationHint(s,id,inside));assert.deepEqual(s,copy);
});
test('adjacent-to-federation colonies cannot masquerade as independent power; excess power saturates',()=>{
 const {state:s}=fixture(159),id='p4';
 const old=federationPreparation(s,id),extra={id:'adjacent',ownerId:id,type:'mine' as const,position:{q:3,r:0}};
 const adjacent=structuredClone(s);adjacent.structures.push(extra);assert.equal(federationPreparation(adjacent,id),old);
 // New immutable states are used by all real transitions (including the cache).
 const changed=structuredClone(adjacent);changed.structures.find(x=>x.id===extra.id)!.type='academy';assert.equal(federationPreparation(changed,id),old);
 const base=fixture(126).state;assert.equal(federationPreparation(base,id),4);
 const over=structuredClone(base);over.structures.find(x=>x.type==='tradingStation'&&x.ownerId===id)!.type='academy';assert.equal(federationPreparation(over,id),4);
});
test('Hive existing-federation upgrade contributes to its next cumulative threshold',()=>{
 const {state:s,request:a}=fixture(159),id=a.playerId;s.players.find(p=>p.id===id)!.factionId='ivits';
 const next=executeGameAction(s,{...a,holdTurn:true});
 assert.ok(federationPreparation(next,id)>federationPreparation(s,id));
});
test('four-power technology does not lower a normal federation threshold; terminal readiness is zero',()=>{
 const {state:s}=fixture(126),id='p4';s.main.technologies[id].push({id:'structure-power',covered:false});
 const pi=s.structures.find(x=>x.ownerId===id&&x.type==='planetaryInstitute')!;assert.equal(structurePower(s,pi),4);
 s.structures=s.structures.filter(x=>x.ownerId!==id||x.id===pi.id||x.id==='mine-15-8');
 assert.ok(federationPreparation(s,id)<4); // 4 + 2 = 6, requires 7.
 const xenos=structuredClone(s);xenos.players.find(p=>p.id===id)!.factionId='xenos';assert.equal(federationPreparation(xenos,id),4);
 s.round.phase='ended';assert.equal(federationPreparation(s,id),0);assert.equal(federationEstimate(s,id),openingEstimate(s,id));
});
test('v21 search records federation planning and preserves v20 support',async()=>{
 assert.ok(supportedStrategy(FEDERATION_PLANNING_STRATEGY)&&supportedStrategy(SETUP_SEARCH_STRATEGY));
 const {s,id}=pair(),original=structuredClone(s);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'federation-regression',maxCandidates:12,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:FEDERATION_PLANNING_STRATEGY,iterations:2,depth:1,rollout:0,branching:12}});
 assert.equal(result.analysis.search?.strategyVersion,FEDERATION_PLANNING_STRATEGY);
 assert.ok(result.analysis.search?.roots[0].visits.some(x=>x.guidance&&'federationPreparation' in x.guidance.reasons));
 const commands=result.command.kind==='draft'?result.command.actions:result.command.kind==='action'?[result.command.action]:[];
 let replay=s;for(const request of commands){assert.ok(previewGameAction(replay,request).legal);replay=executeGameAction(replay,request);}assert.ok(commands.length);assert.deepEqual(s,original);
});
