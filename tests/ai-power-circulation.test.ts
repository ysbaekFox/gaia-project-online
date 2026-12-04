import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers,type FactionId} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import {firstRoundIncome} from '../src/game/round.ts';
import {finishRoundOne} from './round-helpers.ts';
import {activationAdvice,activationHint,activationBenefits,completedEffect} from '../src/ai/activation-strategy.ts';
import {powerCirculation,powerCirculationAdvice,powerCirculationHint,conversionRoute} from '../src/ai/power-circulation-strategy.ts';
import type {GameAction} from '../src/game/actions.ts';
import {POWER_CIRCULATION_STRATEGY,planningEstimate,continueToOwnAction} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {PUBLIC_SPACES} from '../src/game/main-actions.ts';
import type {GameState} from '../src/game/setup.ts';
function fixture(count:2|3|4=4,mode:'base'|'lost-fleet'='lost-fleet',first:FactionId='ambas'){
 const map=generateMap({rulesMode:mode,playerCount:count,seed:'public-priority'}),asteroids=getCells(map).filter(c=>c.planet==='asteroid');
 let s=createInitialGame(map,createPlayers(([first,first==='xenos'?'ambas':'xenos','terrans','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!,cells=legalInitialCells(s);if(step.ownerId==='p1')cells.sort((a,b)=>Math.min(...asteroids.map(c=>distance(a,c)))-Math.min(...asteroids.map(c=>distance(b,c))));s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:cells[0]});}
 s=finishRoundOne(s);s.main.roundScoring=Array(6).fill('research');s.main.finalScoring=['satellites','distance'];s.main.artifacts=[];
 for(const p of s.players){p.resources={ore:0,credits:12,knowledge:0,qic:1,vp:20};p.power.bowls=[8,2,0];}
 const upgraded=s.structures.find(x=>x.ownerId==='p1')!;upgraded.type='tradingStation';s.players[0].supply.mine++;s.players[0].supply.tradingStation--;
 s.players[0].research.navigation=2;if(mode==='lost-fleet'){s.main.explored.p1=['eclipse','twilight'];s.main.shipSlots.eclipse=['p1'];s.main.shipSlots.twilight=['p1'];}
 return s;
}

const free=(s:GameState,id:string,count=1):Extract<GameAction,{type:'FREE_ACTION'}>=>({type:'FREE_ACTION',id,count,playerId:'p1',turn:s.action.turn,revision:s.main.revision});
function assess(s:GameState,id:string,count=1){const a=free(s,id,count),n=executeGameAction(s,{...a,holdTurn:true});return {a,n,old:activationAdvice(s,'p1',a,n),fresh:powerCirculationAdvice(s,'p1',a,n)};}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: buying idle tokens costs ore per token and cannot farm charging capacity`,()=>{
 const s=fixture(count,mode);s.players[0].resources.ore=8;const original=structuredClone(s);
 const one=assess(s,'ore-token'),bulk=assess(s,'ore-token',6);
 assert.ok(one.fresh.score<one.old.score-3);assert.ok(bulk.fresh.score<one.fresh.score);
 assert.equal(bulk.fresh.reasons.oreForTokens,one.fresh.reasons.oreForTokens*6);
 assert.equal(conversionRoute(s,'p1',bulk.a),undefined);assert.deepEqual(s,original);
});
test('bowl I backlog delays the first usable token; income is not assumed already charged',()=>{
 const s=fixture();s.players[0].power.bowls=[8,2,0];const before=powerCirculation(s,'p1');
 s.players[0].resources.ore=1;const next=executeGameAction(s,free(s,'ore-token'));
 assert.equal(before.chargesToNextIII,9);assert.equal(powerCirculation(next,'p1').chargesToNextIII,10);assert.deepEqual(next.players[0].power.bowls,[9,2,0]);
});
test('burning is valued when it opens the contested two-ore power action',()=>{
 const s=fixture();s.players[0].power.bowls=[4,2,3];s.players[0].resources.credits=12;s.main.used.push('power-credits');
 const {a,n,fresh,old}=assess(s,'burn');const route=conversionRoute(s,'p1',a,n);
 assert.ok(route);assert.ok(route.goal.type==='PUBLIC_ACTION'&&route.goal.id==='power-ore');assert.ok(fresh.score>old.score);
 assert.equal(fresh.reasons.tokens,undefined);assert.ok(fresh.reasons.conversionRoute>0);assert.ok(powerCirculationHint(s,'p1',a)>activationHint(s,'p1',a));
 assert.deepEqual(n.players[0].power.bowls,[4,0,4]);
});
test('power resources that enable a real building are distinguished from idle conversion',()=>{
 const s=fixture(2,'base');s.players[0].resources={ore:1,credits:12,knowledge:0,qic:1,vp:20};s.players[0].power.bowls=[4,0,6];
 const {a,n,fresh}=assess(s,'power-ore');const route=conversionRoute(s,'p1',a,n);
 assert.ok(route);assert.ok(['BUILD_MINE','UPGRADE','PUBLIC_ACTION'].includes(route.goal.type));assert.ok(fresh.reasons.conversionRoute>0);
 const two=conversionRoute(s,'p1',free(s,'power-ore',2));assert.ok(two);assert.equal(previewGameAction(n,{...two.goal,turn:n.action.turn} as GameAction).legal,false);
 const idle=fixture();idle.players[0].resources={ore:15,credits:30,knowledge:15,qic:5,vp:20};idle.players[0].power.bowls=[0,0,6];assert.equal(conversionRoute(idle,'p1',free(idle,'power-ore')),undefined);
});
test('burning can precede a power-resource conversion and a building without fabricating resources',()=>{
 const s=fixture(2,'base');s.players[0].resources={ore:1,credits:12,knowledge:0,qic:1,vp:20};s.players[0].power.bowls=[4,2,2];
 s.main.used.push(...PUBLIC_SPACES.map(x=>x.id));
 const {a,n}=assess(s,'burn'),route=conversionRoute(s,'p1',a,n);assert.ok(route);assert.ok(route.exchange);assert.equal(route.exchange.id,'power-ore');assert.ok(['BUILD_MINE','UPGRADE'].includes(route.goal.type));assert.ok(route.state.structures.length>s.structures.length||route.state.structures.some(x=>x.type!==s.structures.find(y=>y.id===x.id)?.type));
});
test('conversions after a main action cannot claim another main action in the same turn',()=>{
 const s=fixture();s.main.postAction=true;s.players[0].resources.ore=8;
 assert.equal(conversionRoute(s,'p1',free(s,'ore-token')),undefined);
});

test('buying one missing artifact token remains legal, but extra quantities receive no route premium',()=>{
 const s=fixture();s.players[0].resources.ore=4;s.players[0].power.bowls=[5,0,0];s.main.artifacts=['income-knowledge-ore'];
 const r=conversionRoute(s,'p1',free(s,'ore-token'));assert.ok(r);assert.ok(r.goal.type==='ARTIFACT');assert.equal(r.state.players[0].power.bowls.reduce((a,b)=>a+b,0),0);
 assert.equal(conversionRoute(s,'p1',free(s,'ore-token',2)),undefined);
});
test('idle burns keep their cost; depleted bowls and mandatory responses never invent routes',()=>{
 const s=fixture(2,'base');s.players[0].power.bowls=[4,2,0];s.players[0].resources={ore:15,credits:30,knowledge:15,qic:5,vp:20};s.main.used.push(...PUBLIC_SPACES.map(x=>x.id));
 const {fresh,old}=assess(s,'burn');assert.equal(fresh.reasons.tokens,(old.reasons as Record<string,number>).tokens);assert.equal(fresh.reasons.conversionRoute,0);
 assert.equal(conversionRoute(s,'p1',free(s,'burn',2)),undefined);
 s.action.currentPlayerId='p2';assert.equal(conversionRoute(s,'p1',free(s,'burn')),undefined);
});
test('Itars burning sends discarded tokens to Gaia, not back into the ordinary pool',()=>{
 const s=fixture(2,'base','itars');s.players[0].power.bowls=[4,2,3];const gaia=s.players[0].gaiaPower;
 const {n}=assess(s,'burn');assert.deepEqual(n.players[0].power.bowls,[4,0,4]);assert.equal(n.players[0].gaiaPower,gaia+1);assert.equal(powerCirculation(n,'p1').pool,8);
});
test('Taklons brainstone is one circulating token and its real power can unlock an action',()=>{
 const s=fixture(2,'base','taklons');s.players[0].resources.credits=0;s.players[0].power.bowls=[4,1,1];s.players[0].power.brainstone=1;
 const {a,n}=assess(s,'burn-brainstone');assert.equal(powerCirculation(s,'p1').pool,7);assert.equal(n.players[0].power.brainstone,2);
 const route=conversionRoute(s,'p1',a,n);assert.ok(route);assert.ok(route.goal.type==='PUBLIC_ACTION');
});
test('Nevlas institute bundles are evaluated with actual engine costs and rewards',()=>{
 const s=fixture(2,'base','nevlas');const p=s.players[0],x=s.structures.find(x=>x.ownerId==='p1'&&x.type==='tradingStation')!;x.type='planetaryInstitute';p.supply.tradingStation++;p.supply.planetaryInstitute--;
 p.power.bowls=[4,0,2];p.resources={ore:1,credits:2,knowledge:0,qic:0,vp:20};
 const a={...free(s,'power-ore'),powerExchange:'nevlas-ore-credit' as const},n=executeGameAction(s,a);
 assert.equal(n.players[0].resources.ore,2);assert.equal(n.players[0].resources.credits,3);assert.deepEqual(n.players[0].power.bowls,[6,0,0]);
 const route=conversionRoute(s,'p1',a);assert.ok(route);assert.ok(['BUILD_MINE','UPGRADE'].includes(route.goal.type));
});
test('real V8 search avoids buying tokens just to increase inventory',async()=>{
 const s=fixture(2,'base');s.players[0].resources.ore=6;const original=structuredClone(s);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'circulation-idle',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:POWER_CIRCULATION_STRATEGY,iterations:6,depth:1,branching:8,rollout:0}});
 const actions=result.command.kind==='draft'?result.command.actions:result.command.kind==='action'?[result.command.action]:[];
 assert.ok(actions.length);assert.ok(!actions.some(a=>a.type==='FREE_ACTION'&&a.id==='ore-token'));assert.deepEqual(s,original);
 console.log(JSON.stringify({scenario:'idle-token-purchase',actions:actions.map(a=>a.type)}));
});
test('real V8 search retains and executes productive burning before a main action',async()=>{
 const s=fixture(2,'base');s.players[0].resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};s.players[0].power.bowls=[4,2,3];
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'circulation-burn',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:POWER_CIRCULATION_STRATEGY,iterations:6,depth:1,branching:8,rollout:0}});
 const actions=result.command.kind==='draft'?result.command.actions:result.command.kind==='action'?[result.command.action]:[];
 assert.ok(actions.some(a=>a.type==='FREE_ACTION'&&a.id==='burn'),JSON.stringify(actions));
 let next=s;for(const a of actions)next=executeGameAction(next,a);
 const follow=await chooseSearchDecision(next,{policyVersion:'mcts-retrieval-v1',seed:'circulation-burn-follow',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:POWER_CIRCULATION_STRATEGY,iterations:6,depth:1,branching:8,rollout:0}});
 const followActions=follow.command.kind==='draft'?follow.command.actions:follow.command.kind==='action'?[follow.command.action]:[];assert.ok(followActions.some(a=>a.type==='PUBLIC_ACTION'),JSON.stringify(followActions));
 for(const a of followActions)next=executeGameAction(next,a);assert.ok(next.main.postAction||next.action.turn>s.action.turn);
 console.log(JSON.stringify({scenario:'productive-burn',actions:actions.map(a=>({type:a.type,...('id' in a?{id:a.id}:{})}))}));
});

test('Xenos buys directly into III: conserve ore without inventing a bowl-I delay',()=>{
 const s=fixture(2,'lost-fleet','xenos');s.players[0].resources={ore:8,credits:30,knowledge:15,qic:5,vp:20};s.players[0].power.bowls=[4,0,6];
 const {n,fresh}=assess(s,'xenos-token',2);assert.deepEqual(n.players[0].power.bowls,[4,0,8]);assert.equal(fresh.reasons.oreForTokens,-8);assert.equal(fresh.reasons.chargeCongestion,0);
});
test('last-round power liquidation is still useful and ore-token conversion stays legal',()=>{
 const s=fixture(2,'base');s.round.number=6;s.players[0].resources={ore:0,credits:2,knowledge:0,qic:0,vp:20};s.players[0].power.bowls=[4,0,1];
 const {fresh}=assess(s,'power-credit');assert.ok(fresh.score>0);assert.equal(fresh.reasons.idlePowerConversion,0);
 s.players[0].resources.ore=1;assert.equal(previewGameAction(s,free(s,'ore-token')).legal,true);
});
