import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {competitionAdvice,competitionHint} from '../src/ai/competition-strategy.ts';
import {actionAdvice} from '../src/ai/expert-strategy.ts';
import {COMPETITION_STRATEGY,planningAdvice} from '../src/ai/planning-strategy.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {finishRoundOne} from './round-helpers.ts';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
function fixture(mode:'base'|'lost-fleet',count:2|3|4){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'public-priority'}),createPlayers((['terrans','xenos','ambas','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.main.roundScoring=Array(6).fill('research');s.main.finalScoring=['satellites','distance'];
 for(const p of s.players){p.resources={ore:2,credits:3,knowledge:0,qic:4,vp:20};p.power.bowls=[2,2,4];}
 return s;
}
function advice(s:GameState,a:GameAction){const next=executeGameAction(s,{...a,holdTurn:true});return {old:actionAdvice(s,'p1',a,next),v2:planningAdvice(s,'p1',a,next),fresh:competitionAdvice(s,'p1',a,next)};}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: scarce contested public resources survive pruning and beat ordinary expansion`,()=>{
 const s=fixture(mode,count),original=structuredClone(s),actions=getLegalGameActions(s);
 const credits=actions.find(a=>a.type==='PUBLIC_ACTION'&&a.id==='power-credits')!,ore=actions.find(a=>a.type==='PUBLIC_ACTION'&&a.id==='power-ore')!,mines=actions.filter(a=>a.type==='BUILD_MINE');
 assert.ok(credits&&ore&&mines.length);
 const creditScore=advice(s,credits),oreScore=advice(s,ore),bestMine=Math.max(...mines.map(a=>advice(s,a).fresh.score));
 assert.ok(creditScore.fresh.reasons.resourceBottleneck>0);assert.ok(creditScore.fresh.reasons.sharedRace>0);
 assert.ok(creditScore.fresh.score>bestMine,`${mode}/${count}: credits=${creditScore.fresh.score}, mine=${bestMine}`);
 assert.ok(oreScore.fresh.score>bestMine);
 for(const a of mines){const v=advice(s,a);assert.ok(v.fresh.reasons.expansion<v.old.reasons.expansion);}
 const kept=generateCandidates(s,'p1',{maxCandidates:8,rank:a=>competitionHint(s,'p1',a)}).candidates;
 for(const id of ['power-credits','power-ore'])assert.ok(kept.some(c=>c.action.type==='PUBLIC_ACTION'&&c.action.id===id));
 assert.deepEqual(s,original);
 console.log(JSON.stringify({mode,count,credits:{before:creditScore.old.score,after:creditScore.fresh.score},ore:{before:oreScore.old.score,after:oreScore.fresh.score},bestMine,oldBestMine:Math.max(...mines.map(a=>advice(s,a).old.score))}));
});
test('no blanket public bonus: caps, passed rivals, inaccessible ships, and last-round real points',()=>{
 const s=fixture('lost-fleet',4),credits=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='power-credits')!;
 const full=structuredClone(s);full.players[0].resources.credits=30;
 assert.equal(advice(full,credits).fresh.reasons.resourceBottleneck,0);assert.equal(advice(full,credits).fresh.reasons.sharedRace,0);
 const richMine=getLegalGameActions(full).find(a=>a.type==='BUILD_MINE')!;assert.ok(richMine);assert.ok(advice(full,richMine).fresh.score>advice(full,credits).fresh.score);
 const passed=structuredClone(s);passed.main.passed=['p2','p3','p4'];assert.equal(advice(passed,credits).fresh.reasons.sharedRace,0);
 const poor=structuredClone(s);poor.players.slice(1).forEach(p=>p.power.bowls=[8,0,0]);assert.equal(advice(poor,credits).fresh.reasons.sharedRace,0);
 const fleet=structuredClone(s);fleet.main.explored.p1=['rebellion'];fleet.main.shipSlots.rebellion=['p1'];
 const tech=getLegalGameActions(fleet).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')!;assert.ok(tech);
 assert.equal(advice(fleet,tech).fresh.reasons.sharedRace,0);assert.equal(advice(fleet,tech).fresh.reasons.rebellion,100);
 const last=structuredClone(s);last.round.number=6;
 const v=advice(last,credits);assert.deepEqual(v.fresh,v.v2);assert.equal(v.fresh.reasons.sharedRace,undefined);
});
test('fleet upgrade follow-ups do not receive a mine expansion bonus',()=>{
 let s=fixture('lost-fleet',4);s.main.explored.p1=['rebellion'];s.main.shipSlots.rebellion=['p1'];
 const upgrade=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-upgrade')!;assert.ok(upgrade);s=executeGameAction(s,{...upgrade,holdTurn:true});
 const choose=getLegalGameActions(s).find(a=>a.type==='CHOOSE_MINE')!;assert.ok(choose);
 assert.equal(advice(s,choose).fresh.reasons.expansion,0);
});
for(const mode of ['base','lost-fleet'] as const)test(`${mode}: actual MCTS retains different public spaces and commits legal choices`,async()=>{
 const s=fixture(mode,4),original=structuredClone(s);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'public-check',maxCandidates:32,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:COMPETITION_STRATEGY,iterations:8,depth:2,branching:8,rollout:0}});
 const root=result.analysis.search!.roots[0];
 for(const id of ['power-credits','power-ore'])assert.ok(root.visits.some(v=>v.action.type==='PUBLIC_ACTION'&&v.action.id===id),id);
 const actions=result.command.kind==='draft'?result.command.actions:result.command.kind==='action'?[result.command.action]:[];
 assert.equal(actions[0]?.type,'PUBLIC_ACTION');
 let next=s;for(const a of actions)next=executeGameAction(next,a);
 assert.deepEqual(s,original);assert.notDeepEqual(next,s);
 assert.equal(result.analysis.search!.strategyVersion,COMPETITION_STRATEGY);
});

test('actual Darkanians round-one premature-pass regression: invest in a lab route instead',async()=>{
 const {readFileSync}=await import('node:fs');
 const s:GameState=JSON.parse(readFileSync(new URL('fixtures/ai-planning/darkanians-early-pass-before.json',import.meta.url),'utf8'));
 const original=structuredClone(s),p=s.players.find(p=>p.id==='p2')!;
 assert.deepEqual(p.resources,{ore:6,credits:15,knowledge:0,qic:0,vp:3});
 const actions=getLegalGameActions(s,'p2'),trade=actions.find(a=>a.type==='UPGRADE'&&a.to==='tradingStation')!,pass=actions.find(a=>a.type==='PASS')!;
 assert.ok(trade&&pass);
 const after=executeGameAction(s,{...trade,holdTurn:true});
 assert.ok(competitionAdvice(s,'p2',trade,after).score>competitionAdvice(s,'p2',pass,executeGameAction(s,{...pass,holdTurn:true})).score);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'darkanians-regression',maxCandidates:40,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:COMPETITION_STRATEGY,iterations:8,depth:2,branching:8,rollout:0}});
 const first=result.command.kind==='draft'?result.command.actions[0]:result.command.kind==='action'?result.command.action:null;
 assert.ok(first?.type==='UPGRADE'&&first.to==='tradingStation');
 assert.deepEqual(s,original);
});

test('cold-start protection still permits passing when no productive action is affordable',async()=>{
 const s=fixture('base',2);for(const p of s.players){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,0];}
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'pass-is-legal',maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:COMPETITION_STRATEGY,iterations:3,depth:1,branching:3,rollout:0}});
 const first=result.command.kind==='draft'?result.command.actions[0]:result.command.kind==='action'?result.command.action:null;
 assert.equal(first?.type,'PASS');
});
