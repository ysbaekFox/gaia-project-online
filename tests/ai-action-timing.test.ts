import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {timingAdvice,timingAdjustments,publicCycleValue} from '../src/ai/action-timing.ts';
import {opportunityAdvice} from '../src/ai/opportunity-strategy.ts';
import {continueToRound} from '../src/ai/round-horizon.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {ACTION_TIMING_STRATEGY} from '../src/ai/planning-strategy.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-planning/opportunity/ivits-main.json',import.meta.url),'utf8')).state as GameState;
const action=(s:GameState,type:string,extra:object={}):GameAction=>({playerId:'p3',turn:s.action.turn,revision:s.main.revision,type,...extra} as GameAction);
const apply=(s:GameState,a:GameAction)=>executeGameAction(s,{...a,holdTurn:true});
test('actual Ivits main turn prioritizes productive public power before deferrable research',()=>{
 const s=fixture(),original=structuredClone(s),ore=action(s,'PUBLIC_ACTION',{id:'power-ore'}),research=action(s,'RESEARCH',{track:'gaiaProject'}),n=apply(s,ore),r=apply(s,research);
 assert.ok(opportunityAdvice(s,'p3',ore,n).score<opportunityAdvice(s,'p3',research,r).score,'v16 preserved');
 assert.ok(timingAdvice(s,'p3',ore,n).score>timingAdvice(s,'p3',research,r).score);
 assert.equal(timingAdvice(s,'p3',ore,n).reasons.publicPowerTiming,6);
 assert.equal(timingAdvice(s,'p3',research,r).reasons.deferrableResearchTiming,-3);
 assert.equal(n.players[2].resources.ore,7);assert.equal(n.players[2].resources.knowledge,4);assert.deepEqual(n.players[2].power.bowls,[4,0,1]);assert.deepEqual(s,original);
 // Research remains legal on a later own action; no second main action this turn.
 assert.equal(previewGameAction(n,{...research,revision:n.main.revision}).legal,false);
 const own={...n,main:{...n.main,postAction:false}};
 assert.ok(previewGameAction(own,{...research,revision:own.main.revision}).legal);
});
test('no remaining opponent build means no cycle timing or research delay bonus',()=>{
 const s=fixture();s.main.passed=['p1','p2','p4'];
 for(const a of [action(s,'PUBLIC_ACTION',{id:'power-ore'}),action(s,'RESEARCH',{track:'gaiaProject'})])assert.ok(Object.values(timingAdjustments(s,'p3',a,apply(s,a))).every(v=>v===0));
});
test('already ample charging capacity gives no artificial urgency',()=>{
 const s=fixture();s.players[2].power.bowls=[8,0,5];const a=action(s,'PUBLIC_ACTION',{id:'power-ore'});
 assert.equal(publicCycleValue(s,'p3',a,apply(s,a)),0);
});
test('capped public resource rewards do not justify spending power just to open capacity',()=>{
 const s=fixture();s.players[2].resources.ore=15;const a=action(s,'PUBLIC_ACTION',{id:'power-ore'});
 assert.equal(publicCycleValue(s,'p3',a,apply(s,a)),0);
});
test('no public options, already used actions and insufficient power cannot defer research',()=>{
 for(const kind of ['used','poor']){const s=fixture();if(kind==='used')s.main.used.push('power-ore','power-credits','power-knowledge2');else s.players[2].power.bowls=[5,0,0];
 const a=action(s,'RESEARCH',{track:'gaiaProject'});assert.equal(timingAdjustments(s,'p3',a,apply(s,a)).deferrableResearchTiming,0);}
});
test('research that opens charging capacity is not penalized as if it left all power stuck in III',()=>{
 const s=fixture();s.players[2].research.gaiaProject=1;const a=action(s,'RESEARCH',{track:'gaiaProject'});
 assert.equal(timingAdjustments(s,'p3',a,apply(s,a)).deferrableResearchTiming,0);
});
test('level four research preparation remains exempt from the delay prior',()=>{
 const s=fixture();s.players[2].research.economy=3;const a=action(s,'RESEARCH',{track:'economy'});
 assert.deepEqual(timingAdjustments(s,'p3',a,apply(s,a)),{});
});
test('post-action state is not rewritten to let the player take a second main action',()=>{
 const s=fixture(),a=action(s,'RESEARCH',{track:'gaiaProject'}),n=apply(s,a);
 assert.deepEqual(timingAdjustments(n,'p3',a,n),{});
});
test('actual cheap continuation uses the same public-before-research comparison',()=>{
 const s=fixture(),r=continueToRound(s,'p3',2,()=>{},()=>0,1,true,true);
 assert.equal(r.actions[0].type,'PUBLIC_ACTION');assert.equal(r.state.players[2].research.gaiaProject,0);
});
test('V17 MCTS includes timing reasons and executes only legal engine requests',async()=>{
 const s=fixture(),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'ivits-timing',maxCandidates:40,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:ACTION_TIMING_STRATEGY,iterations:3,depth:4,branching:12,rollout:0}});
 const root=r.analysis.search!.roots[0];assert.ok(root.visits.some(v=>v.action.type==='PUBLIC_ACTION'&&v.guidance!.reasons.publicPowerTiming>0));
 const requests=r.command.kind==='draft'||r.command.kind==='income'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 assert.ok(requests.length);let n=s;for(const a of requests)n=executeGameAction(n,a);assert.equal(n.main.pending.length,0);
});
