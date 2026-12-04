import test from 'node:test';import assert from 'node:assert/strict';
import {createInitialGame,applyInitialPlacement,legalInitialCells,type GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';import {generateMap} from '../src/map/state.ts';
import {key} from '../src/map/hex.ts';
import {placementContestRisk} from '../src/ai/placement-contests.ts';
import {networkPlacementEvaluation} from '../src/ai/placement-network.ts';
import {initialPlacementEvaluation} from '../src/ai/placement.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {opportunityView} from '../src/ai/expansion-opportunities.ts';
import {previewBuildMine} from '../src/game/build-mine.ts';

// Generated legal board; resource/order variants below are synthetic comparisons,
// not expert demonstrations or training data. Ice (5,-1) is one step for both.
function fixture(){
 const s=createInitialGame(generateMap({rulesMode:'base',playerCount:2,seed:'placement-race'}),createPlayers(['terrans','bescods']),'p1');
 return applyInitialPlacement(s,{type:'place-initial-structure',ownerId:'p1',stepIndex:0,structureType:'mine',position:{q:3,r:-1}});
}
const position={q:6,r:-1},target={q:5,r:-1};
const action=(s:GameState)=>({type:'place-initial-structure' as const,ownerId:'p2',stepIndex:s.placement.index,structureType:'mine' as const,position});
const after=(s:GameState)=>applyInitialPlacement(s,action(s));
const risk=(s:GameState)=>placementContestRisk(s,'p2',position,after(s));
test('shared one-step planet is riskier when the rival acts first, independently of placement order',()=>{
 const s=fixture(),original=structuredClone(s),late=risk(s);
 const earlyState=structuredClone(s);earlyState.firstPlayerId='p2';const early=risk(earlyState);
 assert.equal(late.threats[0].ownSteps,1);assert.equal(late.threats[0].rivalSteps,1);
 assert.deepEqual(late.threats[0].position,target);assert.ok(late.threats[0].rivalActsFirst);assert.ok(!early.threats[0].rivalActsFirst);
 assert.ok(late.penalty<early.penalty&&early.penalty<0);assert.deepEqual(s,original);
 // Player array order and the snake placement queue do not set action order.
 const reordered=structuredClone(s);reordered.players.reverse();assert.deepEqual(risk(reordered),late);
 const rotated=structuredClone(s);rotated.playerOrder=['p2','p1'];assert.deepEqual(risk(rotated),late);
});
test('losing the same exit hurts less when other reachable routes remain',()=>{
 const poor=fixture();poor.players[1].resources.qic=0;
 const rich=structuredClone(poor);rich.players[1].resources.qic=2;
 const a=risk(poor).threats[0],b=risk(rich).threats[0];
 assert.deepEqual(a.position,b.position);assert.deepEqual(a.rivalCost,b.rivalCost);
 assert.ok(a.remainingValue<b.remainingValue);assert.ok(a.dependence>b.dependence);assert.ok(a.loss>b.loss);
});
test('rival race quotes agree with the engine; lack of range QIC or building funds removes immediate pressure',()=>{
 const s=fixture(),t=risk(s).threats[0],v=opportunityView(s,'p1');
 const preview=previewBuildMine(v,{type:'BUILD_MINE',playerId:'p1',turn:v.action.turn,position:t.position});
 assert.ok(preview.legal);assert.deepEqual(preview.cost.total,t.rivalCost);assert.equal(preview.cost.range.qic,1);
 for(const resource of ['qic','ore','credits'] as const){const x=structuredClone(s);x.players[0].resources[resource]=0;assert.equal(risk(x).threats.length,0,resource);}
 const noOrigin=structuredClone(s);noOrigin.structures=[];assert.equal(risk(noOrigin).threats.length,0);
 const noSpare=structuredClone(s);noSpare.players[0].supply.mine=1;assert.equal(risk(noSpare).threats.length,0);
});
test('rival research reducing actual reach or terraforming costs increases credible pressure',()=>{
 const s=fixture(),base=risk(s).threats[0];
 const nav=structuredClone(s);nav.players[0].research.navigation=2;const near=risk(nav).threats.find(t=>key(t.position)===key(target))!;
 assert.equal(near.rivalCost.qic,0);assert.ok(near.pressure>base.pressure);
 const terraform=structuredClone(s);terraform.players[0].research.terraforming=3;const cheap=risk(terraform).threats.find(t=>key(t.position)===key(target))!;
 assert.ok(cheap.rivalCost.ore!<base.rivalCost.ore!);assert.ok(cheap.pressure>base.pressure);
});
test('one rival does not get to take every alternative before our first turn',()=>{
 const s=fixture();s.players[0].resources.qic=4;s.players[0].resources.ore=10;
 const result=risk(s);assert.ok(result.threats.length>1);
 assert.equal(-result.penalty,Math.max(...result.threats.map(x=>x.loss)));
 assert.ok(-result.penalty<result.threats.reduce((n,x)=>n+x.loss,0));
});
test('Lantids sharing is not evaluated as a lost building site',()=>{
 const s=fixture();s.players[1].factionId='lantids';
 const n=structuredClone(s);n.structures.push({id:'synthetic-shared-start',ownerId:'p2',type:'mine',position});
 assert.equal(placementContestRisk(s,'p2',position,n).penalty,0);
});
test('first and later footholds share the risk in root guidance and frontier placement scores',()=>{
 const s=fixture(),n=after(s),e=networkPlacementEvaluation(s,'p2',position,n);
 assert.ok(e.contest.penalty<0);assert.equal(e.score,initialPlacementEvaluation(s,'p2',position).score+e.contest.penalty+e.network.boosterChoice);
 assert.equal(scoringConversionAdvice(s,'p2',action(s),n).reasons.placement,.3*e.score);
 // The next actual snake-placement step belongs to the same player.
 for(const cell of legalInitialCells(n)){
  const a={...action(n),position:{q:cell.q,r:cell.r}},next=applyInitialPlacement(n,a);
  const result=networkPlacementEvaluation(n,'p2',cell,next);
  assert.ok(result.independent);assert.equal(result.network.contestedExpansion,result.contest.penalty);
  assert.equal(scoringConversionAdvice(n,'p2',a,next).reasons.placement,.3*result.score);
 }
});
