import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,applyInitialPlacement,legalInitialCells} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {getLegalMainActions,previewMainAction} from '../src/game/main-actions.ts';
import {replayFromHistory,replayGame} from '../src/game/replay.ts';
import {finishRoundOne} from './round-helpers.ts';

for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const){
 test(`variable pass order ${rulesMode}/${playerCount}: full order, skipped turns, income, replay and final round`,()=>{
  let s=createInitialGame(generateMap({rulesMode,playerCount,seed:'variable-pass-order'}),createPlayers((['terrans','xenos','ambas','nevlas'] as const).slice(0,playerCount)),'p1');
  while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
  s=finishRoundOne(s);
  for(const p of s.players){p.resources.knowledge=15;p.research.science=0;}
  const initial=structuredClone(s),oldOrder=[...s.playerOrder],desired=[...oldOrder].reverse();
  for(let steps=0;s.round.number===1;steps++){
   assert.ok(steps<20);
   const nextPasser=desired[s.main.passed.length],owner=s.action.currentPlayerId;
   assert.ok(!s.main.passed.includes(owner),'passed players never receive another main turn');
   const pass=owner===nextPasser;
   const action=getLegalMainActions(s).find(a=>pass?a.type==='PASS':a.type==='RESEARCH'&&a.track==='science');
   assert.ok(action);s=executeGameAction(s,action);
   if(s.round.number===1){
    assert.deepEqual(s.playerOrder,oldOrder,'current round order must not change as players pass');
    assert.deepEqual(s.main.passed,desired.slice(0,s.main.passed.length));
    if(pass)assert.equal(previewMainAction(s,{type:'PASS',playerId:owner,turn:s.action.turn,revision:s.main.revision,boosterId:s.round.availableBoosters[0]}).legal,false);
   }
  }
  assert.equal(s.round.number,2);assert.equal(s.round.phase,'income');
  assert.deepEqual(s.playerOrder,desired);assert.equal(s.firstPlayerId,desired[0]);
  assert.deepEqual(s.main.passed,[]);assert.deepEqual(s.round.boosterOrder,[...desired].reverse());
  assert.deepEqual(s.round.incomeRecords.map(p=>p.playerId),desired);
  s=finishRoundOne(s);assert.equal(s.action.currentPlayerId,desired[0]);
  // Every next-round action follows the new order, rather than only changing the first player.
  for(const id of desired){
   assert.equal(s.action.currentPlayerId,id);
   const action=getLegalMainActions(s).find(a=>a.type==='RESEARCH'&&a.track==='science');assert.ok(action);
   s=executeGameAction(s,action);
  }
  assert.equal(s.action.currentPlayerId,desired[0]);
  assert.deepEqual(replayGame(JSON.parse(JSON.stringify(replayFromHistory(initial,s)))),s);
  assert.deepEqual(JSON.parse(JSON.stringify(s)).playerOrder,desired);
  // No seventh round, no clearing/reordering away the final pass record.
  s.round.number=6;
  for(const id of desired){assert.equal(s.action.currentPlayerId,id);const action=getLegalMainActions(s).find(a=>a.type==='PASS');assert.ok(action);s=executeGameAction(s,action);}
  assert.equal(s.round.phase,'ended');assert.equal(s.round.number,6);assert.deepEqual(s.main.passed,desired);
  assert.deepEqual(s.playerOrder,desired);
 });
}
