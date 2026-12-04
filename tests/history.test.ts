import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import {serializeGameSnapshot} from '../src/game/snapshot.ts';
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`history ${rulesMode}/${playerCount}: successful actions only, replay and export`,()=>{
 let game=createGameSetup({rulesMode,playerCount,seed:'history'});
 assert.deepEqual(game.history,[]);
 while(currentStep(game)){
  const step=currentStep(game)!,position=legalInitialCells(game)[0],before=JSON.stringify(game);
  const next=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,structureType:step.structureType,stepIndex:game.placement.index,position});
  assert.equal(JSON.stringify(game),before);assert.equal(next.history!.length,game.history!.length+1);
  assert.deepEqual(next.history!.at(-1)!.position,{q:position.q,r:position.r});game=next;
 }
 const action=getLegalGameActions(game)[0],before=JSON.stringify(game),count=game.history!.length;
 assert.equal(previewGameAction(game,action).legal,true);assert.equal(JSON.stringify(game),before);
 assert.throws(()=>executeGameAction(game,{...action,playerId:'missing'}));assert.equal(JSON.stringify(game),before);
 const next=executeGameAction(game,action);
 assert.equal(next.history!.length,count+1);assert.equal(next.history!.at(-1)!.type,'SELECT_BOOSTER');
 assert.deepEqual(executeGameAction(JSON.parse(before),action),next);
 assert.deepEqual(JSON.parse(serializeGameSnapshot(next)).gameState.history,next.history);
 const legacy=structuredClone(game);delete legacy.history;
 assert.equal(executeGameAction(legacy,action).history!.length,1);
});
