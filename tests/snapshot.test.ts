import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createGameSnapshot,serializeGameSnapshot,GAME_SNAPSHOT_VERSION} from '../src/game/snapshot.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {getCells} from '../src/map/state.ts';
import {key} from '../src/map/hex.ts';
import {finishRoundOne} from './round-helpers.ts';
const json=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
function restored(s:GameState):GameState {
 const before=json(s),text=serializeGameSnapshot(s),save=JSON.parse(text);
 assert.equal(save.format,'gaia-project-game-state');assert.equal(save.schemaVersion,GAME_SNAPSHOT_VERSION);
 assert.deepEqual(save.gameState,before);assert.deepEqual(s,before,'export never mutates the current game');
 assert.deepEqual(save.derived.cells.map((c:{position:unknown})=>c.position),getCells(s.map).map(c=>({q:c.q,r:c.r})));
 assert.deepEqual(json(getLegalGameActions(save.gameState)),json(getLegalGameActions(s)));
 return save.gameState;
}
function playable(mode:'base'|'lost-fleet',count:2|3|4){
 let s=createGameSetup({rulesMode:mode,playerCount:count,seed:`snapshot-${mode}-${count}`});
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 return finishRoundOne(s);
}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`full snapshot ${mode}/${count}: placement, boosters, income, action and deterministic continuation`,()=>{
 let s=createGameSetup({rulesMode:mode,playerCount:count,seed:`snapshot-${mode}-${count}`});
 const first=createGameSnapshot(s);assert.ok(first.derived.initialPlacementActions.length>0);
 assert.deepEqual(applyInitialPlacement(s,first.derived.initialPlacementActions[0]),applyInitialPlacement(restored(s),first.derived.initialPlacementActions[0]));
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 assert.equal(s.round.phase,'booster-selection');restored(s);
 while(s.round.phase==='booster-selection')s=executeGameAction(s,getLegalGameActions(s)[0]);
 assert.equal(s.round.phase,'income');const incomeAction=getLegalGameActions(s)[0];assert.deepEqual(executeGameAction(s,incomeAction),executeGameAction(restored(s),incomeAction));
 s=finishRoundOne(s);const action=getLegalGameActions(s)[0];assert.ok(action);
 const next=executeGameAction(s,{...action,holdTurn:true});assert.deepEqual(next,executeGameAction(restored(s),{...action,holdTurn:true}));restored(next);
 const save=createGameSnapshot(s);assert.deepEqual(save.derived.roundMissions.map(t=>t.id),s.main.roundScoring);
 assert.deepEqual(save.derived.finalMissions.map(t=>t.id),s.main.finalScoring);
 for(const p of s.players){const view=save.derived.players.find(v=>v.id===p.id)!;assert.equal(view.faction.id,p.factionId);assert.ok(view.income.recordThisRound);}
});
test('snapshot includes converted/shared/lost cells, ships, satellites, rings, virtual mines, used actions and pending queues',()=>{
 const s=playable('lost-fleet',2),cells=getCells(s.map),p=s.players[0].id;
 const spots=cells.filter(c=>!s.structures.some(x=>key(x.position)===key(c))).slice(0,5);
 s.planetOverrides=[{position:spots[0],planet:'lost'},{position:spots[1],planet:'gaia'}];
 s.structures.push({id:'lost',ownerId:p,type:'mine',position:spots[0],lost:true},{id:'shared',ownerId:s.players[1].id,type:'mine',position:s.structures[0].position,shared:true});
 s.gaiaformersOnBoard=[{ownerId:p,position:spots[1]}];s.spaceStations=[{ownerId:p,position:spots[2]}];s.powerRings=[{ownerId:p,position:s.structures[0].position}];
 s.main.federations=[{ownerId:p,structures:[s.structures[0].id],satellites:[spots[3]],stations:[spots[2]]}];
 s.main.virtualMines[p]=['asteroid','proto'];s.main.used=['power-ore',`${p}:booster-range`,`${p}:charge4`,'eclipse-research'];
 s.main.explored[p]=['eclipse'];s.main.shipSlots.eclipse=[p];s.main.federationTokens[p]=[{id:'ore',green:false,source:'federation'}];
 s.main.pending=[{playerId:p,kind:'technology'}];s.action.pendingPower=[{playerId:s.players[1].id,power:2}];s.main.holdTurn=true;s.main.postAction=false;
 const copy=structuredClone(s),save=createGameSnapshot(copy),at=(position:{q:number;r:number})=>save.derived.cells.find(c=>key(c.position)===key(position))!;
 assert.equal(at(spots[0]).planet,'lost');assert.ok(at(spots[0]).structures.some(x=>x.lost));assert.equal(at(spots[1]).gaiaformers.length,1);
 assert.equal(at(s.structures[0].position).structures.length,2);assert.equal(at(s.structures[0].position).powerRings.length,1);
 assert.ok(at(spots[3]).federations.some(f=>f.satellite));assert.equal(at(spots[2]).spaceStations.length,1);
 const eclipse=save.derived.ships.find(ship=>ship.id==='eclipse')!;
 assert.deepEqual(eclipse.position,s.map.sectors.find(t=>t.id==='eclipse')!.center);assert.deepEqual(eclipse.occupiedShuttleSlots,[p]);assert.deepEqual(eclipse.exploredBy,[p]);
 assert.ok(save.derived.publicActions.find(a=>a.id==='power-ore')!.used);
 assert.deepEqual(save.derived.players[0].usedSpecialActions,['booster-range','charge4']);
 assert.equal(save.derived.activePlayerId,p);assert.deepEqual(save.gameState.action.pendingPower,s.action.pendingPower);
 assert.equal(save.gameState.main.holdTurn,true);assert.deepEqual(save.gameState.main.pending,s.main.pending);
 // Raw state, derived state and the live game are independent objects.
 eclipse.position.q+=100;assert.deepEqual(save.gameState.map,s.map);
 save.gameState.players[0].resources.ore=999;assert.notEqual(s.players[0].resources.ore,999);
});
test('saved used flags still reject repeated actions; history and final state remain intact',()=>{
 let s=playable('base',2);s.main.used=['power-ore'];
 const request={type:'PUBLIC_ACTION' as const,id:'power-ore',playerId:s.action.currentPlayerId,turn:s.action.turn,revision:s.main.revision};
 assert.throws(()=>executeGameAction(restored(s),request),/이미 사용/);
 s.round.number=6;s.round.phase='ended';s.main.finalScores={p1:30,p2:20};s.main.passed=['p1','p2'];
 const save=createGameSnapshot(restored(s));assert.equal(save.derived.activePlayerId,null);assert.deepEqual(save.derived.legalActions,[]);assert.deepEqual(save.gameState.main.finalScores,{p1:30,p2:20});
});
test('income forecast uses the current board, separately from already received income',()=>{
 const s=playable('base',2),p=s.players[0],received=json(s.round.incomeRecords),before=createGameSnapshot(s).derived.players[0].income;
 s.main.technologies[p.id].push({id:'income-credits',covered:false});
 const after=createGameSnapshot(s).derived.players[0].income;
 assert.equal(after.grossTotals.credits,before.grossTotals.credits+4);
 assert.deepEqual(s.round.incomeRecords,received);assert.deepEqual(after.recordThisRound,before.recordThisRound);
});
