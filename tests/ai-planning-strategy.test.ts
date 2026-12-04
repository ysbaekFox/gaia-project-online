import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {passPoints,finalScoreBonuses} from '../src/game/main-actions.ts';
import {planningEstimate,planningAdvice,continueToOwnAction,planningPotentials,planningTransition,PLANNING_STRATEGY} from '../src/ai/planning-strategy.ts';
import {expertEstimate} from '../src/ai/expert-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {finishRoundOne} from './round-helpers.ts';
const fixture=(name:string):GameState=>JSON.parse(readFileSync(new URL(`fixtures/ai-planning/${name}.json`,import.meta.url),'utf8'));
const settings={policyVersion:'mcts-retrieval-v1',seed:'planning-regression',maxCandidates:40,timeoutMs:15000,search:{...defaultSearch(),iterations:8,depth:4,branching:6,rollout:0,strategyVersion:PLANNING_STRATEGY}};

test('final pass preserves liquidation value; ore-to-token loses real value, unlike frozen v1',()=>{
 const s=fixture('itars-token-before'),before=structuredClone(s),a=getLegalGameActions(s).find(a=>a.type==='PASS')!;
 const pass=executeGameAction(s,{...a,holdTurn:true});
 assert.equal(planningEstimate(s,'p1'),planningEstimate(pass,'p1'));
 assert.ok(expertEstimate(s,'p1')-expertEstimate(pass,'p1')>20,'old model behaviour remains frozen');
 const trade=getLegalGameActions(s).find(a=>a.type==='FREE_ACTION'&&a.id==='ore-token')!;
 const after=executeGameAction(s,{...trade,holdTurn:true});
 assert.ok(planningAdvice(s,'p1',trade,after).score<planningAdvice(s,'p1',a,pass).score);
 assert.deepEqual(s,before);
});
test('opening preparation uses actual available reserves; no bonus for an unaffordable next upgrade',()=>{
 const s=fixture('itars-early-pass-before'),a=getLegalGameActions(s).find(a=>a.type==='UPGRADE')!;
 const next=executeGameAction(s,{...a,holdTurn:true});assert.ok(planningAdvice(s,'p1',a,next).reasons.preparation>0);
 const another=getLegalGameActions({...next,main:{...next.main,postAction:false,holdTurn:false},action:{...next.action,pendingPower:[]}}).find(x=>x.type==='UPGRADE'&&x.to==='tradingStation');
 // The first foothold, not every extra trading station, receives the preparation bonus.
 if(another){const ready={...next,main:{...next.main,postAction:false,holdTurn:false},action:{...next.action,pendingPower:[]}};assert.equal(planningAdvice(ready,'p1',another,executeGameAction(ready,{...another,holdTurn:true})).reasons.preparation,undefined);}
 const poor=structuredClone(s);poor.players[0].resources.ore=2;
 const poorNext=executeGameAction(poor,{...a,holdTurn:true});assert.equal(planningAdvice(poor,'p1',a,poorNext).reasons.preparation,undefined);
});
test('continuation pays costs and visits opponents before the next own main action',()=>{
 const s=fixture('itars-early-pass-before'),a=getLegalGameActions(s).find(a=>a.type==='UPGRADE')!;
 const after=executeGameAction(s,{...a,holdTurn:true}),original=structuredClone(after);
 const c=continueToOwnAction(after,'p1',()=>{});assert.ok(c.complete);assert.ok(c.requests.some(a=>'playerId' in a&&a.playerId!=='p1'));
 assert.ok(c.requests.some(a=>a.type==='UPGRADE'&&a.playerId==='p1'&&['planetaryInstitute','researchLab'].includes(a.to)));
 let replay=after;for(const request of c.requests){assert.notEqual(request.type,'place-initial-structure');if(request.type!=='place-initial-structure')replay=executeGameAction(replay,request);}
 replay.history=[];assert.deepEqual(replay,c.state);assert.deepEqual(after,original);
 assert.ok(c.state.players[0].resources.ore<after.players[0].resources.ore);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: liquidation projection exactly matches actual final passes/scoring`,()=>{
 const chosen=FACTIONS.filter(f=>!f.expansion).filter((f,i,all)=>all.findIndex(x=>x.boardId===f.boardId)===i).slice(0,count).map(f=>f.id);
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'planning-final'}),createPlayers(chosen),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.round.number=6;
 s.players.forEach((p,i)=>{p.resources.ore=4+i;p.resources.credits=10+i;p.research.science=3+i%3;});
 const original=structuredClone(s),bonus=finalScoreBonuses(s),expected=s.players.map(p=>p.resources.vp+bonus[p.id]+passPoints(s,p));
 assert.deepEqual(s,original);
 for(let i=0;i<count;i++){const a=getLegalGameActions(s,actingPlayer(s)).find(a=>a.type==='PASS')!;assert.ok(a);s=executeGameAction(s,a);}
 assert.equal(s.round.phase,'ended');assert.deepEqual(s.players.map(p=>p.resources.vp),expected);
 assert.deepEqual(s.players.map(p=>planningEstimate(s,p.id)),expected);
});
for(const name of ['itars-early-pass-before','itars-token-before'])test(`${name}: actual search avoids the recorded failure and keeps input immutable`,async()=>{
 const s=fixture(name),before=structuredClone(s);const d=await chooseSearchDecision(s,settings);assert.deepEqual(s,before);
 const a=d.analysis.search!.roots[0].selected;
 if(name.includes('early'))assert.equal(a.type,'UPGRADE');else assert.ok(a.type==='BUILD_MINE'||a.type==='PASS',a.type);
 assert.ok((d.analysis.search!.ownActionContinuations??0)>0);assert.ok((d.analysis.search!.continuationRequests??0)>0);
});

test('v2 shaping uses liquidation at inference and telescopes across final pass without a cliff',()=>{
 const a=fixture('itars-token-before'),pass=getLegalGameActions(a).find(x=>x.type==='PASS')!;
 const b=executeGameAction(a,{...pass,holdTurn:true}),c=structuredClone(b);c.round.phase='ended';c.players.forEach((p,i)=>p.resources.vp=20+i*10);
 assert.equal(planningPotentials(a)[0],planningPotentials(b)[0]);
 const ab=planningTransition(a,b),bc=planningTransition(b,c),ac=planningTransition(a,c);
 for(let i=0;i<a.players.length;i++)assert.ok(Math.abs(ab.reward[i]+bc.reward[i]-ac.reward[i])<1e-10);
 assert.deepEqual(planningPotentials(c),[0,0,0,0]);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: planning search uses legal engine actions in setup and play`,async()=>{
 const chosen=FACTIONS.filter(f=>!f.expansion).filter((f,i,all)=>all.findIndex(x=>x.boardId===f.boardId)===i).slice(0,count).map(f=>f.id);
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'planning-search'}),createPlayers(chosen),'p1');
 const budget={...settings,search:{...settings.search,iterations:2,branching:3}};
 const initial=await chooseSearchDecision(s,budget);assert.equal(initial.command.kind,'placement');
 if(initial.command.kind==='placement')s=applyInitialPlacement(s,initial.command.action);
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);const original=structuredClone(s),d=await chooseSearchDecision(s,budget);assert.deepEqual(s,original);
 assert.notEqual(d.command.kind,'placement');if(d.command.kind!=='placement')for(const a of d.command.kind==='action'?[d.command.action]:d.command.actions)s=executeGameAction(s,a);
 assert.notDeepEqual(s,original);
});

test('round five to six does not reintroduce the old large liquidation cliff',()=>{
 const s=fixture('itars-token-before');s.round.number=5;s.main.passed=['p2','p3','p4'];
 const passes=getLegalGameActions(s).filter(a=>a.type==='PASS');assert.ok(passes.length);
 const best=Math.max(...passes.map(a=>planningAdvice(s,'p1',a,executeGameAction(s,{...a,holdTurn:true})).score));
 assert.ok(best>-5,`boundary guidance ${best}`);
});
