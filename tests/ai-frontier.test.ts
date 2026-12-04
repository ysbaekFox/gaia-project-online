import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createFrontier,FRONTIER_VERSION} from '../src/ai/frontier-rollout.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {generateMap,seededRandom} from '../src/map/state.ts';import {createPlayers} from '../src/game/factions.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';import {finishRoundOne} from './round-helpers.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
const real=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-federation/timeout-before-pass.json',import.meta.url),'utf8')) as {state:GameState;legalFederation:GameAction};
function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'frontier-test'}),createPlayers((['terrans','geodens','taklons','xenos'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];s.main.technologies[p.id].push({id:'income-credits',covered:false});p.research.economy=1;p.research.science=3;}return s;
}
function finish(cursor:ReturnType<typeof createFrontier>,units=100000){const deadline=Date.now()+30000;let r=cursor.snapshot();while(!r.done&&Date.now()<deadline)r=cursor.resume(deadline,units);assert.ok(r.done,JSON.stringify(r.sample));return r;}
function replay(s:GameState,actions:ReturnType<typeof createFrontier>['snapshot'] extends ()=>infer R?R extends {actions:infer A}?A:never:never){let n=s;for(const a of actions){if(a.type==='place-initial-structure')n=applyInitialPlacement(n,a);else{assert.ok(previewGameAction(n,a).legal);n=executeGameAction(n,a);}n.history=[];}return n;}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: frontier crosses real income/Gaia and completes next main action`,()=>{
 const s=fixture(mode,count),original=structuredClone(s),r=finish(createFrontier(s,'p1',2,seededRandom('boundary')));
 assert.equal(r.sample.reached,true);assert.equal(r.sample.ownActionsByRound[2],1);assert.ok(r.sample.incomeRounds.includes(2));assert.ok(r.sample.gaiaRounds.includes(2));assert.deepEqual(replay(s,r.actions),r.state);assert.deepEqual(s,original);
});
test('suspending within a menu and mandatory choices preserves exact actions and random stream',()=>{
 const s=fixture();s.main.pending=[{playerId:'p1',kind:'technology'}];s.main.holdTurn=true;
 const a=createFrontier(s,'p1',2,seededRandom('resume')),b=createFrontier(s,'p1',2,seededRandom('resume'));
 const idle=b.resume(0);assert.equal(idle.audit.units,0);assert.equal(idle.actions.length,0);
 const first=b.resume(Infinity,1);assert.equal(first.actions.length,0);
 const one=finish(a),many=finish(b,17);assert.deepEqual(many.actions,one.actions);assert.deepEqual(many.state,one.state);assert.equal(many.audit.units,one.audit.units);assert.ok(many.audit.resumes>one.audit.resumes);assert.equal(many.sample.completedOwnActions,1);
});
test('opponent satellite federation is generated, paid and resolved before later turns',()=>{
 const {state:s,legalFederation:a}=real();assert.ok(previewGameAction(s,a).legal);assert.notEqual(a.playerId,'p4');
 const r=finish(createFrontier(s,'p4',7,()=>0));assert.ok(r.audit.federationCandidates[a.playerId]>0);assert.ok(r.audit.federations[a.playerId]>0);
 const at=r.actions.findIndex(a=>a.type==='FORM_FEDERATION');assert.ok(at>=0);assert.ok(r.actions.slice(at+1).some(a=>a.type==='CHOOSE_FEDERATION'));assert.deepEqual(replay(s,r.actions),r.state);assert.equal(r.sample.terminal,true);
});
function race(){
 const {state:s}=real();s.main.federationSupply={'twilight:gold-tech':1};
 for(const t of s.main.technologySlots)t.remaining=t.id==='pass-types'?1:0;
 s.players[1].resources.qic=0;s.players[3].resources.qic=3;s.players[3].research.artificialIntelligence=4;s.main.federationTokens.p4[0].green=true;
 s.main.used=s.main.used.filter(x=>x!=='rebellion-tech');return s;
}
test('opponent federation opens advanced technology immediately and removes rival acquisition priority',()=>{
 const s=race(),r=finish(createFrontier(s,'p4',7,()=>0));
 const fed=r.actions.findIndex(a=>a.type==='FORM_FEDERATION'&&a.playerId==='p2'),tech=r.actions.findIndex(a=>a.type==='CHOOSE_TECH'&&a.playerId==='p2'&&a.id==='pass-types');
 assert.ok(fed>=0&&tech>fed,JSON.stringify(r.actions));assert.ok(r.actions.slice(fed,tech).some(a=>a.type==='CHOOSE_FEDERATION'&&a.id==='twilight:gold-tech'));
 assert.equal(r.state.main.technologySlots.find(t=>t.id==='pass-types')!.remaining,0);assert.ok(r.state.main.technologies.p2.some(t=>t.id==='pass-types'));assert.ok(!r.state.main.technologies.p4.some(t=>t.id==='pass-types'));assert.deepEqual(replay(s,r.actions),r.state);
});
test('changing who acts first changes the contested technology winner',()=>{
 const s=race();s.action.currentPlayerId='p4';const r=finish(createFrontier(s,'p2',7,()=>0));
 assert.ok(r.state.main.technologies.p4.some(t=>t.id==='pass-types'),JSON.stringify(r.actions));assert.ok(!r.state.main.technologies.p2.some(t=>t.id==='pass-types'));assert.deepEqual(replay(s,r.actions),r.state);
});
test('a final-round pass is not counted as a future main action',()=>{
 const s=fixture();s.round.number=6;const r=finish(createFrontier(s,'p1',7));assert.equal(r.sample.terminal,true);assert.equal(r.sample.reached,false);assert.equal(r.sample.reachedRound,6);assert.deepEqual(replay(s,r.actions),r.state);
});
test('v26 search records completed representative frontiers without counting resumes as visits',async()=>{
 const s=fixture(),d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'frontier-search',timeoutMs:20000,maxCandidates:12,search:{...defaultSearch(),strategyVersion:'expert-strategy-v26',iterations:2,depth:4,branching:2,rollout:0}});
 const search=d.analysis.search!;assert.equal(search.frontier?.version,FRONTIER_VERSION);assert.ok(search.frontier!.completed>0);assert.ok(search.frontier!.resumes>=search.iterations);assert.equal(search.iterations,2);
 assert.ok(search.roots[0].horizonCoverage!.nextRoundCandidates>0);assert.equal(search.roots[0].visits.reduce((n,v)=>n+v.visits,0),search.iterations);
});
