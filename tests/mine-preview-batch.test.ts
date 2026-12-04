import test from 'node:test';import assert from 'node:assert/strict';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {previewBuildMine,previewBuildMines} from '../src/game/build-mine.ts';import {getCells} from '../src/map/state.ts';
test('mine batch shares geometry without sharing state across queries or changing validation',()=>{
 for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const){
  let s=createGameSetup({rulesMode,playerCount,seed:'mine-batch'});while(currentStep(s)){const p=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:p.ownerId,structureType:p.structureType,stepIndex:s.placement.index,position:legalInitialCells(s)[0]});}
  s.round.phase='action';s.action.currentPlayerId='p1';const actions=getCells(s.map).map(position=>({type:'BUILD_MINE' as const,playerId:'p1',turn:s.action.turn,revision:s.main.revision,position}));
  for(const bonus of [{},{range:3,steps:1},{free:true,asteroid:true}]){const before=JSON.stringify(s);assert.deepEqual(previewBuildMines(s,actions,bonus),actions.map(a=>previewBuildMine(s,a,bonus)));assert.equal(JSON.stringify(s),before);}
  s.players[0].resources.ore=0;s.map.sectors[0].rotation=(s.map.sectors[0].rotation+1)%6;
  assert.deepEqual(previewBuildMines(s,actions),actions.map(a=>previewBuildMine(s,a)));
  const stale=actions.map(a=>({...a,revision:a.revision+1}));assert.ok(previewBuildMines(s,stale).every(r=>!r.legal&&r.reason==='오래된 행동 요청입니다.'));
 }
});
