import {incomeTotals} from '../scripts/economic-simulation.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadGameSnapshot} from '../src/game/load-snapshot.ts';
import {serializeGameSnapshot,createGameSnapshot} from '../src/game/snapshot.ts';
import {technologyScenario} from '../scripts/technology-scenario.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
const dir=new URL('../public/test-states/',import.meta.url);
const entries=[{id:'final-round'}];
for(const {id} of entries)test(`load ${id}: identical state and derived cells, next action works`,()=>{
 const text=readFileSync(new URL(`${id}.json`,dir),'utf8'),original=JSON.parse(text),game=loadGameSnapshot(text);
 assert.deepEqual(game,original.gameState);
 assert.deepEqual(createGameSnapshot(game).derived.cells,original.derived.cells);
 assert.deepEqual(loadGameSnapshot(serializeGameSnapshot(game)),game);
 const step=currentStep(game);
 if(step)assert.doesNotThrow(()=>applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]}));
 else {const action=getLegalGameActions(game)[0];assert.ok(action);assert.doesNotThrow(()=>executeGameAction(game,action));}
});
test('reject unsupported and broken files; ignore tampered derived information',()=>{
 for(const text of ['null','{}','{"schemaVersion":99}','not json'])assert.throws(()=>loadGameSnapshot(text));
 const value=JSON.parse(readFileSync(new URL(`${entries[0].id}.json`,dir),'utf8'));
 value.derived={cells:[]};assert.ok(createGameSnapshot(loadGameSnapshot(JSON.stringify(value))).derived.cells.length);
 value.gameState.players=[];assert.throws(()=>loadGameSnapshot(JSON.stringify(value)));
});

test('technology example is exactly replayable from normal setup, with research and federation paid',()=>{
 const {replay}=technologyScenario();
 let game=replay.initial,advancedCount=0;
 for(const raw of replay.steps){
  const action=raw as any;
  if(action.type==='place-initial-structure'){game=applyInitialPlacement(game,action);continue;}
  if(action.type==='CHOOSE_TECH'&&action.cover){
   const slot=game.main.technologySlots.find((t:{id:string})=>t.id===action.id);
   assert.ok(slot?.advanced&&slot.track);
   const player=game.players.find((p:{id:string})=>p.id===action.playerId);
   assert.ok(player.research[slot.track]>=4);
   assert.ok(game.main.federations.some((f:{ownerId:string})=>f.ownerId===action.playerId));
   const green=game.main.federationTokens[action.playerId].filter((t:{green:boolean})=>t.green).length;
   assert.ok(green>0);
   const next=executeGameAction(game,action);
   assert.equal(next.main.federationTokens[action.playerId].filter(t=>t.green).length,green-1);
   assert.equal(next.main.technologies[action.playerId].find(t=>t.id===action.id)?.covers,action.cover);
   advancedCount++;game=next;
  }else game=executeGameAction(game,action);
 }
 assert.ok(advancedCount>0);
 assert.equal(game.round.number,6);assert.equal(game.round.phase,'action');assert.ok(game.structures.length>=32);assert.ok(game.history.length>=310);
 assert.deepEqual(game.main.finalScores,{});
 for(const p of game.players){assert.ok(p.resources.vp>=50);const income=incomeTotals(game,p.id);assert.ok(income.ore>=6&&income.credits>=2&&income.knowledge>=5);assert.ok(game.main.explored[p.id].length>0);assert.ok(game.main.technologies[p.id].length>=4);assert.ok(Object.values(p.research).reduce((sum,n)=>sum+n,0)>=10);}
 assert.ok(game.history.some(e=>e.type==='PUBLIC_ACTION'));assert.ok(game.history.some(e=>e.type==='BUILD_MINE'));
 assert.ok(game.main.federations.length>=5);
 assert.deepEqual(game.players.map(p=>p.resources.vp),[91,72,89,56]);
 assert.ok(game.history.some(e=>e.type==='ARTIFACT'&&e.round===1));
 assert.ok(replay.steps.some(a=>a.type==='FREE_ACTION'&&a.id==='ore-token'));
 assert.ok(replay.steps.some(a=>a.type==='RESEARCH'&&a.track==='gaiaProject'));
 assert.ok(game.history.some(e=>e.type==='RESOLVE_POWER'&&e.round<=2&&e.label.includes('수락')));
 assert.deepEqual(game,loadGameSnapshot(readFileSync(new URL('final-round.json',dir),'utf8')));
});
